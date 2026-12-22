import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import { GoogleGenAI } from '@google/genai';
import * as webpush from 'web-push';

const PORT = Number(process.env.PORT) || 3000;
const IS_SERVERLESS = Boolean(
  process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME
);
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '18mb' }));

// Persistent SQLite database & confined media uploads stored on disk.
// On serverless platforms (e.g. Vercel), the project directory is read-only so use /tmp/.data.
const BUNDLED_DATA_DIR = path.resolve(process.cwd(), '.data');
const DATA_DIR = (process.env.DATA_DIR || '').trim()
  ? path.resolve(process.env.DATA_DIR!.trim())
  : IS_SERVERLESS
    ? path.resolve('/tmp', '.data')
    : BUNDLED_DATA_DIR;
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
const UPLOAD_DIR = path.resolve(DATA_DIR, 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}
const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
};
const ALLOWED_EXT_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};
const DB_PATH = path.join(DATA_DIR, 'platform.db');
const db = new DatabaseSync(DB_PATH);
if (IS_SERVERLESS) {
  db.exec('PRAGMA journal_mode = DELETE;');
} else {
  db.exec('PRAGMA journal_mode = WAL;');
}

db.exec(`
  CREATE TABLE IF NOT EXISTS app_secrets (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS app_sessions (
    token TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    subject TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS revoked_tokens (
    token TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL
  );
`);

function getOrCreateSessionSecret(): string {
  const fromEnv = (process.env.SESSION_SECRET || '').trim();
  if (fromEnv) return fromEnv;
  if (IS_SERVERLESS) {
    const scopeKey = [
      process.env.VERCEL_PROJECT_ID || '',
      process.env.VERCEL_GIT_REPO_SLUG || '',
      process.env.ADMIN_EMAIL || 'martinantoinede@gmail.com',
      process.env.ADMIN_PASSCODE || 'Admin111',
      'se-circle-serverless-v1',
    ].join(':');
    return crypto.createHash('sha256').update(scopeKey).digest('hex');
  }
  const existing = db.prepare('SELECT value FROM app_secrets WHERE key = ?').get('session_secret') as
    | { value?: string }
    | undefined;
  if (existing?.value) return existing.value;
  const created = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT OR REPLACE INTO app_secrets (key, value) VALUES (?, ?)').run('session_secret', created);
  return created;
}

const SESSION_SECRET = getOrCreateSessionSecret();
const ADMIN_TOKENS = new Map<string, number>();
const MEMBER_TOKENS = new Map<string, { email: string; expiresAt: number }>();

function hashSecret(secret: string, salt: string): string {
  return crypto.scryptSync(secret, salt, 64).toString('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function issueSignedToken(kind: 'admin' | 'member', subject: string, ttlMs: number): {
  token: string;
  expiresAt: number;
} {
  const expiresAt = Date.now() + ttlMs;
  const payload = Buffer.from(
    JSON.stringify({
      k: kind,
      s: subject,
      e: expiresAt,
      j: crypto.randomBytes(12).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
  return { token: `${payload}.${sig}`, expiresAt };
}

function verifySignedToken(
  token: string,
  expectedKind: 'admin' | 'member'
): { subject: string; expiresAt: number } | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) return null;
  const payloadPart = token.slice(0, dotIdx);
  const sigPart = token.slice(dotIdx + 1);
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadPart).digest('hex');
  if (!safeEqualHex(sigPart, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')) as {
      k?: string;
      s?: string;
      e?: number;
    };
    if (parsed.k !== expectedKind || typeof parsed.s !== 'string' || typeof parsed.e !== 'number') {
      return null;
    }
    if (Date.now() > parsed.e) return null;
    return { subject: parsed.s, expiresAt: parsed.e };
  } catch {
    return null;
  }
}

function isTokenRevoked(token: string): boolean {
  const row = db.prepare('SELECT expires_at FROM revoked_tokens WHERE token = ?').get(token) as
    | { expires_at?: number }
    | undefined;
  return Boolean(row?.expires_at);
}

function issueAdminToken(): string {
  const { token, expiresAt } = issueSignedToken('admin', 'admin', 12 * 60 * 60 * 1000);
  ADMIN_TOKENS.set(token, expiresAt);
  db.prepare('INSERT OR REPLACE INTO app_sessions (token, kind, subject, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    'admin',
    'admin',
    expiresAt
  );
  return token;
}

function issueMemberToken(email: string): string {
  const cleanEmail = email.toLowerCase();
  const { token, expiresAt } = issueSignedToken('member', cleanEmail, 24 * 60 * 60 * 1000);
  MEMBER_TOKENS.set(token, {
    email: cleanEmail,
    expiresAt,
  });
  db.prepare('INSERT OR REPLACE INTO app_sessions (token, kind, subject, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    'member',
    cleanEmail,
    expiresAt
  );
  return token;
}

function verifyAdminBearer(authHeader?: string): boolean {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  if (!token || isTokenRevoked(token)) return false;

  const signed = verifySignedToken(token, 'admin');
  if (signed) {
    ADMIN_TOKENS.set(token, signed.expiresAt);
    return true;
  }

  let expiresAt = ADMIN_TOKENS.get(token);
  if (!expiresAt) {
    const row = db
      .prepare('SELECT expires_at FROM app_sessions WHERE token = ? AND kind = ?')
      .get(token, 'admin') as { expires_at?: number } | undefined;
    if (row?.expires_at) {
      expiresAt = Number(row.expires_at);
      ADMIN_TOKENS.set(token, expiresAt);
    }
  }
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    ADMIN_TOKENS.delete(token);
    db.prepare('DELETE FROM app_sessions WHERE token = ?').run(token);
    return false;
  }
  return true;
}

function verifyMemberBearer(authHeader?: string): string | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || isTokenRevoked(token)) return null;

  const signed = verifySignedToken(token, 'member');
  if (signed) {
    MEMBER_TOKENS.set(token, { email: signed.subject, expiresAt: signed.expiresAt });
    return signed.subject;
  }

  let entry = MEMBER_TOKENS.get(token);
  if (!entry) {
    const row = db
      .prepare('SELECT subject, expires_at FROM app_sessions WHERE token = ? AND kind = ?')
      .get(token, 'member') as { subject?: string; expires_at?: number } | undefined;
    if (row?.subject && row?.expires_at) {
      entry = { email: String(row.subject), expiresAt: Number(row.expires_at) };
      MEMBER_TOKENS.set(token, entry);
    }
  }
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    MEMBER_TOKENS.delete(token);
    db.prepare('DELETE FROM app_sessions WHERE token = ?').run(token);
    return null;
  }
  return entry.email;
}

// Initialize relational schema
db.exec(`
  CREATE TABLE IF NOT EXISTS admin_creds (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    salt TEXT NOT NULL,
    hash TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS platform_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    daily_clicker_max REAL NOT NULL,
    base_tap_amount REAL NOT NULL,
    welcome_bonus_amount REAL NOT NULL,
    require_admin_approval INTEGER NOT NULL,
    tour_update_notice TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    approved INTEGER NOT NULL DEFAULT 0,
    bonus_credited INTEGER NOT NULL DEFAULT 0,
    balance REAL NOT NULL DEFAULT 0,
    points INTEGER NOT NULL DEFAULT 0,
    merchandise TEXT NOT NULL DEFAULT '[]',
    exclusive_access TEXT NOT NULL DEFAULT '[]',
    event_passes TEXT NOT NULL DEFAULT '[]',
    volunteer_count INTEGER NOT NULL DEFAULT 0,
    preferred_lang TEXT NOT NULL DEFAULT 'fr',
    preferred_currency TEXT NOT NULL DEFAULT 'EUR',
    city TEXT NOT NULL DEFAULT 'Paris',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_email TEXT NOT NULL,
    client_name TEXT NOT NULL,
    date TEXT NOT NULL,
    venue TEXT NOT NULL,
    tier TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS gallery (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL,
    year TEXT NOT NULL,
    image_url TEXT NOT NULL,
    category TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS charities (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    cause TEXT NOT NULL,
    impact_stat TEXT NOT NULL,
    description TEXT NOT NULL,
    image_url TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS volunteer_plans (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    badge TEXT NOT NULL,
    description TEXT NOT NULL,
    charity_name TEXT NOT NULL,
    reward_eur REAL NOT NULL,
    reward_points INTEGER NOT NULL,
    merch_reward TEXT NOT NULL,
    access_reward TEXT NOT NULL,
    pass_reward TEXT NOT NULL,
    hours_label TEXT NOT NULL,
    spots_label TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS volunteer_applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    member_email TEXT NOT NULL,
    member_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    city TEXT NOT NULL,
    plan_id TEXT NOT NULL,
    plan_title TEXT NOT NULL,
    charity_name TEXT NOT NULL,
    availability TEXT NOT NULL,
    skills TEXT NOT NULL,
    notes TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    admin_reply TEXT NOT NULL DEFAULT '',
    reward_eur REAL NOT NULL,
    reward_points INTEGER NOT NULL,
    merch_reward TEXT NOT NULL,
    access_reward TEXT NOT NULL,
    pass_reward TEXT NOT NULL,
    read_by_admin INTEGER NOT NULL DEFAULT 0,
    read_by_user INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS support_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_email TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    sender_role TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL,
    read_by_user INTEGER NOT NULL DEFAULT 0,
    read_by_admin INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS ledger_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email TEXT NOT NULL,
    amount REAL NOT NULL,
    label TEXT NOT NULL,
    kind TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS clicker_state (
    user_email TEXT PRIMARY KEY,
    clicks INTEGER NOT NULL DEFAULT 0,
    earned_today REAL NOT NULL DEFAULT 0,
    next_reset INTEGER NOT NULL DEFAULT 0,
    unlocked_milestones TEXT NOT NULL DEFAULT '[]'
  );

  CREATE TABLE IF NOT EXISTS site_media (
    slot TEXT PRIMARY KEY,
    image_url TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS withdrawals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email TEXT NOT NULL,
    user_name TEXT NOT NULL,
    amount_eur REAL NOT NULL,
    method TEXT NOT NULL,
    destination TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    admin_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admin_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    sender_email TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    channels TEXT NOT NULL DEFAULT '[]',
    read_by_admin INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS cms_content (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tour_dates (
    id TEXT PRIMARY KEY,
    date TEXT NOT NULL,
    venue TEXT NOT NULL,
    city TEXT NOT NULL,
    country TEXT NOT NULL,
    tier TEXT NOT NULL,
    price_eur REAL NOT NULL DEFAULT 115,
    sort_order INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS webhook_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_kind TEXT NOT NULL,
    target_host TEXT NOT NULL,
    status_code INTEGER NOT NULL DEFAULT 0,
    ok INTEGER NOT NULL DEFAULT 0,
    latency_ms INTEGER NOT NULL DEFAULT 0,
    error_message TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS uploaded_media (
    filename TEXT PRIMARY KEY,
    mime TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    data_base64 TEXT NOT NULL,
    uploaded_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS payout_methods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email TEXT NOT NULL,
    kind TEXT NOT NULL,
    label TEXT NOT NULL,
    account_holder TEXT NOT NULL,
    institution TEXT NOT NULL,
    account_ref TEXT NOT NULL,
    masked_ref TEXT NOT NULL,
    expiry TEXT NOT NULL DEFAULT '',
    brand TEXT NOT NULL DEFAULT '',
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS password_resets (
    email TEXT PRIMARY KEY,
    code_salt TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    subject_email TEXT NOT NULL,
    role TEXT NOT NULL,
    subscription_json TEXT NOT NULL,
    user_agent TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
`);

function ensureSchemaColumns() {
  const cfgCols = (db.prepare('PRAGMA table_info(platform_config)').all() as { name: string }[]).map((c) => c.name);
  if (!cfgCols.includes('min_withdrawal_eur')) {
    db.exec('ALTER TABLE platform_config ADD COLUMN min_withdrawal_eur REAL NOT NULL DEFAULT 10000;');
  }
  if (!cfgCols.includes('points_per_euro_rate')) {
    db.exec('ALTER TABLE platform_config ADD COLUMN points_per_euro_rate INTEGER NOT NULL DEFAULT 4;');
  }
  if (!cfgCols.includes('daily_checkin_eur')) {
    db.exec('ALTER TABLE platform_config ADD COLUMN daily_checkin_eur REAL NOT NULL DEFAULT 20;');
  }
  if (!cfgCols.includes('streak7_bonus_eur')) {
    db.exec('ALTER TABLE platform_config ADD COLUMN streak7_bonus_eur REAL NOT NULL DEFAULT 50;');
  }
  if (!cfgCols.includes('streak7_bonus_points')) {
    db.exec('ALTER TABLE platform_config ADD COLUMN streak7_bonus_points INTEGER NOT NULL DEFAULT 150;');
  }
  if (!cfgCols.includes('admin_notification_email')) {
    db.exec("ALTER TABLE platform_config ADD COLUMN admin_notification_email TEXT NOT NULL DEFAULT 'martinantoinede@gmail.com';");
  }
  if (!cfgCols.includes('admin_whatsapp_phone')) {
    db.exec("ALTER TABLE platform_config ADD COLUMN admin_whatsapp_phone TEXT NOT NULL DEFAULT '+1 803 346 8175';");
  }
  if (!cfgCols.includes('webhook_url')) {
    db.exec("ALTER TABLE platform_config ADD COLUMN webhook_url TEXT NOT NULL DEFAULT '';");
  }
  if (!cfgCols.includes('webhook_enabled')) {
    db.exec('ALTER TABLE platform_config ADD COLUMN webhook_enabled INTEGER NOT NULL DEFAULT 1;');
  }
  if (!cfgCols.includes('webhook_events')) {
    db.exec(
      `ALTER TABLE platform_config ADD COLUMN webhook_events TEXT NOT NULL DEFAULT '["booking","volunteer","withdrawal","member","message"]';`
    );
  }
  if (!cfgCols.includes('webhook_secret')) {
    db.exec("ALTER TABLE platform_config ADD COLUMN webhook_secret TEXT NOT NULL DEFAULT '';");
  }
  if (!cfgCols.includes('public_support_email')) {
    db.exec("ALTER TABLE platform_config ADD COLUMN public_support_email TEXT NOT NULL DEFAULT 'martinantoinede@gmail.com';");
  }
  if (!cfgCols.includes('public_support_phone')) {
    db.exec("ALTER TABLE platform_config ADD COLUMN public_support_phone TEXT NOT NULL DEFAULT '+1 803 346 8175';");
  }

  // Idempotent migration of legacy placeholder contacts to updated support contacts
  db.exec(`
    UPDATE platform_config
    SET public_support_email = 'martinantoinede@gmail.com'
    WHERE LOWER(public_support_email) IN ('concierge@stephaneicher-tour.org', 'keanu111400@gmail.com', '');

    UPDATE platform_config
    SET admin_notification_email = 'martinantoinede@gmail.com'
    WHERE LOWER(admin_notification_email) IN ('concierge@stephaneicher-tour.org', 'keanu111400@gmail.com', '');

    UPDATE platform_config
    SET public_support_phone = '+1 803 346 8175'
    WHERE public_support_phone IN ('+41 22 518 04 92', '');

    UPDATE platform_config
    SET admin_whatsapp_phone = '+1 803 346 8175'
    WHERE admin_whatsapp_phone IN ('+41 22 518 04 92', '');
  `);

  const volCols = (db.prepare('PRAGMA table_info(volunteer_applications)').all() as { name: string }[]).map((c) => c.name);
  if (!volCols.includes('contribution_eur')) {
    db.exec('ALTER TABLE volunteer_applications ADD COLUMN contribution_eur REAL NOT NULL DEFAULT 0;');
  }
  if (!volCols.includes('access_pass_code')) {
    db.exec("ALTER TABLE volunteer_applications ADD COLUMN access_pass_code TEXT NOT NULL DEFAULT '';");
  }
  if (!volCols.includes('approved_at')) {
    db.exec("ALTER TABLE volunteer_applications ADD COLUMN approved_at TEXT NOT NULL DEFAULT '';");
  }

  const userCols = (db.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name);
  if (!userCols.includes('check_in_streak')) {
    db.exec('ALTER TABLE users ADD COLUMN check_in_streak INTEGER NOT NULL DEFAULT 0;');
  }
  if (!userCols.includes('last_check_in_date')) {
    db.exec("ALTER TABLE users ADD COLUMN last_check_in_date TEXT NOT NULL DEFAULT '';");
  }
  if (!userCols.includes('total_check_ins')) {
    db.exec('ALTER TABLE users ADD COLUMN total_check_ins INTEGER NOT NULL DEFAULT 0;');
  }
  if (!userCols.includes('badges')) {
    db.exec("ALTER TABLE users ADD COLUMN badges TEXT NOT NULL DEFAULT '[]';");
  }
  if (!userCols.includes('xp')) {
    db.exec('ALTER TABLE users ADD COLUMN xp INTEGER NOT NULL DEFAULT 0;');
  }
  if (!userCols.includes('member_code')) {
    db.exec("ALTER TABLE users ADD COLUMN member_code TEXT NOT NULL DEFAULT '';");
  }
  if (!userCols.includes('elite_unlocked')) {
    db.exec('ALTER TABLE users ADD COLUMN elite_unlocked INTEGER NOT NULL DEFAULT 0;');
  }
  if (!userCols.includes('elite_tier')) {
    db.exec("ALTER TABLE users ADD COLUMN elite_tier TEXT NOT NULL DEFAULT '';");
  }

  const adminCols = (db.prepare('PRAGMA table_info(admin_creds)').all() as { name: string }[]).map((c) => c.name);
  if (!adminCols.includes('email')) {
    db.exec("ALTER TABLE admin_creds ADD COLUMN email TEXT NOT NULL DEFAULT 'martinantoinede@gmail.com';");
  }
  if (!adminCols.includes('username')) {
    db.exec("ALTER TABLE admin_creds ADD COLUMN username TEXT NOT NULL DEFAULT 'admin';");
  }
  if (!adminCols.includes('alt_hash')) {
    db.exec("ALTER TABLE admin_creds ADD COLUMN alt_hash TEXT NOT NULL DEFAULT '';");
  }

  const bookingCols = (db.prepare('PRAGMA table_info(bookings)').all() as { name: string }[]).map((c) => c.name);
  if (!bookingCols.includes('price_eur')) {
    db.exec('ALTER TABLE bookings ADD COLUMN price_eur REAL NOT NULL DEFAULT 0;');
  }
  if (!bookingCols.includes('quantity')) {
    db.exec('ALTER TABLE bookings ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1;');
  }
  if (!bookingCols.includes('payment_status')) {
    db.exec("ALTER TABLE bookings ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'unpaid';");
  }
  if (!bookingCols.includes('payment_reference')) {
    db.exec("ALTER TABLE bookings ADD COLUMN payment_reference TEXT NOT NULL DEFAULT '';");
  }
  if (!bookingCols.includes('admin_note')) {
    db.exec("ALTER TABLE bookings ADD COLUMN admin_note TEXT NOT NULL DEFAULT '';");
  }
  if (!bookingCols.includes('ticket_code')) {
    db.exec("ALTER TABLE bookings ADD COLUMN ticket_code TEXT NOT NULL DEFAULT '';");
  }
  if (!bookingCols.includes('receipt_number')) {
    db.exec("ALTER TABLE bookings ADD COLUMN receipt_number TEXT NOT NULL DEFAULT '';");
  }
  if (!bookingCols.includes('issued_at')) {
    db.exec("ALTER TABLE bookings ADD COLUMN issued_at TEXT NOT NULL DEFAULT '';");
  }
  if (!bookingCols.includes('seat_section')) {
    db.exec("ALTER TABLE bookings ADD COLUMN seat_section TEXT NOT NULL DEFAULT '';");
  }
}
ensureSchemaColumns();

function makeShortHash(seed: string): string {
  return crypto.createHash('sha256').update(seed).digest('hex').slice(0, 4).toUpperCase();
}

function generateTicketCode(id: number, venue: string): string {
  const yr = new Date().getFullYear();
  return `SE-TKT-${yr}-${String(id).padStart(4, '0')}-${makeShortHash(`tkt:${id}:${venue}`)}`;
}

function generateReceiptNumber(id: number): string {
  const yr = new Date().getFullYear();
  return `SE-RCP-${yr}-${String(id).padStart(4, '0')}`;
}

function generateVolunteerPassCode(id: number, email: string): string {
  const yr = new Date().getFullYear();
  return `SE-VOL-${yr}-${String(id).padStart(4, '0')}-${makeShortHash(`vol:${id}:${email}`)}`;
}

function deriveSeatSection(tier: string, id: number): string {
  const t = tier.toLowerCase();
  if (t.includes('vip') || t.includes('gala') || t.includes('salon')) return `VIP Salon · Row A · Seat ${(id % 8) + 1}`;
  if (t.includes('orchestre') || t.includes('front')) return `Orchestre · Row C · Seat ${(id % 14) + 1}`;
  if (t.includes('acoustic') || t.includes('acoustique')) return `Acoustic Parterre · Row E · Seat ${(id % 18) + 1}`;
  return `Main Hall · Section B · Seat ${(id % 20) + 1}`;
}

function backfillIssuedPasses() {
  const confirmedBookings = db
    .prepare("SELECT id, venue, tier, created_at FROM bookings WHERE (status = 'confirmed' OR payment_status = 'confirmed') AND (ticket_code = '' OR receipt_number = '')")
    .all() as { id: number; venue: string; tier: string; created_at: string }[];
  for (const b of confirmedBookings) {
    db.prepare(
      'UPDATE bookings SET ticket_code = ?, receipt_number = ?, issued_at = ?, seat_section = ? WHERE id = ?'
    ).run(
      generateTicketCode(b.id, b.venue),
      generateReceiptNumber(b.id),
      b.created_at || new Date().toISOString(),
      deriveSeatSection(b.tier, b.id),
      b.id
    );
  }
  const approvedVols = db
    .prepare("SELECT id, member_email, created_at FROM volunteer_applications WHERE status IN ('approved', 'completed') AND access_pass_code = ''")
    .all() as { id: number; member_email: string; created_at: string }[];
  for (const v of approvedVols) {
    db.prepare('UPDATE volunteer_applications SET access_pass_code = ?, approved_at = ? WHERE id = ?').run(
      generateVolunteerPassCode(v.id, v.member_email),
      v.created_at || new Date().toISOString(),
      v.id
    );
  }
}
backfillIssuedPasses();

function ensureAdminAccount() {
  const adminUsername = (process.env.ADMIN_USERNAME || 'Admin').trim().toLowerCase();
  const adminEmail = (process.env.ADMIN_EMAIL || 'martinantoinede@gmail.com').trim().toLowerCase();
  const existing = db.prepare('SELECT id, email, username, salt, hash, alt_hash FROM admin_creds WHERE id = 1').get() as
    | { id: number; email?: string; username?: string; salt?: string; hash?: string; alt_hash?: string }
    | undefined;
  const primaryPass = (process.env.ADMIN_PASSCODE || 'Admin111').trim();
  const compatLowerPass = 'admin111';
  if (!existing) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashSecret(primaryPass, salt);
    const altHash = process.env.ADMIN_PASSCODE ? '' : hashSecret(compatLowerPass, salt);
    db.prepare(
      'INSERT INTO admin_creds (id, email, username, salt, hash, alt_hash) VALUES (1, ?, ?, ?, ?, ?)'
    ).run(adminEmail, adminUsername, salt, hash, altHash);
  } else {
    const currentEmail = (existing.email || '').trim().toLowerCase();
    if (!currentEmail || currentEmail === 'admin@stephaneicher.com') {
      db.prepare('UPDATE admin_creds SET email = ? WHERE id = 1').run(adminEmail);
    }
    if (!existing.username || existing.username.trim() === '') {
      db.prepare('UPDATE admin_creds SET username = ? WHERE id = 1').run(adminUsername);
    }
    if (
      !process.env.ADMIN_PASSCODE &&
      existing.salt &&
      (!existing.alt_hash || existing.alt_hash.trim() === '') &&
      (safeEqualHex(hashSecret(primaryPass, existing.salt), existing.hash || '') ||
        safeEqualHex(hashSecret(compatLowerPass, existing.salt), existing.hash || ''))
    ) {
      const nextAlt = safeEqualHex(hashSecret(primaryPass, existing.salt), existing.hash || '')
        ? hashSecret(compatLowerPass, existing.salt)
        : hashSecret(primaryPass, existing.salt);
      db.prepare('UPDATE admin_creds SET alt_hash = ? WHERE id = 1').run(nextAlt);
    }
  }
}
ensureAdminAccount();

function getOrCreateVapidKeys(): { publicKey: string; privateKey: string } {
  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  if (envPub && envPriv) {
    return { publicKey: envPub, privateKey: envPriv };
  }
  try {
    const pubRow = db.prepare('SELECT value FROM app_secrets WHERE key = ?').get('vapid_public_key') as
      | { value?: string }
      | undefined;
    const privRow = db.prepare('SELECT value FROM app_secrets WHERE key = ?').get('vapid_private_key') as
      | { value?: string }
      | undefined;
    if (pubRow?.value && privRow?.value) {
      return { publicKey: pubRow.value, privateKey: privRow.value };
    }
    const generated = webpush.generateVAPIDKeys();
    db.prepare('INSERT OR REPLACE INTO app_secrets (key, value) VALUES (?, ?)').run(
      'vapid_public_key',
      generated.publicKey
    );
    db.prepare('INSERT OR REPLACE INTO app_secrets (key, value) VALUES (?, ?)').run(
      'vapid_private_key',
      generated.privateKey
    );
    return generated;
  } catch {
    return { publicKey: '', privateKey: '' };
  }
}

const VAPID_KEYS = getOrCreateVapidKeys();
if (VAPID_KEYS.publicKey && VAPID_KEYS.privateKey) {
  try {
    webpush.setVapidDetails(
      'mailto:martinantoinede@gmail.com',
      VAPID_KEYS.publicKey,
      VAPID_KEYS.privateKey
    );
  } catch {
    // Push configuration fallback if invalid keys provided externally
  }
}

async function sendPushToTargets(params: {
  subjectEmail?: string;
  role?: 'admin' | 'member';
  title: string;
  body: string;
  url?: string;
  tag?: string;
}): Promise<number> {
  try {
    let rows: { endpoint: string; subscription_json: string }[] = [];
    if (params.role === 'admin') {
      rows = db
        .prepare("SELECT endpoint, subscription_json FROM push_subscriptions WHERE role = 'admin'")
        .all() as { endpoint: string; subscription_json: string }[];
    } else if (params.subjectEmail) {
      rows = db
        .prepare('SELECT endpoint, subscription_json FROM push_subscriptions WHERE LOWER(subject_email) = ?')
        .all(params.subjectEmail.trim().toLowerCase()) as { endpoint: string; subscription_json: string }[];
    }
    if (rows.length === 0) return 0;

    const payload = JSON.stringify({
      title: params.title,
      body: params.body,
      url: params.url || '/',
      tag: params.tag || 'eicher-circle-alert',
    });

    let sentCount = 0;
    await Promise.all(
      rows.map(async (row) => {
        try {
          const sub = JSON.parse(row.subscription_json) as webpush.PushSubscription;
          await webpush.sendNotification(sub, payload);
          sentCount += 1;
        } catch (err) {
          const status = (err as { statusCode?: number })?.statusCode;
          if (status === 404 || status === 410) {
            db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(row.endpoint);
          }
        }
      })
    );
    return sentCount;
  } catch {
    return 0;
  }
}

function safeParseArray(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function safeParseNumArray(raw: unknown): number[] {
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is number => typeof x === 'number') : [];
  } catch {
    return [];
  }
}

const ALLOWED_CMS_KEYS = [
  'heroTitle',
  'heroRole',
  'heroLead',
  'heroPortraitBadge',
  'heroPortraitCaption',
  'galleryHeading',
  'galleryLead',
  'bioHeading',
  'bioLead',
  'bioOriginsTitle',
  'bioOriginsBody',
  'bioTodayTitle',
  'bioTodayBody',
  'volunteerEyebrow',
  'volunteerHeading',
  'volunteerLead',
  'tourHeading',
  'tourLead',
  'contactHeading',
  'contactLead',
  'footerTagline',
] as const;

function seedDefaultGalleryRows() {
  const ins = db.prepare(
    'INSERT OR IGNORE INTO gallery (id, title, subtitle, year, image_url, category) VALUES (?, ?, ?, ?, ?, ?)'
  );
  ins.run('gal-portrait', 'Portrait Intemporel — Berne', 'Grand Prix Suisse de Musique · Édition Studio', '2026', 'portrait', 'Portrait');
  ins.run('gal-concert', 'Olympia Live Stage — Paris', 'Éclairage doré et scénographie acoustique', '2026', 'concertHero', 'Scène');
  ins.run('gal-engelberg', 'Engelberg Alpine Sessions', 'Synthétiseurs analogiques et guitares acoustiques', '1991', 'alpineStudio', 'Archive');
  ins.run('gal-guitar', 'Récital Guitare & Poésie', 'Moment suspendu avant l’ouverture des portes', '2026', 'guitarStage', 'Backstage');
  ins.run('gal-paris-gala', 'Salon Parisien — Rencontre VIP', 'Rencontre intime d’après-concert avec le management', '2027', 'parisGala', 'Gala');
  ins.run('gal-vinyl', 'Pressage Vinyle · Automates', 'Édition collectionneur multilingue 180g', '2025', 'vinylTurntable', 'Édition');
}

// Seed initial platform tables idempotently
function seedInitialData() {
  const cfgRow = db.prepare('SELECT id FROM platform_config WHERE id = 1').get();
  if (!cfgRow) {
    db.prepare(
      `INSERT INTO platform_config (id, daily_clicker_max, base_tap_amount, welcome_bonus_amount, require_admin_approval, tour_update_notice, min_withdrawal_eur, points_per_euro_rate)
       VALUES (1, 2000, 25, 200, 1, ?, 10000, 4)`
    ).run('Toutes les informations de tournée et de bénévolat sont synchronisées en temps réel.');
  }

  const defaultSlots: Record<string, string> = {
    heroBanner: 'concertHero',
    heroPortrait: 'portrait',
    volunteerBanner: 'volunteerGala',
    charitySpotlight: 'volunteerCrew',
  };
  const insSlot = db.prepare('INSERT OR IGNORE INTO site_media (slot, image_url) VALUES (?, ?)');
  for (const [slot, url] of Object.entries(defaultSlots)) {
    insSlot.run(slot, url);
  }

  const galleryCount = (db.prepare('SELECT COUNT(*) as c FROM gallery').get() as { c: number }).c;
  if (galleryCount === 0) {
    seedDefaultGalleryRows();
  }

  const tourCount = (db.prepare('SELECT COUNT(*) as c FROM tour_dates').get() as { c: number }).c;
  if (tourCount === 0) {
    const insT = db.prepare(
      'INSERT OR IGNORE INTO tour_dates (id, date, venue, city, country, tier, price_eur, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    insT.run('paris-olympia', '2026-12-15', 'Olympia, Paris', 'Paris', 'France', 'Soirée de Gala & Rencontre', 145, 1);
    insT.run('st-remy-alpilium', '2027-02-19', 'Alpilium, St. Rémy de Provence', 'St. Rémy de Provence', 'France', 'Récital Provençal & Backstage', 110, 2);
    insT.run('lille-zenith', '2027-02-20', 'Zénith, Lille', 'Lille', 'France', 'Tournée Acoustique', 95, 3);
    insT.run('bern-casino', '2027-03-14', 'Casino Bern, Berne', 'Bern', 'Suisse', 'Résidence Helvétique', 120, 4);
    insT.run('montreux-salon', '2027-04-09', 'Auditorium Stravinski, Montreux', 'Montreux', 'Suisse', 'Avant-Scène & Salon Privé', 185, 5);
  }

  const charitiesCount = (db.prepare('SELECT COUNT(*) as c FROM charities').get() as { c: number }).c;
  if (charitiesCount === 0) {
    const insC = db.prepare(
      'INSERT INTO charities (id, name, city, cause, impact_stat, description, image_url) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    insC.run(
      'charity-bern',
      'Fondation Enfance & Musique Bern',
      'Bern, Suisse',
      'Music Education & Instruments',
      '420+ acoustic instruments gifted',
      'Provides free guitars, violins, and conservatory mentorship to underserved families across the Bernese Oberland.',
      'volunteerGala'
    );
    insC.run(
      'charity-paris',
      'Les Scènes Solidaires Paris',
      'Paris, France',
      'Winter Hospitality & Hot Meals',
      '18,500 meals funded via gala nights',
      'Mobilizes concert volunteers around the Olympia and Zénith stops to support winter community shelters and food drives.',
      'volunteerCrew'
    );
    insC.run(
      'charity-montreux',
      'Alpine Youth Acoustics',
      'Montreux, Suisse',
      'Youth Stage Accessibility',
      '64 live studio workshops hosted',
      'Creates sensory-friendly live acoustic sessions and backstage soundcheck visits for young hospital patients.',
      'volunteerMerch'
    );
  }

  const plansCount = (db.prepare('SELECT COUNT(*) as c FROM volunteer_plans').get() as { c: number }).c;
  if (plansCount === 0) {
    const insP = db.prepare(
      `INSERT INTO volunteer_plans (id, title, badge, description, charity_name, reward_eur, reward_points, merch_reward, access_reward, pass_reward, hours_label, spots_label)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insP.run(
      'plan-hospitality',
      'Acoustic Hall & Hospitality Steward',
      'Most Popular',
      'Welcome guests at acoustic theatre entrances, assist accessibility seating, and coordinate program distribution before curtain call.',
      'Fondation Enfance & Musique Bern',
      60,
      180,
      'Stephan Eicher Linen Tote + Collector Pick Set',
      'Early Doors Soundcheck Access',
      'Acoustic Theatre Supporter Pass',
      '3.5 Hours · Pre-Show',
      'Open across Paris, Lille & Bern'
    );
    insP.run(
      'plan-merch',
      'Charity Vinyl & Merchandise Ambassador',
      'High Reward',
      'Staff the partner charity vinyl desk, manage signed edition donations, and help raise funds for regional youth instruments.',
      'Les Scènes Solidaires Paris',
      95,
      280,
      'Signed Ode 180g Vinyl + Backstage Tour Tee',
      'Private Green Room Reception Invite',
      'VIP Backstage Charity Pass',
      '5 Hours · Full Evening',
      'Olympia & Auditorium Stravinski'
    );
    insP.run(
      'plan-gala',
      'End-of-Year Charity Gala Production',
      'All-Access Tier',
      'Join the senior management desk in orchestrating artist hospitality, charity auction check-ins, and patron lounge coordination.',
      'Alpine Youth Acoustics',
      150,
      450,
      'Engraved Acoustic Leather Strap + Full Box Set',
      'Artist Meet & Greet + Backstage All-Access',
      'Annual End-of-Year Gala All-Access Pass',
      '6 Hours · Gala Special',
      'Limited Patron Crew Shifts'
    );
  }

  const usersCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  if (usersCount === 0) {
    const insU = db.prepare(
      `INSERT INTO users (name, email, password_salt, password_hash, approved, bonus_credited, balance, points, merchandise, exclusive_access, event_passes, volunteer_count, preferred_lang, preferred_currency, city, created_at)
       VALUES (?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const s1 = crypto.randomBytes(16).toString('hex');
    const s2 = crypto.randomBytes(16).toString('hex');
    insU.run(
      'Susanne Keller',
      'susanne.keller@bern-kultur.ch',
      s1,
      hashSecret('Bern1960!', s1),
      295,
      480,
      JSON.stringify(['Stephan Eicher Linen Tote + Collector Pick Set']),
      JSON.stringify(['Early Doors Soundcheck Access']),
      JSON.stringify(['Acoustic Theatre Supporter Pass']),
      1,
      'fr',
      'CHF',
      'Bern',
      '2026-10-12T10:00:00.000Z'
    );
    insU.run(
      'Marc Delacroix',
      'marc.delacroix@atelier-paris.fr',
      s2,
      hashSecret('Olympia26!', s2),
      200,
      150,
      JSON.stringify([]),
      JSON.stringify([]),
      JSON.stringify([]),
      0,
      'fr',
      'EUR',
      'Paris',
      '2026-11-01T14:30:00.000Z'
    );
  }

  const bookingsCount = (db.prepare('SELECT COUNT(*) as c FROM bookings').get() as { c: number }).c;
  if (bookingsCount === 0) {
    const insB = db.prepare(
      'INSERT INTO bookings (client_email, client_name, date, venue, tier, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    insB.run('marc.delacroix@atelier-paris.fr', 'Marc Delacroix', '2026-12-15', 'Olympia, Paris', 'Soirée de Gala & Rencontre', 'confirmed', '2026-11-04T12:00:00.000Z');
    insB.run('susanne.keller@bern-kultur.ch', 'Susanne Keller', '2027-02-20', 'Zénith, Lille', 'Carré Or Acoustique', 'pending', '2026-11-12T09:15:00.000Z');
  }

  const volAppsCount = (db.prepare('SELECT COUNT(*) as c FROM volunteer_applications').get() as { c: number }).c;
  if (volAppsCount === 0) {
    db.prepare(
      `INSERT INTO volunteer_applications (member_email, member_name, phone, city, plan_id, plan_title, charity_name, availability, skills, notes, status, admin_reply, reward_eur, reward_points, merch_reward, access_reward, pass_reward, read_by_admin, read_by_user, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, 60, 180, ?, ?, ?, 1, 1, ?)`
    ).run(
      'susanne.keller@bern-kultur.ch',
      'Susanne Keller',
      '+41 31 555 0142',
      'Bern',
      'plan-hospitality',
      'Acoustic Hall & Hospitality Steward',
      'Fondation Enfance & Musique Bern',
      '2027-03-14 · Casino Bern',
      'Bilingual FR/DE Hospitality',
      'Happy to greet Swiss German and French patrons.',
      'Confirmed for Casino Bern evening shift — merchandise bundle and supporter pass added to your profile.',
      'Stephan Eicher Linen Tote + Collector Pick Set',
      'Early Doors Soundcheck Access',
      'Acoustic Theatre Supporter Pass',
      '2026-11-20T15:00:00.000Z'
    );
  }
}

seedInitialData();

function ensureProvisionedMemberAccount() {
  const email = 'sussane@gmail.com';
  const now = new Date().toISOString();
  const existing = db
    .prepare('SELECT id FROM users WHERE LOWER(email) = ?')
    .get(email) as { id: number } | undefined;

  if (!existing) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashSecret('Admin111', salt);
    db.prepare(
      `INSERT INTO users (name, email, password_salt, password_hash, approved, bonus_credited, balance, points, merchandise, exclusive_access, event_passes, volunteer_count, preferred_lang, preferred_currency, city, created_at)
       VALUES (?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'Sussane',
      email,
      salt,
      hash,
      355,
      510,
      JSON.stringify([
        'Stephan Eicher Linen Tote + Collector Pick Set',
        'Signed Ode 180g Vinyl + Backstage Tour Tee',
      ]),
      JSON.stringify([
        'Early Doors Soundcheck Access',
        'Private Green Room Reception Invite',
      ]),
      JSON.stringify([
        'Acoustic Theatre Supporter Pass (2027-03-14 · Casino Bern, Berne)',
        'VIP Backstage Charity Pass (2026-12-15 · Olympia, Paris)',
      ]),
      2,
      'en',
      'EUR',
      'Bern',
      now
    );
  }

  const ledgerCount = (
    db
      .prepare('SELECT COUNT(*) as c FROM ledger_entries WHERE LOWER(user_email) = ?')
      .get(email) as { c: number }
  ).c;
  if (ledgerCount === 0) {
    const insL = db.prepare(
      'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
    );
    insL.run(email, 200, 'Welcome Deposit (€200)', 'bonus', '2026-12-01T09:00:00.000Z');
    insL.run(
      email,
      60,
      'Volunteer Reward: Acoustic Hall & Hospitality Steward',
      'volunteer',
      '2026-12-06T14:20:00.000Z'
    );
    insL.run(
      email,
      95,
      'Volunteer Reward: Charity Vinyl & Merchandise Ambassador',
      'volunteer',
      '2026-12-12T17:45:00.000Z'
    );
  }

  const bookingCount = (
    db
      .prepare('SELECT COUNT(*) as c FROM bookings WHERE LOWER(client_email) = ?')
      .get(email) as { c: number }
  ).c;
  if (bookingCount === 0) {
    const insB = db.prepare(
      'INSERT INTO bookings (client_email, client_name, date, venue, tier, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    insB.run(
      email,
      'Sussane',
      '2026-12-15',
      'Olympia, Paris',
      'Soirée de Gala & Rencontre',
      'confirmed',
      '2026-12-05T11:30:00.000Z'
    );
    insB.run(
      email,
      'Sussane',
      '2027-03-14',
      'Casino Bern, Berne',
      'Résidence Helvétique',
      'pending',
      '2026-12-14T16:10:00.000Z'
    );
  }

  const volCount = (
    db
      .prepare('SELECT COUNT(*) as c FROM volunteer_applications WHERE LOWER(member_email) = ?')
      .get(email) as { c: number }
  ).c;
  if (volCount === 0) {
    const insV = db.prepare(
      `INSERT INTO volunteer_applications
       (member_email, member_name, phone, city, plan_id, plan_title, charity_name, availability, skills, notes, status, admin_reply, reward_eur, reward_points, merch_reward, access_reward, pass_reward, read_by_admin, read_by_user, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)`
    );
    insV.run(
      email,
      'Sussane',
      '+41 31 555 0198',
      'Bern',
      'plan-hospitality',
      'Acoustic Hall & Hospitality Steward',
      'Fondation Enfance & Musique Bern',
      '2027-03-14 · Casino Bern, Berne',
      'Bilingual FR/DE/EN Hospitality',
      'Looking forward to supporting the acoustic theatre guests.',
      'completed',
      'Confirmed and completed — merchandise bundle and supporter pass added to your Member Dashboard.',
      60,
      180,
      'Stephan Eicher Linen Tote + Collector Pick Set',
      'Early Doors Soundcheck Access',
      'Acoustic Theatre Supporter Pass',
      '2026-12-06T14:20:00.000Z'
    );
    insV.run(
      email,
      'Sussane',
      '+41 31 555 0198',
      'Bern',
      'plan-merch',
      'Charity Vinyl & Merchandise Ambassador',
      'Les Scènes Solidaires Paris',
      '2026-12-15 · Olympia, Paris',
      'Vinyl desk & patron fundraising',
      'Happy to assist with signed edition donations at Olympia.',
      'approved',
      'Approved for the Olympia charity vinyl desk — signed vinyl and VIP pass unlocked.',
      95,
      280,
      'Signed Ode 180g Vinyl + Backstage Tour Tee',
      'Private Green Room Reception Invite',
      'VIP Backstage Charity Pass',
      '2026-12-12T17:45:00.000Z'
    );
  }

  const msgCount = (
    db
      .prepare('SELECT COUNT(*) as c FROM support_messages WHERE LOWER(sender_email) = ?')
      .get(email) as { c: number }
  ).c;
  if (msgCount === 0) {
    db.prepare(
      'INSERT INTO support_messages (sender_email, sender_name, sender_role, message, created_at, read_by_user, read_by_admin) VALUES (?, ?, ?, ?, ?, 0, 1)'
    ).run(
      email,
      'Sussane',
      'admin',
      'Welcome Sussane! Your member account is approved with your €200 welcome deposit, two volunteer missions, earned merchandise & event passes, and concert bookings ready in your dashboard.',
      now
    );
  }
}

ensureProvisionedMemberAccount();

function seedRealisticTierMembers() {
  const todayUtc = new Date().toISOString().slice(0, 10);
  const yesterdayUtc = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const nextReset = new Date(Date.now() + 18 * 3600 * 1000).getTime();

  const members = [
    {
      name: 'Claire Moreau',
      email: 'claire.moreau@montreux-arts.ch',
      password: 'Montreux26!',
      approved: 0,
      bonusCredited: 0,
      balance: 0,
      points: 0,
      xp: 0,
      volunteerCount: 0,
      checkInStreak: 0,
      lastCheckInDate: '',
      totalCheckIns: 0,
      eliteUnlocked: 0,
      eliteTier: 'Member',
      memberCode: 'SE-2026-0101',
      lang: 'fr',
      currency: 'CHF',
      city: 'Montreux',
      badges: [] as string[],
      merchandise: [] as string[],
      exclusiveAccess: [] as string[],
      eventPasses: [] as string[],
      createdAt: '2026-12-19T14:20:00.000Z',
    },
    {
      name: 'Lucas Meyer',
      email: 'lucas.meyer@zurich-sound.ch',
      password: 'Zurich2026!',
      approved: 1,
      bonusCredited: 1,
      balance: 220,
      points: 140,
      xp: 110,
      volunteerCount: 0,
      checkInStreak: 1,
      lastCheckInDate: yesterdayUtc,
      totalCheckIns: 1,
      eliteUnlocked: 0,
      eliteTier: 'Member',
      memberCode: 'SE-2026-0102',
      lang: 'de',
      currency: 'CHF',
      city: 'Zürich',
      badges: ['New Circle Member'],
      merchandise: [] as string[],
      exclusiveAccess: [] as string[],
      eventPasses: [] as string[],
      createdAt: '2026-12-15T10:15:00.000Z',
    },
    {
      name: 'Camille Laurent',
      email: 'camille.laurent@lyon-culture.fr',
      password: 'LyonScene26!',
      approved: 1,
      bonusCredited: 1,
      balance: 585,
      points: 690,
      xp: 640,
      volunteerCount: 2,
      checkInStreak: 4,
      lastCheckInDate: todayUtc,
      totalCheckIns: 9,
      eliteUnlocked: 0,
      eliteTier: 'Volunteer Ambassador',
      memberCode: 'SE-2026-0103',
      lang: 'fr',
      currency: 'EUR',
      city: 'Lyon',
      badges: ['Tour Volunteer', 'Repeat Volunteer', 'Solidarity Steward'],
      merchandise: [
        'Stephan Eicher Linen Tote + Collector Pick Set',
        'Signed Ode 180g Vinyl + Backstage Tour Tee',
      ],
      exclusiveAccess: ['Early Doors Soundcheck Access'],
      eventPasses: ['Acoustic Theatre Supporter Pass (2027-02-20 · Lyon)'],
      createdAt: '2026-11-18T09:00:00.000Z',
    },
    {
      name: 'Matteo Conti',
      email: 'matteo.conti@milano-live.it',
      password: 'MilanoLive26!',
      approved: 1,
      bonusCredited: 1,
      balance: 2460,
      points: 1850,
      xp: 1420,
      volunteerCount: 1,
      checkInStreak: 6,
      lastCheckInDate: yesterdayUtc,
      totalCheckIns: 18,
      eliteUnlocked: 0,
      eliteTier: 'Acoustic Insider',
      memberCode: 'SE-2026-0104',
      lang: 'it',
      currency: 'EUR',
      city: 'Milan',
      badges: ['Streak Contender', 'Tour Volunteer', 'Rhythm Earner'],
      merchandise: ['Collector Pick Set · Limited Brass'],
      exclusiveAccess: ['Rehearsal Audio Stream Access'],
      eventPasses: ['Auditorium Stravinski Priority Entry'],
      createdAt: '2026-10-28T16:40:00.000Z',
    },
    {
      name: 'Sophie Bernard',
      email: 'sophie.bernard@geneve-patron.ch',
      password: 'GeneveElite26!',
      approved: 1,
      bonusCredited: 1,
      balance: 12840,
      points: 4620,
      xp: 2950,
      volunteerCount: 2,
      checkInStreak: 14,
      lastCheckInDate: todayUtc,
      totalCheckIns: 34,
      eliteUnlocked: 1,
      eliteTier: 'Olympia Elite Patron',
      memberCode: 'SE-2026-0105',
      lang: 'fr',
      currency: 'CHF',
      city: 'Geneva',
      badges: ['Olympia Elite 2×', 'Patron Circle', '14-Day Streak', 'Tour Volunteer'],
      merchandise: [
        'Signed Ode 180g Vinyl + Backstage Tour Tee',
        'Engraved Acoustic Leather Strap + Full Box Set',
      ],
      exclusiveAccess: [
        'Private Green Room Reception Invite',
        'Artist Meet & Greet + Backstage All-Access',
      ],
      eventPasses: [
        'VIP Backstage Charity Pass (2026-12-15 · Olympia, Paris)',
        'Annual End-of-Year Gala All-Access Pass',
      ],
      createdAt: '2026-09-10T11:00:00.000Z',
    },
    {
      name: 'Henri Dubois',
      email: 'henri.dubois@bordeaux-vin.fr',
      password: 'Bordeaux26!',
      approved: 1,
      bonusCredited: 1,
      balance: 14920,
      points: 6280,
      xp: 4100,
      volunteerCount: 3,
      checkInStreak: 21,
      lastCheckInDate: todayUtc,
      totalCheckIns: 52,
      eliteUnlocked: 1,
      eliteTier: 'Founding Olympia Patron',
      memberCode: 'SE-2026-0106',
      lang: 'fr',
      currency: 'EUR',
      city: 'Bordeaux',
      badges: [
        'Founding Patron',
        'Olympia Elite 2×',
        '21-Day Legend',
        'Repeat Volunteer',
      ],
      merchandise: [
        'Stephan Eicher Linen Tote + Collector Pick Set',
        'Signed Ode 180g Vinyl + Backstage Tour Tee',
        'Engraved Acoustic Leather Strap + Full Box Set',
      ],
      exclusiveAccess: [
        'Early Doors Soundcheck Access',
        'Private Green Room Reception Invite',
        'Artist Meet & Greet + Backstage All-Access',
      ],
      eventPasses: [
        'Acoustic Theatre Supporter Pass',
        'VIP Backstage Charity Pass',
        'Annual End-of-Year Gala All-Access Pass',
      ],
      createdAt: '2026-08-22T08:30:00.000Z',
    },
  ];

  const insUser = db.prepare(
    `INSERT INTO users (
       name, email, password_salt, password_hash, approved, bonus_credited,
       balance, points, merchandise, exclusive_access, event_passes,
       volunteer_count, preferred_lang, preferred_currency, city, created_at,
       check_in_streak, last_check_in_date, total_check_ins, badges, xp,
       member_code, elite_unlocked, elite_tier
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const m of members) {
    const exists = db
      .prepare('SELECT id FROM users WHERE LOWER(email) = ?')
      .get(m.email) as { id: number } | undefined;
    if (!exists) {
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = hashSecret(m.password, salt);
      insUser.run(
        m.name,
        m.email,
        salt,
        hash,
        m.approved,
        m.bonusCredited,
        m.balance,
        m.points,
        JSON.stringify(m.merchandise),
        JSON.stringify(m.exclusiveAccess),
        JSON.stringify(m.eventPasses),
        m.volunteerCount,
        m.lang,
        m.currency,
        m.city,
        m.createdAt,
        m.checkInStreak,
        m.lastCheckInDate,
        m.totalCheckIns,
        JSON.stringify(m.badges),
        m.xp,
        m.memberCode,
        m.eliteUnlocked,
        m.eliteTier
      );
    }
  }

  const insLedger = db.prepare(
    'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  const ensureLedger = (
    email: string,
    rows: Array<{ amount: number; label: string; kind: string; createdAt: string }>
  ) => {
    const count = (
      db.prepare('SELECT COUNT(*) as c FROM ledger_entries WHERE LOWER(user_email) = ?').get(email) as {
        c: number;
      }
    ).c;
    if (count === 0) {
      for (const r of rows) {
        insLedger.run(email, r.amount, r.label, r.kind, r.createdAt);
      }
    }
  };

  ensureLedger('lucas.meyer@zurich-sound.ch', [
    { amount: 200, label: 'Welcome Deposit (€200)', kind: 'bonus', createdAt: '2026-12-15T10:16:00.000Z' },
    { amount: 20, label: 'Daily Check-In · Day 1', kind: 'checkin', createdAt: '2026-12-20T09:00:00.000Z' },
  ]);
  ensureLedger('camille.laurent@lyon-culture.fr', [
    { amount: 200, label: 'Welcome Deposit (€200)', kind: 'bonus', createdAt: '2026-11-18T09:01:00.000Z' },
    { amount: 155, label: 'Volunteer Rewards (2 Missions)', kind: 'volunteer', createdAt: '2026-12-02T15:30:00.000Z' },
    { amount: 230, label: 'Stage Tap & Daily Check-In Rewards', kind: 'clicker', createdAt: '2026-12-18T18:10:00.000Z' },
  ]);
  ensureLedger('matteo.conti@milano-live.it', [
    { amount: 200, label: 'Welcome Deposit (€200)', kind: 'bonus', createdAt: '2026-10-28T16:41:00.000Z' },
    { amount: 1480, label: 'Stage Tap Session Streaks', kind: 'clicker', createdAt: '2026-12-14T20:00:00.000Z' },
    { amount: 780, label: 'Daily Check-Ins & Arcade Conversions', kind: 'checkin', createdAt: '2026-12-19T12:00:00.000Z' },
  ]);
  ensureLedger('sophie.bernard@geneve-patron.ch', [
    { amount: 200, label: 'Welcome Deposit (€200)', kind: 'bonus', createdAt: '2026-09-10T11:01:00.000Z' },
    { amount: 11200, label: 'Olympia Elite 2× Stage Progression', kind: 'clicker', createdAt: '2026-12-08T19:00:00.000Z' },
    { amount: 1440, label: 'Streak Bonuses & Gala Volunteer Credit', kind: 'volunteer', createdAt: '2026-12-17T14:25:00.000Z' },
  ]);
  ensureLedger('henri.dubois@bordeaux-vin.fr', [
    { amount: 200, label: 'Welcome Deposit (€200)', kind: 'bonus', createdAt: '2026-08-22T08:31:00.000Z' },
    { amount: 16520, label: 'Founding Patron Stage & Streak Earnings', kind: 'clicker', createdAt: '2026-12-04T21:15:00.000Z' },
    { amount: -1800, label: 'Approved Payout · SE-WD-2026-0101', kind: 'withdrawal', createdAt: '2026-12-11T16:00:00.000Z' },
  ]);

  // Clicker progress for active gamers
  const insClicker = db.prepare(
    `INSERT OR IGNORE INTO clicker_state (user_email, clicks, earned_today, next_reset, unlocked_milestones)
     VALUES (?, ?, ?, ?, ?)`
  );
  insClicker.run('matteo.conti@milano-live.it', 42, 740, nextReset, JSON.stringify(['first-note', 'soundcheck-500']));
  insClicker.run('sophie.bernard@geneve-patron.ch', 86, 1850, nextReset, JSON.stringify(['first-note', 'soundcheck-500', 'encore-1500']));
  insClicker.run('henri.dubois@bordeaux-vin.fr', 112, 2320, nextReset, JSON.stringify(['first-note', 'soundcheck-500', 'encore-1500', 'olympia-2000']));

  // Saved payout methods (cards & direct accounts)
  const insPm = db.prepare(
    `INSERT INTO payout_methods (user_email, kind, label, account_holder, institution, account_ref, masked_ref, expiry, brand, is_default, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  if ((db.prepare('SELECT COUNT(*) as c FROM payout_methods WHERE LOWER(user_email) = ?').get('sophie.bernard@geneve-patron.ch') as { c: number }).c === 0) {
    insPm.run('sophie.bernard@geneve-patron.ch', 'bank', 'Geneva Private Direct', 'Sophie Bernard', 'Swiss Direct Network', 'CH9300762011623852957', 'CH93 •••• •••• 2957', '', 'Direct', 1, '2026-12-09T10:00:00.000Z');
    insPm.run('sophie.bernard@geneve-patron.ch', 'card', 'Personal Visa Infinite', 'Sophie Bernard', 'Visa Payment Services', '4532910088124098', '•••• •••• •••• 4098', '08/29', 'Visa', 0, '2026-12-12T12:15:00.000Z');
  }
  if ((db.prepare('SELECT COUNT(*) as c FROM payout_methods WHERE LOWER(user_email) = ?').get('henri.dubois@bordeaux-vin.fr') as { c: number }).c === 0) {
    insPm.run('henri.dubois@bordeaux-vin.fr', 'card', 'Bordeaux Gold Mastercard', 'Henri Dubois', 'Circle Card Services', '5412750033449812', '•••• •••• •••• 9812', '11/28', 'Mastercard', 1, '2026-11-28T09:30:00.000Z');
  }
  if ((db.prepare('SELECT COUNT(*) as c FROM payout_methods WHERE LOWER(user_email) = ?').get('camille.laurent@lyon-culture.fr') as { c: number }).c === 0) {
    insPm.run('camille.laurent@lyon-culture.fr', 'card', 'Lyon Everyday Visa', 'Camille Laurent', 'Circle Visa Services', '4916020044117732', '•••• •••• •••• 7732', '04/28', 'Visa', 1, '2026-12-03T11:45:00.000Z');
  }

  // Withdrawals (1 pending for Sophie, 1 completed/approved for Henri)
  const insWd = db.prepare(
    `INSERT INTO withdrawals (user_email, user_name, amount_eur, method, destination, status, admin_note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );
  if ((db.prepare('SELECT COUNT(*) as c FROM withdrawals WHERE LOWER(user_email) = ?').get('sophie.bernard@geneve-patron.ch') as { c: number }).c === 0) {
    insWd.run('sophie.bernard@geneve-patron.ch', 'Sophie Bernard', 2500, 'Direct Account Payout', 'Geneva Private Direct (CH93 •••• •••• 2957)', 'pending', '', '2026-12-20T14:30:00.000Z');
  }
  if ((db.prepare('SELECT COUNT(*) as c FROM withdrawals WHERE LOWER(user_email) = ?').get('henri.dubois@bordeaux-vin.fr') as { c: number }).c === 0) {
    insWd.run('henri.dubois@bordeaux-vin.fr', 'Henri Dubois', 1800, 'Debit Card Payout', 'Bordeaux Gold Mastercard (•••• 9812)', 'approved', 'Processed via instant settlement.', '2026-12-11T15:55:00.000Z');
  }

  // Bookings for new realistic members
  const insB = db.prepare(
    `INSERT INTO bookings (client_email, client_name, date, venue, tier, status, created_at, price_eur, quantity, payment_status, payment_reference, admin_note, ticket_code, receipt_number, issued_at, seat_section)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const ensureBooking = (email: string, b: {
    name: string; date: string; venue: string; tier: string; status: string; createdAt: string;
    priceEur: number; qty: number; payStatus: string; payRef: string; note: string; tkt: string; rcp: string; seat: string;
  }) => {
    if ((db.prepare('SELECT COUNT(*) as c FROM bookings WHERE LOWER(client_email) = ?').get(email) as { c: number }).c === 0) {
      insB.run(email, b.name, b.date, b.venue, b.tier, b.status, b.createdAt, b.priceEur, b.qty, b.payStatus, b.payRef, b.note, b.tkt, b.rcp, b.tkt ? b.createdAt : '', b.seat);
    }
  };
  ensureBooking('lucas.meyer@zurich-sound.ch', {
    name: 'Lucas Meyer', date: '2027-03-14', venue: 'Casino Bern, Berne', tier: 'Carré Or Acoustique', status: 'pending', createdAt: '2026-12-18T11:20:00.000Z',
    priceEur: 120, qty: 1, payStatus: 'unpaid', payRef: '', note: '', tkt: '', rcp: '', seat: 'Parterre · Row G',
  });
  ensureBooking('matteo.conti@milano-live.it', {
    name: 'Matteo Conti', date: '2027-02-20', venue: 'Zénith, Lille', tier: 'Tournée Acoustique', status: 'confirmed', createdAt: '2026-12-10T17:05:00.000Z',
    priceEur: 240, qty: 2, payStatus: 'paid', payRef: 'SE-PAY-2026-4410', note: 'Confirmed priority seating.', tkt: 'SE-TKT-2026-0104', rcp: 'SE-RCP-2026-0104', seat: 'Orchestre · Row C Seats 11–12',
  });
  ensureBooking('sophie.bernard@geneve-patron.ch', {
    name: 'Sophie Bernard', date: '2026-12-15', venue: 'Olympia, Paris', tier: 'Soirée de Gala & Rencontre', status: 'confirmed', createdAt: '2026-11-29T13:00:00.000Z',
    priceEur: 360, qty: 2, payStatus: 'paid', payRef: 'SE-PAY-2026-8802', note: 'VIP backstage meet-and-greet confirmed.', tkt: 'SE-TKT-2026-0105', rcp: 'SE-RCP-2026-0105', seat: 'VIP Balcony Box A · Seats 1–2',
  });
  ensureBooking('henri.dubois@bordeaux-vin.fr', {
    name: 'Henri Dubois', date: '2027-01-24', venue: 'Salle Pleyel, Paris', tier: 'Soirée de Gala & Rencontre', status: 'confirmed', createdAt: '2026-11-22T09:40:00.000Z',
    priceEur: 540, qty: 3, payStatus: 'paid', payRef: 'SE-PAY-2026-7714', note: 'Founding Patron hospitality package issued.', tkt: 'SE-TKT-2026-0106', rcp: 'SE-RCP-2026-0106', seat: 'Loge d’Honneur · Seats 4–6',
  });

  // Volunteer application for Camille
  if ((db.prepare('SELECT COUNT(*) as c FROM volunteer_applications WHERE LOWER(member_email) = ?').get('camille.laurent@lyon-culture.fr') as { c: number }).c === 0) {
    db.prepare(
      `INSERT INTO volunteer_applications
       (member_email, member_name, phone, city, plan_id, plan_title, charity_name, availability, skills, notes, status, admin_reply, reward_eur, reward_points, merch_reward, access_reward, pass_reward, read_by_admin, read_by_user, created_at, contribution_eur, access_pass_code, approved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?)`
    ).run(
      'camille.laurent@lyon-culture.fr',
      'Camille Laurent',
      '+33 6 45 12 88 90',
      'Lyon',
      'plan-merch',
      'Charity Vinyl & Merchandise Ambassador',
      'Les Scènes Solidaires Paris',
      '2027-02-20 · Zénith, Lille',
      'Event merchandising & donor welcome',
      'Glad to manage signed vinyl editions and guest check-in.',
      'approved',
      'Accredited for the Lille charity desk — your 3D pass is ready in your dashboard.',
      95,
      280,
      'Signed Ode 180g Vinyl + Backstage Tour Tee',
      'Private Green Room Reception Invite',
      'VIP Backstage Charity Pass',
      '2026-12-04T10:00:00.000Z',
      45,
      'SE-VOL-2026-0103',
      '2026-12-05T12:00:00.000Z'
    );
  }

  // Support conversation messages for realistic inbox testing
  const insMsg = db.prepare(
    'INSERT INTO support_messages (sender_email, sender_name, sender_role, message, created_at, read_by_user, read_by_admin) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  if ((db.prepare('SELECT COUNT(*) as c FROM support_messages WHERE LOWER(sender_email) = ?').get('sophie.bernard@geneve-patron.ch') as { c: number }).c === 0) {
    insMsg.run('sophie.bernard@geneve-patron.ch', 'Sophie Bernard', 'user', 'Hello! I submitted a €2,500 SEPA withdrawal request to my Geneva Private IBAN. Could you confirm review timing?', '2026-12-20T14:35:00.000Z', 1, 0);
  }
  if ((db.prepare('SELECT COUNT(*) as c FROM support_messages WHERE LOWER(sender_email) = ?').get('henri.dubois@bordeaux-vin.fr') as { c: number }).c === 0) {
    insMsg.run('henri.dubois@bordeaux-vin.fr', 'Henri Dubois', 'user', 'Thank you for issuing the Salle Pleyel Box seats and completing the payout!', '2026-12-12T09:10:00.000Z', 1, 1);
    insMsg.run('henri.dubois@bordeaux-vin.fr', 'Henri Dubois', 'admin', 'Always a pleasure, Henri. Your hospitality credentials are active for January 24.', '2026-12-12T10:05:00.000Z', 1, 1);
  }
  if ((db.prepare('SELECT COUNT(*) as c FROM support_messages WHERE LOWER(sender_email) = ?').get('claire.moreau@montreux-arts.ch') as { c: number }).c === 0) {
    insMsg.run('claire.moreau@montreux-arts.ch', 'Claire Moreau', 'user', 'Hi! I just registered from Montreux and look forward to account approval.', '2026-12-19T14:25:00.000Z', 1, 0);
  }
}

seedRealisticTierMembers();

function backfillMemberCredentials() {
  const rows = db.prepare('SELECT id, member_code, badges, xp, volunteer_count FROM users').all() as Record<string, unknown>[];
  for (const r of rows) {
    const id = Number(r.id);
    const code = String(r.member_code || '').trim() || `SE-2026-${String(id).padStart(4, '0')}`;
    const existingBadges = safeParseArray(r.badges);
    const volCount = Number(r.volunteer_count || 0);
    const nextBadges = new Set(existingBadges);
    if (nextBadges.size === 0 && Number(r.id) <= 3) nextBadges.add('Founding Patron');
    if (volCount >= 1) nextBadges.add('Tour Volunteer');
    if (volCount >= 2) nextBadges.add('Repeat Volunteer');
    const xp = Number(r.xp || 0) > 0 ? Number(r.xp) : Math.max(80, volCount * 150);
    db.prepare('UPDATE users SET member_code = ?, badges = ?, xp = ? WHERE id = ?').run(
      code,
      JSON.stringify(Array.from(nextBadges)),
      xp,
      id
    );
  }
}
backfillMemberCredentials();

function computeLevel(xp: number): number {
  return Math.max(1, Math.floor(Math.sqrt(Math.max(0, xp) / 100)) + 1);
}

function getUtcDayKey(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
}

function buildCheckInStatus(row: Record<string, unknown>, cfg: ReturnType<typeof mapConfigRow>) {
  const todayKey = getUtcDayKey(0);
  const yesterdayKey = getUtcDayKey(-1);
  const lastCheckInDate = String(row.last_check_in_date || '');
  const rawStreak = Number(row.check_in_streak || 0);
  const claimedToday = lastCheckInDate === todayKey;
  const activeStreak = claimedToday || lastCheckInDate === yesterdayKey ? rawStreak : 0;
  return {
    canClaimToday: !claimedToday,
    claimedToday,
    streak: activeStreak,
    lastCheckInDate,
    todayKey,
    dailyRewardEur: Number(cfg.dailyCheckInEur || 20),
    cycleBonusEur: Number(cfg.streak7BonusEur || 50),
    cycleBonusPoints: Number(cfg.streak7BonusPoints || 150),
    totalCheckIns: Number(row.total_check_ins || 0),
  };
}

function mapNotificationRow(r: Record<string, unknown>) {
  return {
    id: Number(r.id),
    kind: String(r.kind || 'volunteer'),
    title: String(r.title || ''),
    body: String(r.body || ''),
    senderEmail: String(r.sender_email || ''),
    senderName: String(r.sender_name || ''),
    channels: safeParseArray(r.channels),
    readByAdmin: Boolean(r.read_by_admin),
    createdAt: String(r.created_at || ''),
  };
}

function mapWebhookLogRow(r: Record<string, unknown>) {
  return {
    id: Number(r.id),
    eventKind: String(r.event_kind || ''),
    targetHost: String(r.target_host || ''),
    statusCode: Number(r.status_code || 0),
    ok: Boolean(r.ok),
    latencyMs: Number(r.latency_ms || 0),
    errorMessage: String(r.error_message || ''),
    createdAt: String(r.created_at || ''),
  };
}

async function deliverWebhookEvent(params: {
  url: string;
  secret?: string;
  eventKind: string;
  payload: Record<string, unknown>;
}) {
  let host = 'unknown';
  try {
    host = new URL(params.url).hostname;
  } catch {
    host = 'invalid-url';
  }
  const started = Date.now();
  const bodyStr = JSON.stringify(params.payload);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-SE-Event': params.eventKind,
  };
  if (params.secret && params.secret.trim()) {
    headers['X-SE-Signature'] =
      'sha256=' + crypto.createHmac('sha256', params.secret.trim()).update(bodyStr).digest('hex');
  }
  let statusCode = 0;
  let ok = false;
  let errorMessage = '';
  try {
    const resp = await fetch(params.url, {
      method: 'POST',
      headers,
      body: bodyStr,
      signal: AbortSignal.timeout(6000),
    });
    statusCode = resp.status;
    ok = resp.ok;
    if (!ok) errorMessage = `HTTP ${resp.status}`;
  } catch (err: unknown) {
    errorMessage = err instanceof Error ? err.message.slice(0, 140) : 'Network failure';
  }
  const latencyMs = Math.max(1, Date.now() - started);
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO webhook_logs (event_kind, target_host, status_code, ok, latency_ms, error_message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(params.eventKind, host, statusCode, ok ? 1 : 0, latencyMs, errorMessage, now);
  const saved = db.prepare('SELECT * FROM webhook_logs WHERE id = ?').get(info.lastInsertRowid) as Record<string, unknown>;
  return { ok, statusCode, latencyMs, errorMessage, log: mapWebhookLogRow(saved) };
}

async function dispatchAdminNotification(params: {
  kind: 'volunteer' | 'withdrawal' | 'member' | 'message' | 'booking';
  title: string;
  body: string;
  senderEmail: string;
  senderName: string;
  extra?: Record<string, unknown>;
}) {
  const cfg = mapConfigRow();
  const adminEmail =
    (process.env.ADMIN_NOTIFICATION_EMAIL || cfg.adminNotificationEmail || 'martinantoinede@gmail.com').trim();
  const adminWhatsapp =
    (process.env.ADMIN_WHATSAPP_PHONE || cfg.adminWhatsappPhone || cfg.publicSupportPhone || '+1 803 346 8175').trim();
  const waDigits = adminWhatsapp.replace(/\D/g, '') || '18033468175';
  const fullText = `${params.title}\n\n${params.body}\n\nFrom: ${params.senderName} <${params.senderEmail}>`;
  const gmailComposeUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(adminEmail)}&su=${encodeURIComponent(params.title)}&body=${encodeURIComponent(fullText)}`;
  const whatsappUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(fullText)}`;

  let emailStatus: 'sent' | 'ready' = 'ready';
  let whatsappStatus: 'sent' | 'ready' = 'ready';
  let webhookStatus: 'sent' | 'failed' | 'unconfigured' = 'unconfigured';
  const deliveredChannels = ['Admin Dashboard'];

  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  if (resendKey) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: 'Stephan Eicher Platform <onboarding@resend.dev>',
          to: [adminEmail],
          reply_to: params.senderEmail && params.senderEmail.includes('@') ? params.senderEmail : undefined,
          subject: params.title,
          text: `${params.body}\n\nSender: ${params.senderName} <${params.senderEmail}>\nWhatsApp Alert Link: ${whatsappUrl}\nTimestamp: ${new Date().toISOString()}`,
        }),
      });
      if (resp.ok) {
        emailStatus = 'sent';
        deliveredChannels.push('Email Forwarded');
      } else {
        deliveredChannels.push('Email Relay');
      }
    } catch {
      deliveredChannels.push('Email Relay');
    }
  } else {
    deliveredChannels.push('Email Relay');
  }

  // Optional automatic WhatsApp dispatch via Cloud API, CallMeBot, or custom relay webhook
  const waCloudToken = (process.env.WHATSAPP_CLOUD_TOKEN || '').trim();
  const waPhoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
  const callMeBotKey = (process.env.CALLMEBOT_API_KEY || '').trim();
  const waRelayUrl = (process.env.WHATSAPP_WEBHOOK_URL || '').trim();
  if (waCloudToken && waPhoneNumberId) {
    try {
      const waResp = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(waPhoneNumberId)}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${waCloudToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: waDigits,
          type: 'text',
          text: { body: fullText.slice(0, 1500) },
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (waResp.ok) {
        whatsappStatus = 'sent';
        deliveredChannels.push('Mobile Forwarded');
      } else {
        deliveredChannels.push('Mobile Relay');
      }
    } catch {
      deliveredChannels.push('Mobile Relay');
    }
  } else if (callMeBotKey) {
    try {
      const cbPhone = (process.env.CALLMEBOT_PHONE || `+${waDigits}`).trim();
      const cbUrl = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(cbPhone)}&text=${encodeURIComponent(fullText.slice(0, 1000))}&apikey=${encodeURIComponent(callMeBotKey)}`;
      const cbResp = await fetch(cbUrl, { signal: AbortSignal.timeout(5000) });
      if (cbResp.ok) {
        whatsappStatus = 'sent';
        deliveredChannels.push('Mobile Forwarded');
      } else {
        deliveredChannels.push('Mobile Relay');
      }
    } catch {
      deliveredChannels.push('Mobile Relay');
    }
  } else if (waRelayUrl && isSafeWebhookUrl(waRelayUrl)) {
    try {
      const wrResp = await fetch(waRelayUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: adminWhatsapp,
          digits: waDigits,
          title: params.title,
          body: params.body,
          senderName: params.senderName,
          senderEmail: params.senderEmail,
          whatsappUrl,
        }),
        signal: AbortSignal.timeout(5000),
      });
      if (wrResp.ok) {
        whatsappStatus = 'sent';
        deliveredChannels.push('Mobile Forwarded');
      } else {
        deliveredChannels.push('Mobile Relay');
      }
    } catch {
      deliveredChannels.push('Mobile Relay');
    }
  } else {
    deliveredChannels.push('Mobile Relay');
  }

  const webhookUrl = (cfg.webhookUrl || '').trim();
  const enabledEvents = Array.isArray(cfg.webhookEvents)
    ? cfg.webhookEvents
    : ['booking', 'volunteer', 'withdrawal', 'member', 'message'];
  if (cfg.webhookEnabled !== false && webhookUrl && isSafeWebhookUrl(webhookUrl) && enabledEvents.includes(params.kind)) {
    const result = await deliverWebhookEvent({
      url: webhookUrl,
      secret: cfg.webhookSecret || '',
      eventKind: params.kind,
      payload: {
        text: `${params.title}\n${params.body}\nFrom: ${params.senderName} (${params.senderEmail})`,
        kind: params.kind,
        title: params.title,
        body: params.body,
        senderName: params.senderName,
        senderEmail: params.senderEmail,
        adminEmail,
        adminWhatsapp,
        gmailComposeUrl,
        whatsappUrl,
        ...(params.extra || {}),
        createdAt: new Date().toISOString(),
      },
    });
    webhookStatus = result.ok ? 'sent' : 'failed';
    if (result.ok) deliveredChannels.push('Connected Webhook');
  }

  db.prepare(
    `INSERT INTO admin_notifications (kind, title, body, sender_email, sender_name, channels, read_by_admin, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    params.kind,
    params.title,
    params.body,
    params.senderEmail,
    params.senderName,
    JSON.stringify(deliveredChannels),
    new Date().toISOString()
  );

  void sendPushToTargets({
    role: 'admin',
    title: params.title,
    body: `${params.senderName}: ${params.body}`.slice(0, 180),
    url: '/',
    tag: `admin-${params.kind}`,
  });

  return {
    dashboard: true,
    adminEmail,
    adminWhatsapp,
    emailStatus,
    whatsappStatus,
    webhookStatus,
    gmailComposeUrl,
    whatsappUrl,
  };
}

function checkAndUnlockEliteTier(email: string): boolean {
  const cfg = mapConfigRow();
  const row = db.prepare('SELECT id, name, balance, elite_unlocked, badges FROM users WHERE LOWER(email) = ?').get(
    email.toLowerCase()
  ) as { id: number; name: string; balance: number; elite_unlocked?: number; badges?: string } | undefined;
  if (!row) return false;
  if (Boolean(row.elite_unlocked)) return false;
  if (Number(row.balance) < Number(cfg.minWithdrawalEur || 10000)) return false;

  const badgeSet = new Set(safeParseArray(row.badges));
  badgeSet.add('Olympia Elite 2×');
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE users SET elite_unlocked = 1, elite_tier = ?, badges = ?, xp = xp + 500 WHERE LOWER(email) = ?`
  ).run('Olympia Elite 2×', JSON.stringify(Array.from(badgeSet)), email.toLowerCase());

  db.prepare(
    'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(
    email.toLowerCase(),
    0,
    `€${Number(cfg.minWithdrawalEur || 10000).toLocaleString('en-IE')} Milestone Unlocked — Olympia Elite 2× Tier`,
    'bonus',
    now
  );

  db.prepare(
    'INSERT INTO support_messages (sender_email, sender_name, sender_role, message, created_at, read_by_user, read_by_admin) VALUES (?, ?, ?, ?, ?, 0, 1)'
  ).run(
    email.toLowerCase(),
    String(row.name),
    'admin',
    `Hooray! You reached €${Number(cfg.minWithdrawalEur || 10000).toLocaleString('en-IE')} and unlocked Olympia Elite 2×! Your daily limit is now doubled to €${(cfg.dailyClickerMax * 2).toLocaleString('en-IE')}/day, earnings are doubled (2×), and withdrawals are unlocked.`,
    now
  );
  return true;
}

function mapUserRow(row: Record<string, unknown>) {
  const id = Number(row.id);
  const xp = Number(row.xp || 0);
  const cfg = mapConfigRow();
  const eliteUnlocked = Boolean(row.elite_unlocked);
  const eliteTier = String(row.elite_tier || (eliteUnlocked ? 'Olympia Elite 2×' : ''));
  return {
    id,
    name: String(row.name),
    email: String(row.email),
    approved: Boolean(row.approved),
    bonusCredited: Boolean(row.bonus_credited),
    balance: Number(row.balance),
    points: Number(row.points),
    merchandise: safeParseArray(row.merchandise),
    exclusiveAccess: safeParseArray(row.exclusive_access),
    eventPasses: safeParseArray(row.event_passes),
    volunteerCount: Number(row.volunteer_count || 0),
    preferredLang: String(row.preferred_lang || 'fr'),
    preferredCurrency: String(row.preferred_currency || 'EUR'),
    city: String(row.city || 'Paris'),
    createdAt: String(row.created_at),
    checkInStreak: Number(row.check_in_streak || 0),
    lastCheckInDate: String(row.last_check_in_date || ''),
    totalCheckIns: Number(row.total_check_ins || 0),
    badges: safeParseArray(row.badges),
    xp,
    level: computeLevel(xp),
    memberCode: String(row.member_code || '') || `SE-2026-${String(id).padStart(4, '0')}`,
    eliteUnlocked,
    eliteTier,
    earningMultiplier: eliteUnlocked ? 2 : 1,
    personalDailyCap: eliteUnlocked ? cfg.dailyClickerMax * 2 : cfg.dailyClickerMax,
  };
}

function isSafeWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function mapConfigRow() {
  const row = db.prepare('SELECT * FROM platform_config WHERE id = 1').get() as Record<string, unknown>;
  return {
    dailyClickerMax: Number(row.daily_clicker_max),
    baseTapAmount: Number(row.base_tap_amount),
    welcomeBonusAmount: Number(row.welcome_bonus_amount),
    requireAdminApproval: Boolean(row.require_admin_approval),
    tourUpdateNotice: String(row.tour_update_notice),
    minWithdrawalEur: Number(row.min_withdrawal_eur || 10000),
    pointsPerEuroRate: Math.max(1, Number(row.points_per_euro_rate || 4)),
    dailyCheckInEur: Number(row.daily_checkin_eur || 20),
    streak7BonusEur: Number(row.streak7_bonus_eur || 50),
    streak7BonusPoints: Number(row.streak7_bonus_points || 150),
    publicSupportEmail: String(row.public_support_email || 'martinantoinede@gmail.com'),
    publicSupportPhone: String(row.public_support_phone || '+1 803 346 8175'),
    adminNotificationEmail: String(row.admin_notification_email || 'martinantoinede@gmail.com'),
    adminWhatsappPhone: String(row.admin_whatsapp_phone || '+1 803 346 8175'),
    webhookUrl: String(row.webhook_url || ''),
    webhookEnabled: row.webhook_enabled === undefined ? true : Boolean(row.webhook_enabled),
    webhookEvents: (() => {
      const parsed = safeParseArray(row.webhook_events);
      return parsed.length > 0 ? parsed : ['booking', 'volunteer', 'withdrawal', 'member', 'message'];
    })(),
    webhookSecret: String(row.webhook_secret || ''),
  };
}

function mapPublicConfig() {
  const cfg = mapConfigRow();
  return {
    dailyClickerMax: cfg.dailyClickerMax,
    baseTapAmount: cfg.baseTapAmount,
    welcomeBonusAmount: cfg.welcomeBonusAmount,
    requireAdminApproval: cfg.requireAdminApproval,
    tourUpdateNotice: cfg.tourUpdateNotice,
    minWithdrawalEur: cfg.minWithdrawalEur,
    pointsPerEuroRate: cfg.pointsPerEuroRate,
    dailyCheckInEur: cfg.dailyCheckInEur,
    streak7BonusEur: cfg.streak7BonusEur,
    streak7BonusPoints: cfg.streak7BonusPoints,
    publicSupportEmail: cfg.publicSupportEmail,
    publicSupportPhone: cfg.publicSupportPhone,
  };
}

function mapBookingRow(r: Record<string, unknown>) {
  return {
    id: Number(r.id),
    clientEmail: String(r.client_email),
    clientName: String(r.client_name),
    date: String(r.date),
    venue: String(r.venue),
    tier: String(r.tier),
    status: String(r.status),
    priceEur: Number(r.price_eur || 0),
    quantity: Math.max(1, Number(r.quantity || 1)),
    paymentStatus: String(r.payment_status || 'unpaid'),
    paymentReference: String(r.payment_reference || ''),
    adminNote: String(r.admin_note || ''),
    ticketCode: String(r.ticket_code || ''),
    receiptNumber: String(r.receipt_number || ''),
    issuedAt: String(r.issued_at || ''),
    seatSection: String(r.seat_section || ''),
    createdAt: String(r.created_at || ''),
  };
}

function mapGalleryRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    title: String(r.title),
    subtitle: String(r.subtitle),
    year: String(r.year),
    imageUrl: String(r.image_url),
    category: String(r.category),
  };
}

function mapCharityRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    name: String(r.name),
    city: String(r.city),
    cause: String(r.cause),
    impactStat: String(r.impact_stat),
    description: String(r.description),
    imageUrl: String(r.image_url),
  };
}

function mapPlanRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    title: String(r.title),
    badge: String(r.badge),
    description: String(r.description),
    charityName: String(r.charity_name),
    rewardEur: Number(r.reward_eur),
    rewardPoints: Number(r.reward_points),
    merchReward: String(r.merch_reward),
    accessReward: String(r.access_reward),
    passReward: String(r.pass_reward),
    hoursLabel: String(r.hours_label),
    spotsLabel: String(r.spots_label),
  };
}

function mapVolunteerAppRow(r: Record<string, unknown>) {
  return {
    id: Number(r.id),
    memberEmail: String(r.member_email),
    memberName: String(r.member_name),
    phone: String(r.phone),
    city: String(r.city),
    planId: String(r.plan_id),
    planTitle: String(r.plan_title),
    charityName: String(r.charity_name),
    availability: String(r.availability),
    skills: String(r.skills),
    notes: String(r.notes),
    status: String(r.status),
    adminReply: String(r.admin_reply || ''),
    rewardEur: Number(r.reward_eur),
    rewardPoints: Number(r.reward_points),
    merchReward: String(r.merch_reward),
    accessReward: String(r.access_reward),
    passReward: String(r.pass_reward),
    contributionEur: Number(r.contribution_eur || 0),
    accessPassCode: String(r.access_pass_code || ''),
    approvedAt: String(r.approved_at || ''),
    readByAdmin: Boolean(r.read_by_admin),
    readByUser: Boolean(r.read_by_user),
    createdAt: String(r.created_at),
  };
}

function mapWithdrawalRow(r: Record<string, unknown>) {
  return {
    id: Number(r.id),
    userEmail: String(r.user_email),
    userName: String(r.user_name),
    amountEur: Number(r.amount_eur),
    method: String(r.method),
    destination: String(r.destination),
    status: String(r.status),
    adminNote: String(r.admin_note || ''),
    createdAt: String(r.created_at),
  };
}

function mapPayoutMethodRow(r: Record<string, unknown>) {
  return {
    id: Number(r.id),
    userEmail: String(r.user_email),
    kind: (r.kind === 'card' || r.kind === 'wallet' ? r.kind : 'bank') as 'bank' | 'card' | 'wallet',
    label: String(r.label),
    accountHolder: String(r.account_holder),
    institution: String(r.institution),
    maskedRef: String(r.masked_ref),
    expiry: String(r.expiry || ''),
    brand: String(r.brand || ''),
    isDefault: Boolean(r.is_default),
    createdAt: String(r.created_at),
  };
}

function detectCardBrand(digits: string): string {
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'Amex';
  return 'Card';
}

function maskPayoutRef(kind: 'bank' | 'card' | 'wallet', rawRef: string): { maskedRef: string; safeRef: string; detectedBrand: string } {
  const trimmed = rawRef.trim();
  if (kind === 'card') {
    const digits = trimmed.replace(/\D/g, '');
    const last4 = digits.slice(-4);
    const detectedBrand = detectCardBrand(digits);
    const masked = `•••• •••• •••• ${last4}`;
    return { maskedRef: masked, safeRef: masked, detectedBrand };
  }
  if (kind === 'bank') {
    const clean = trimmed.replace(/\s+/g, '').toUpperCase();
    const masked =
      clean.length > 8
        ? `${clean.slice(0, 4)} •••• •••• ${clean.slice(-4)}`
        : `•••• ${clean.slice(-4)}`;
    return { maskedRef: masked, safeRef: masked, detectedBrand: '' };
  }
  // wallet / email
  const atIdx = trimmed.indexOf('@');
  if (atIdx > 2) {
    const local = trimmed.slice(0, atIdx);
    const domain = trimmed.slice(atIdx);
    const masked = `${local.slice(0, 2)}•••${local.slice(-1)}${domain}`;
    return { maskedRef: masked, safeRef: trimmed, detectedBrand: '' };
  }
  const masked = trimmed.length > 6 ? `${trimmed.slice(0, 3)}•••${trimmed.slice(-3)}` : trimmed;
  return { maskedRef: masked, safeRef: trimmed, detectedBrand: '' };
}

function getSiteMediaSlots() {
  const rows = db.prepare('SELECT slot, image_url FROM site_media').all() as { slot: string; image_url: string }[];
  const slots: Record<string, string> = {
    heroBanner: 'concertHero',
    heroPortrait: 'portrait',
    volunteerBanner: 'volunteerGala',
    charitySpotlight: 'volunteerCrew',
  };
  for (const row of rows) {
    if (row.slot in slots && row.image_url) {
      slots[row.slot] = row.image_url;
    }
  }
  return slots;
}

function getCmsContent(): Record<string, string> {
  const rows = db.prepare('SELECT key, value FROM cms_content').all() as { key: string; value: string }[];
  const out: Record<string, string> = {};
  const allowed = new Set<string>(ALLOWED_CMS_KEYS);
  for (const r of rows) {
    if (allowed.has(r.key) && typeof r.value === 'string' && r.value.trim()) {
      out[r.key] = r.value;
    }
  }
  return out;
}

function mapTourDateRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    date: String(r.date),
    venue: String(r.venue),
    city: String(r.city),
    country: String(r.country),
    tier: String(r.tier),
    priceEur: Number(r.price_eur || 0),
  };
}

function getTourDates() {
  const rows = db
    .prepare('SELECT * FROM tour_dates ORDER BY sort_order ASC, date ASC')
    .all() as Record<string, unknown>[];
  return rows.map(mapTourDateRow);
}

function getVolunteerLeaderboard() {
  const rows = db
    .prepare(
      `SELECT
         LOWER(member_email) as email_key,
         MAX(member_name) as member_name,
         MAX(city) as city,
         COUNT(*) as missions,
         COALESCE(SUM(contribution_eur), 0) as total_contribution_eur,
         COALESCE(SUM(reward_points), 0) as total_points,
         COUNT(*) as passes_earned
       FROM volunteer_applications
       GROUP BY LOWER(member_email)
       ORDER BY (COALESCE(SUM(contribution_eur), 0) + COUNT(*) * 120) DESC, total_points DESC
       LIMIT 10`
    )
    .all() as Record<string, unknown>[];

  return rows.map((r, idx) => {
    const missions = Number(r.missions || 0);
    const tierBadge =
      missions >= 12
        ? 'Olympia Circle Legend'
        : missions >= 8
        ? 'Alpine Laureate'
        : missions >= 5
        ? 'Tour Steward'
        : missions >= 3
        ? 'Stage Companion'
        : 'First Chord';

    return {
      rank: idx + 1,
      memberName: String(r.member_name || 'Patron'),
      city: String(r.city || 'Europe'),
      missions,
      totalContributionEur: Number(r.total_contribution_eur || 0),
      totalPoints: Number(r.total_points || 0),
      passesEarned: Number(r.passes_earned || 0),
      badge: tierBadge,
    };
  });
}

function saveDataUrlToUploads(dataUrl: string, originalName: string): { filename: string; url: string; sizeBytes: number } {
  const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/.exec(dataUrl.trim());
  if (!match) {
    throw new Error('Invalid image file payload.');
  }
  const mime = match[1].toLowerCase();
  const ext = ALLOWED_MIME_EXT[mime];
  if (!ext) {
    throw new Error('Only PNG, JPEG, WebP, or GIF images are permitted.');
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > 6 * 1024 * 1024) {
    throw new Error('Each uploaded image must be under 6 MB.');
  }
  const slug = path
    .basename(originalName || 'media', path.extname(originalName || ''))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'media';
  const filename = `${slug}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
  const target = path.resolve(UPLOAD_DIR, filename);
  if (!target.startsWith(UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid upload destination.');
  }
  fs.writeFileSync(target, buffer);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO uploaded_media (filename, mime, size_bytes, data_base64, uploaded_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(filename) DO UPDATE SET mime = excluded.mime, size_bytes = excluded.size_bytes, data_base64 = excluded.data_base64, uploaded_at = excluded.uploaded_at`
  ).run(filename, mime, buffer.length, match[2], now);
  return { filename, url: `/api/media/${filename}`, sizeBytes: buffer.length };
}

function syncDiskAndDbUploads() {
  if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  // Restore any SQLite-persisted images missing from disk
  const dbRows = db.prepare('SELECT filename, data_base64 FROM uploaded_media').all() as {
    filename: string;
    data_base64: string;
  }[];
  for (const row of dbRows) {
    const safeBase = path.basename(row.filename || '');
    const ext = path.extname(safeBase).toLowerCase();
    if (!safeBase || !ALLOWED_EXT_MIME[ext]) continue;
    const target = path.resolve(UPLOAD_DIR, safeBase);
    if (!target.startsWith(UPLOAD_DIR + path.sep)) continue;
    if (!fs.existsSync(target) && row.data_base64) {
      try {
        fs.writeFileSync(target, Buffer.from(row.data_base64, 'base64'));
      } catch {
        // Ignore write error
      }
    }
  }
  // Backfill any pre-existing disk uploads into SQLite uploaded_media
  for (const name of fs.readdirSync(UPLOAD_DIR)) {
    const ext = path.extname(name).toLowerCase();
    const mime = ALLOWED_EXT_MIME[ext];
    if (!mime) continue;
    const full = path.resolve(UPLOAD_DIR, name);
    if (!full.startsWith(UPLOAD_DIR + path.sep)) continue;
    try {
      const stat = fs.statSync(full);
      if (!stat.isFile()) continue;
      const existsInDb = db.prepare('SELECT 1 FROM uploaded_media WHERE filename = ?').get(name);
      if (!existsInDb) {
        const b64 = fs.readFileSync(full).toString('base64');
        db.prepare(
          'INSERT OR IGNORE INTO uploaded_media (filename, mime, size_bytes, data_base64, uploaded_at) VALUES (?, ?, ?, ?, ?)'
        ).run(name, mime, stat.size, b64, stat.mtime.toISOString());
      }
    } catch {
      // Ignore unreadable file
    }
  }
}
syncDiskAndDbUploads();

function listUploadedMedia() {
  const seen = new Map<string, { filename: string; url: string; sizeBytes: number; uploadedAt: string }>();
  if (fs.existsSync(UPLOAD_DIR)) {
    for (const name of fs.readdirSync(UPLOAD_DIR)) {
      const ext = path.extname(name).toLowerCase();
      if (!ALLOWED_EXT_MIME[ext]) continue;
      const full = path.resolve(UPLOAD_DIR, name);
      if (!full.startsWith(UPLOAD_DIR + path.sep)) continue;
      try {
        const stat = fs.statSync(full);
        if (!stat.isFile()) continue;
        seen.set(name, {
          filename: name,
          url: `/api/media/${name}`,
          sizeBytes: stat.size,
          uploadedAt: stat.mtime.toISOString(),
        });
      } catch {
        // Ignore unreadable file
      }
    }
  }
  const dbRows = db.prepare('SELECT filename, size_bytes, uploaded_at FROM uploaded_media').all() as {
    filename: string;
    size_bytes: number;
    uploaded_at: string;
  }[];
  for (const r of dbRows) {
    if (!seen.has(r.filename)) {
      seen.set(r.filename, {
        filename: r.filename,
        url: `/api/media/${r.filename}`,
        sizeBytes: Number(r.size_bytes || 0),
        uploadedAt: String(r.uploaded_at || new Date().toISOString()),
      });
    }
  }
  return Array.from(seen.values()).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
}

function safeDeleteUploadedFile(rawFilename: string): boolean {
  const safeBase = path.basename(rawFilename || '');
  const ext = path.extname(safeBase).toLowerCase();
  if (!safeBase || !ALLOWED_EXT_MIME[ext]) return false;
  const target = path.resolve(UPLOAD_DIR, safeBase);
  if (!target.startsWith(UPLOAD_DIR + path.sep)) return false;
  let existed = false;
  if (fs.existsSync(target)) {
    fs.unlinkSync(target);
    existed = true;
  }
  const dbDel = db.prepare('DELETE FROM uploaded_media WHERE filename = ?').run(safeBase);
  if (dbDel.changes > 0) existed = true;
  if (!existed) return false;
  const url = `/api/media/${safeBase}`;
  db.prepare('DELETE FROM gallery WHERE image_url = ?').run(url);
  db.prepare("UPDATE charities SET image_url = 'volunteerGala' WHERE image_url = ?").run(url);
  const defaultFallbacks: Record<string, string> = {
    heroBanner: 'concertHero',
    heroPortrait: 'portrait',
    volunteerBanner: 'volunteerGala',
    charitySpotlight: 'volunteerCrew',
  };
  for (const [slot, fallback] of Object.entries(defaultFallbacks)) {
    db.prepare('UPDATE site_media SET image_url = ? WHERE slot = ? AND image_url = ?').run(fallback, slot, url);
  }
  return true;
}

function mapMessageRow(r: Record<string, unknown>) {
  return {
    id: Number(r.id),
    senderEmail: String(r.sender_email),
    senderName: String(r.sender_name),
    senderRole: String(r.sender_role),
    message: String(r.message),
    createdAt: String(r.created_at),
    readByUser: Boolean(r.read_by_user),
    readByAdmin: Boolean(r.read_by_admin),
  };
}

function getOrResetClicker(email: string) {
  const cleanEmail = email.toLowerCase();
  const row = db
    .prepare('SELECT * FROM clicker_state WHERE user_email = ?')
    .get(cleanEmail) as Record<string, unknown> | undefined;
  if (!row) {
    return { clicks: 0, earnedToday: 0, nextReset: 0, unlockedMilestones: [] as number[] };
  }
  const nextReset = Number(row.next_reset || 0);
  if (nextReset && Date.now() >= nextReset) {
    db.prepare(
      'UPDATE clicker_state SET clicks = 0, earned_today = 0, next_reset = 0, unlocked_milestones = ? WHERE user_email = ?'
    ).run('[]', cleanEmail);
    return { clicks: 0, earnedToday: 0, nextReset: 0, unlockedMilestones: [] as number[] };
  }
  return {
    clicks: Number(row.clicks || 0),
    earnedToday: Number(row.earned_today || 0),
    nextReset,
    unlockedMilestones: safeParseNumArray(row.unlocked_milestones),
  };
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    runtime: IS_SERVERLESS ? 'serverless' : 'node',
    hasSessionSecretEnv: Boolean((process.env.SESSION_SECRET || '').trim()),
    hasAdminEnv: Boolean((process.env.ADMIN_PASSCODE || '').trim()),
  });
});

app.get('/api/media/:filename', (req, res) => {
  const safeBase = path.basename(String(req.params.filename || ''));
  const ext = path.extname(safeBase).toLowerCase();
  const mime = ALLOWED_EXT_MIME[ext];
  if (!safeBase || !mime) {
    res.status(404).end();
    return;
  }
  const target = path.resolve(UPLOAD_DIR, safeBase);
  if (!target.startsWith(UPLOAD_DIR + path.sep)) {
    res.status(404).end();
    return;
  }
  res.setHeader('Content-Type', mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=60, must-revalidate');
  if (fs.existsSync(target)) {
    res.sendFile(target);
    return;
  }
  const dbRow = db.prepare('SELECT data_base64 FROM uploaded_media WHERE filename = ?').get(safeBase) as
    | { data_base64?: string }
    | undefined;
  if (dbRow?.data_base64) {
    const buf = Buffer.from(dbRow.data_base64, 'base64');
    try {
      fs.writeFileSync(target, buf);
    } catch {
      // ignore disk restore write error
    }
    res.send(buf);
    return;
  }
  res.status(404).end();
});

// Public Bootstrap Data (dynamic SQLite state for landing + volunteer showcase)
app.get('/api/bootstrap', (_req, res) => {
  const config = mapPublicConfig();
  const gallery = (db.prepare('SELECT * FROM gallery ORDER BY rowid DESC').all() as Record<string, unknown>[]).map(mapGalleryRow);
  const charities = (db.prepare('SELECT * FROM charities ORDER BY rowid ASC').all() as Record<string, unknown>[]).map(mapCharityRow);
  const volunteerPlans = (db.prepare('SELECT * FROM volunteer_plans ORDER BY rowid ASC').all() as Record<string, unknown>[]).map(mapPlanRow);
  const volStats = db.prepare('SELECT COUNT(*) as totalApps FROM volunteer_applications').get() as { totalApps: number };
  const userVolSum = db.prepare('SELECT SUM(volunteer_count) as totalMissions FROM users').get() as { totalMissions: number | null };
  const siteMedia = getSiteMediaSlots();
  const cmsContent = getCmsContent();
  const tourDates = getTourDates();
  const volunteerLeaderboard = getVolunteerLeaderboard();

  res.json({
    config,
    gallery,
    charities,
    volunteerPlans,
    siteMedia,
    cmsContent,
    tourDates,
    volunteerLeaderboard,
    communityImpact: {
      activeVolunteers: 148 + Number(volStats.totalApps || 0),
      missionsCompleted: 312 + Number(userVolSum.totalMissions || 0),
      partnerCharities: charities.length,
      hoursServed: 1420 + Number(volStats.totalApps || 0) * 4,
    },
  });
});

app.get('/api/volunteers/leaderboard', (_req, res) => {
  const volStats = db.prepare('SELECT COUNT(*) as totalApps FROM volunteer_applications').get() as { totalApps: number };
  const userVolSum = db.prepare('SELECT SUM(volunteer_count) as totalMissions FROM users').get() as { totalMissions: number | null };
  const charitiesCount = (db.prepare('SELECT COUNT(*) as c FROM charities').get() as { c: number }).c;
  res.json({
    volunteerLeaderboard: getVolunteerLeaderboard(),
    communityImpact: {
      activeVolunteers: 148 + Number(volStats.totalApps || 0),
      missionsCompleted: 312 + Number(userVolSum.totalMissions || 0),
      partnerCharities: charitiesCount,
      hoursServed: 1420 + Number(volStats.totalApps || 0) * 4,
    },
  });
});

// ==================== MEMBER AUTHENTICATION ====================
app.post('/api/auth/register', (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  const city = typeof req.body?.city === 'string' && req.body.city.trim() ? req.body.city.trim() : 'Paris';
  const lang = typeof req.body?.lang === 'string' ? req.body.lang : 'fr';
  const currency = typeof req.body?.currency === 'string' ? req.body.currency : 'EUR';

  if (!name || !email || !email.includes('@') || password.length < 4) {
    res.status(400).json({ error: 'Name, valid email, and password (4+ chars) are required.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const cfg = mapConfigRow();
  const autoApproved = !cfg.requireAdminApproval;
  const bonus = autoApproved ? cfg.welcomeBonusAmount : 0;
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashSecret(password, salt);
  const now = new Date().toISOString();

  const info = db
    .prepare(
      `INSERT INTO users (name, email, password_salt, password_hash, approved, bonus_credited, balance, points, merchandise, exclusive_access, event_passes, volunteer_count, preferred_lang, preferred_currency, city, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 50, '[]', '[]', '[]', 0, ?, ?, ?, ?)`
    )
    .run(
      name,
      email,
      salt,
      hash,
      autoApproved ? 1 : 0,
      autoApproved ? 1 : 0,
      bonus,
      lang,
      currency,
      city,
      now
    );

  if (autoApproved && bonus > 0) {
    db.prepare(
      'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(email, bonus, 'Welcome Deposit (€200)', 'bonus', now);
  }

  const createdRow = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid) as Record<string, unknown>;
  const memberCode = `SE-2026-${String(info.lastInsertRowid).padStart(4, '0')}`;
  db.prepare('UPDATE users SET member_code = ?, badges = ?, xp = 50 WHERE id = ?').run(
    memberCode,
    JSON.stringify(['Founding Patron']),
    info.lastInsertRowid
  );
  const refreshedRow = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid) as Record<string, unknown>;
  const user = mapUserRow(refreshedRow);
  void dispatchAdminNotification({
    kind: 'member',
    title: `New Member Registration: ${user.name}`,
    body: `${user.name} (${user.email}, ${user.city}) registered on the platform${autoApproved ? ' and was auto-approved.' : ' and is awaiting Admin approval for the €200 welcome deposit.'}`,
    senderEmail: user.email,
    senderName: user.name,
  });
  const token = autoApproved ? issueMemberToken(email) : null;
  res.json({ user, token });
});

app.post('/api/auth/login', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const row = db
    .prepare('SELECT * FROM users WHERE LOWER(email) = ?')
    .get(email) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }

  const candidateHash = hashSecret(password, String(row.password_salt));
  if (!safeEqualHex(candidateHash, String(row.password_hash))) {
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }

  if (!row.approved) {
    res.status(403).json({
      pending: true,
      error: 'Account pending approval. Your €200 welcome deposit will be credited automatically once approved by Admin.',
    });
    return;
  }

  const user = mapUserRow(row);
  const token = issueMemberToken(user.email);
  res.json({ user, token });
});

app.post('/api/auth/forgot-password', async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  const row = db.prepare('SELECT id, name, email FROM users WHERE LOWER(email) = ?').get(email) as
    | { id: number; name: string; email: string }
    | undefined;

  if (row) {
    const code = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(16).toString('hex');
    const codeHash = hashSecret(code, salt);
    const expiresAt = Date.now() + 15 * 60 * 1000;
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO password_resets (email, code_salt, code_hash, attempts, expires_at, created_at)
       VALUES (?, ?, ?, 0, ?, ?)
       ON CONFLICT(email) DO UPDATE SET
         code_salt = excluded.code_salt,
         code_hash = excluded.code_hash,
         attempts = 0,
         expires_at = excluded.expires_at,
         created_at = excluded.created_at`
    ).run(email, salt, codeHash, expiresAt, now);

    const resendKey = (process.env.RESEND_API_KEY || '').trim();
    if (resendKey) {
      try {
        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: 'Stephan Eicher Member Pass <onboarding@resend.dev>',
            to: [email],
            subject: 'Your Stephan Eicher Password Recovery Code',
            text: `Hello ${row.name},\n\nYour 6-digit password recovery code is: ${code}\n\nThis code expires in 15 minutes. If you did not request a reset, you can safely ignore this message.`,
          }),
        });
      } catch {
        // Admin desk also receives notification below
      }
    }

    void dispatchAdminNotification({
      kind: 'member',
      title: `Password Recovery Request: ${row.name}`,
      body: `Member ${row.name} (${email}) requested a login password reset. You can verify the request or set a new password directly in Admin -> Member Inspector.`,
      senderEmail: email,
      senderName: String(row.name),
    });
  }

  res.json({
    ok: true,
    message:
      'If an account exists for that email address, a 6-digit recovery code has been issued (valid for 15 minutes) and support has been alerted.',
  });
});

app.post('/api/auth/reset-password', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';

  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Valid email address is required.' });
    return;
  }
  if (!/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'Enter the 6-digit recovery code.' });
    return;
  }
  if (newPassword.length < 6 || newPassword.length > 128) {
    res.status(400).json({ error: 'New password must be between 6 and 128 characters.' });
    return;
  }

  const resetRow = db.prepare('SELECT * FROM password_resets WHERE LOWER(email) = ?').get(email) as
    | { email: string; code_salt: string; code_hash: string; attempts: number; expires_at: number }
    | undefined;

  if (!resetRow) {
    res.status(400).json({ error: 'Invalid or expired recovery code.' });
    return;
  }
  if (Date.now() > Number(resetRow.expires_at)) {
    db.prepare('DELETE FROM password_resets WHERE LOWER(email) = ?').run(email);
    res.status(400).json({ error: 'Recovery code has expired. Please request a new code.' });
    return;
  }
  if (Number(resetRow.attempts) >= 5) {
    db.prepare('DELETE FROM password_resets WHERE LOWER(email) = ?').run(email);
    res.status(429).json({ error: 'Too many failed attempts. Please request a new recovery code.' });
    return;
  }

  const candidateHash = hashSecret(code, String(resetRow.code_salt));
  if (!safeEqualHex(candidateHash, String(resetRow.code_hash))) {
    db.prepare('UPDATE password_resets SET attempts = attempts + 1 WHERE LOWER(email) = ?').run(email);
    res.status(400).json({ error: 'Invalid recovery code. Please check and try again.' });
    return;
  }

  const userRow = db.prepare('SELECT id, name FROM users WHERE LOWER(email) = ?').get(email) as
    | { id: number; name: string }
    | undefined;
  if (!userRow) {
    db.prepare('DELETE FROM password_resets WHERE LOWER(email) = ?').run(email);
    res.status(400).json({ error: 'Account not found.' });
    return;
  }

  const nextSalt = crypto.randomBytes(16).toString('hex');
  const nextHash = hashSecret(newPassword, nextSalt);
  db.prepare('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?').run(nextSalt, nextHash, userRow.id);
  db.prepare('DELETE FROM password_resets WHERE LOWER(email) = ?').run(email);
  db.prepare('DELETE FROM app_sessions WHERE kind = ? AND LOWER(subject) = ?').run('member', email);
  for (const [tok, sess] of MEMBER_TOKENS.entries()) {
    if (sess.email.toLowerCase() === email) {
      MEMBER_TOKENS.delete(tok);
    }
  }

  res.json({ ok: true, message: 'Password updated! You can now sign in with your new password.' });
});

app.get('/api/member/state', (req, res) => {
  const email = verifyMemberBearer(req.headers.authorization);
  if (!email) {
    res.status(401).json({ error: 'Member sign-in required.' });
    return;
  }

  const row = db
    .prepare('SELECT * FROM users WHERE LOWER(email) = ?')
    .get(email) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Member account not found.' });
    return;
  }

  const bookings = (
    db.prepare('SELECT * FROM bookings WHERE LOWER(client_email) = ? ORDER BY id DESC').all(email) as Record<string, unknown>[]
  ).map(mapBookingRow);
  const ledger = (
    db.prepare('SELECT * FROM ledger_entries WHERE LOWER(user_email) = ? ORDER BY id DESC LIMIT 40').all(email) as Record<string, unknown>[]
  ).map((r) => ({
    id: Number(r.id),
    userEmail: String(r.user_email),
    amount: Number(r.amount),
    label: String(r.label),
    kind: String(r.kind),
    createdAt: String(r.created_at),
  }));
  const volunteerApplications = (
    db
      .prepare('SELECT * FROM volunteer_applications WHERE LOWER(member_email) = ? ORDER BY id DESC')
      .all(email) as Record<string, unknown>[]
  ).map(mapVolunteerAppRow);
  const messages = (
    db
      .prepare('SELECT * FROM support_messages WHERE LOWER(sender_email) = ? ORDER BY id ASC')
      .all(email) as Record<string, unknown>[]
  ).map(mapMessageRow);
  const clicker = getOrResetClicker(email);
  const withdrawals = (
    db
      .prepare('SELECT * FROM withdrawals WHERE LOWER(user_email) = ? ORDER BY id DESC')
      .all(email) as Record<string, unknown>[]
  ).map(mapWithdrawalRow);
  const payoutMethods = (
    db
      .prepare('SELECT * FROM payout_methods WHERE LOWER(user_email) = ? ORDER BY is_default DESC, id DESC')
      .all(email) as Record<string, unknown>[]
  ).map(mapPayoutMethodRow);
  const checkIn = buildCheckInStatus(row, mapConfigRow());

  res.json({
    user: mapUserRow(row),
    bookings,
    ledger,
    clicker,
    volunteerApplications,
    messages,
    withdrawals,
    payoutMethods,
    checkIn,
  });
});

// Daily Check-In (€20/day + 7-day consecutive streak milestone bonus & membership badge!)
app.post('/api/member/checkin', (req, res) => {
  const email = verifyMemberBearer(req.headers.authorization);
  if (!email) {
    res.status(401).json({ error: 'Member sign-in required.' });
    return;
  }
  const row = db
    .prepare('SELECT * FROM users WHERE LOWER(email) = ?')
    .get(email) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Member account not found.' });
    return;
  }
  const cfg = mapConfigRow();
  const status = buildCheckInStatus(row, cfg);
  if (!status.canClaimToday) {
    res.status(400).json({ error: 'Daily check-in already claimed today. Return tomorrow to keep your streak!' });
    return;
  }

  const eliteMult = Boolean(row.elite_unlocked) ? 2 : 1;
  const nextStreak = status.streak + 1;
  const nextTotal = status.totalCheckIns + 1;
  const dailyEur = Number(cfg.dailyCheckInEur || 20) * eliteMult;
  const dailyPts = 25 * eliteMult;
  const dailyXp = 40;

  const milestoneHit = nextStreak > 0 && nextStreak % 7 === 0;
  const milestoneBonusEur = milestoneHit ? Number(cfg.streak7BonusEur || 50) * eliteMult : 0;
  const milestonePts = milestoneHit ? Number(cfg.streak7BonusPoints || 150) : 0;
  const milestoneXp = milestoneHit ? 150 : 0;

  const badgeSet = new Set(safeParseArray(row.badges));
  let unlockedBadge: string | null = null;
  if (milestoneHit) {
    if (nextStreak >= 21 && !badgeSet.has('Golden Olympia Legend')) {
      unlockedBadge = 'Golden Olympia Legend';
    } else if (nextStreak >= 14 && !badgeSet.has('Alpine Encore Laureate')) {
      unlockedBadge = 'Alpine Encore Laureate';
    } else if (!badgeSet.has('7-Day Stage Devotee')) {
      unlockedBadge = '7-Day Stage Devotee';
    }
    if (unlockedBadge) badgeSet.add(unlockedBadge);
  }

  const totalEur = dailyEur + milestoneBonusEur;
  const totalPts = dailyPts + milestonePts;
  const totalXp = dailyXp + milestoneXp;
  const now = new Date().toISOString();

  db.prepare(
    `UPDATE users SET
       balance = balance + ?,
       points = points + ?,
       xp = xp + ?,
       check_in_streak = ?,
       last_check_in_date = ?,
       total_check_ins = ?,
       badges = ?
     WHERE LOWER(email) = ?`
  ).run(
    totalEur,
    totalPts,
    totalXp,
    nextStreak,
    status.todayKey,
    nextTotal,
    JSON.stringify(Array.from(badgeSet)),
    email
  );

  db.prepare(
    'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(
    email,
    dailyEur,
    `Daily Check-In (Day ${((nextStreak - 1) % 7) + 1} · Streak ${nextStreak}${eliteMult > 1 ? ' · 2× Elite' : ''})`,
    'checkin',
    now
  );

  if (milestoneHit && milestoneBonusEur > 0) {
    db.prepare(
      'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(
      email,
      milestoneBonusEur,
      `7-Day Check-In Milestone Bonus${unlockedBadge ? ` · ${unlockedBadge}` : ''}`,
      'bonus',
      now
    );
  }

  const justUnlockedElite = checkAndUnlockEliteTier(email);
  const updatedRow = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email) as Record<string, unknown>;
  res.json({
    user: mapUserRow(updatedRow),
    checkIn: buildCheckInStatus(updatedRow, cfg),
    earnedEur: dailyEur,
    earnedPoints: totalPts,
    milestoneHit,
    milestoneBonusEur,
    unlockedBadge,
    justUnlockedElite,
  });
});

app.post('/api/member/clicker/tap', (req, res) => {
  const email = verifyMemberBearer(req.headers.authorization);
  if (!email) {
    res.status(401).json({ error: 'Member sign-in required.' });
    return;
  }

  const baseEarnedEur = Math.max(0, Math.min(1000, Number(req.body?.earnedEur || 0)));
  const pointsEarned = Math.max(0, Math.min(500, Math.round(Number(req.body?.pointsEarned || 5))));
  const cfg = mapConfigRow();
  const userRowNow = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email) as Record<string, unknown>;
  const eliteUnlockedNow = Boolean(userRowNow?.elite_unlocked);
  const personalDailyCap = eliteUnlockedNow ? cfg.dailyClickerMax * 2 : cfg.dailyClickerMax;
  const clicker = getOrResetClicker(email);

  const nextEarned = Math.min(personalDailyCap, clicker.earnedToday + baseEarnedEur);
  const actualDelta = Math.max(0, nextEarned - clicker.earnedToday);
  if (actualDelta <= 0) {
    res.json({ user: mapUserRow(userRowNow), clicker, newlyUnlocked: [], justUnlockedElite: false });
    return;
  }

  const milestones = [
    { threshold: 250, bonusEur: 25 },
    { threshold: 500, bonusEur: 50 },
    { threshold: 1000, bonusEur: 75 },
    { threshold: 1500, bonusEur: 100 },
    { threshold: 2000, bonusEur: 150 },
    ...(eliteUnlockedNow
      ? [
          { threshold: 3000, bonusEur: 200 },
          { threshold: personalDailyCap, bonusEur: 300 },
        ]
      : []),
  ];
  let milestoneBonus = 0;
  const unlocked = [...clicker.unlockedMilestones];
  const newlyUnlocked: { threshold: number; bonusEur: number }[] = [];
  for (const m of milestones) {
    if (nextEarned >= m.threshold && !unlocked.includes(m.threshold)) {
      unlocked.push(m.threshold);
      milestoneBonus += m.bonusEur;
      newlyUnlocked.push(m);
    }
  }

  const hitCap = nextEarned >= personalDailyCap;
  const nextReset = hitCap ? Date.now() + 24 * 60 * 60 * 1000 : clicker.nextReset;
  const nextClicks = clicker.clicks + 1;

  db.prepare(
    `INSERT INTO clicker_state (user_email, clicks, earned_today, next_reset, unlocked_milestones)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_email) DO UPDATE SET
       clicks = excluded.clicks,
       earned_today = excluded.earned_today,
       next_reset = excluded.next_reset,
       unlocked_milestones = excluded.unlocked_milestones`
  ).run(email, nextClicks, nextEarned, nextReset, JSON.stringify(unlocked));

  db.prepare('UPDATE users SET balance = balance + ?, points = points + ?, xp = xp + ? WHERE LOWER(email) = ?').run(
    actualDelta + milestoneBonus,
    pointsEarned,
    10 + Math.round(pointsEarned * 0.5),
    email
  );

  if (milestoneBonus > 0) {
    db.prepare(
      'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(email, milestoneBonus, 'Stage Milestone Reward', 'booster', new Date().toISOString());
  }

  const justUnlockedElite = checkAndUnlockEliteTier(email);
  const updatedRow = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email) as Record<string, unknown>;
  res.json({
    user: mapUserRow(updatedRow),
    clicker: { clicks: nextClicks, earnedToday: nextEarned, nextReset, unlockedMilestones: unlocked },
    newlyUnlocked,
    justUnlockedElite,
  });
});

app.post('/api/member/booster', (req, res) => {
  const email = verifyMemberBearer(req.headers.authorization);
  if (!email) {
    res.status(401).json({ error: 'Member sign-in required.' });
    return;
  }

  const costPoints = Math.max(1, Math.round(Number(req.body?.costPoints || 0)));
  const kind = req.body?.kind === 'crate' ? 'crate' : 'surge';
  const crateEur = Math.max(0, Math.min(500, Number(req.body?.crateEur || 100)));

  const row = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email) as Record<string, unknown> | undefined;
  if (!row || Number(row.points) < costPoints) {
    res.status(400).json({ error: 'Insufficient Stage Points.' });
    return;
  }

  const cfg = mapConfigRow();
  const personalDailyCap = Boolean(row.elite_unlocked) ? cfg.dailyClickerMax * 2 : cfg.dailyClickerMax;
  const clicker = getOrResetClicker(email);
  const remaining = Math.max(0, personalDailyCap - clicker.earnedToday);
  const crateGain = kind === 'crate' ? Math.min(crateEur, remaining) : 0;

  if (kind === 'crate' && crateGain > 0) {
    const nextEarned = clicker.earnedToday + crateGain;
    db.prepare(
      `INSERT INTO clicker_state (user_email, clicks, earned_today, next_reset, unlocked_milestones)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_email) DO UPDATE SET earned_today = excluded.earned_today`
    ).run(email, clicker.clicks, nextEarned, clicker.nextReset, JSON.stringify(clicker.unlockedMilestones));

    db.prepare(
      'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(email, crateGain, 'Stage Booster Crate', 'booster', new Date().toISOString());
  }

  db.prepare('UPDATE users SET points = points - ?, balance = balance + ? WHERE LOWER(email) = ?').run(
    costPoints,
    crateGain,
    email
  );

  const updatedRow = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email) as Record<string, unknown>;
  res.json({
    user: mapUserRow(updatedRow),
    clicker: getOrResetClicker(email),
    crateGain,
  });
});

// Pure Stage Points reward route — keeps arcade & post-cap engagement rewarding even after €2,000 daily tap cap
app.post('/api/member/clicker/points', (req, res) => {
  const email = verifyMemberBearer(req.headers.authorization);
  if (!email) {
    res.status(401).json({ error: 'Member sign-in required.' });
    return;
  }
  const pointsEarned = Math.max(1, Math.min(400, Math.round(Number(req.body?.pointsEarned || 0))));
  const bonusClicks = Math.max(0, Math.min(20, Math.round(Number(req.body?.clicks || 1))));
  db.prepare('UPDATE users SET points = points + ?, xp = xp + ? WHERE LOWER(email) = ?').run(
    pointsEarned,
    Math.max(2, pointsEarned),
    email
  );
  const clicker = getOrResetClicker(email);
  db.prepare(
    `INSERT INTO clicker_state (user_email, clicks, earned_today, next_reset, unlocked_milestones)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_email) DO UPDATE SET clicks = excluded.clicks`
  ).run(email, clicker.clicks + bonusClicks, clicker.earnedToday, clicker.nextReset, JSON.stringify(clicker.unlockedMilestones));
  const updatedRow = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email) as Record<string, unknown>;
  res.json({
    user: mapUserRow(updatedRow),
    clicker: getOrResetClicker(email),
  });
});

// Convert Stage Points into EUR Balance anytime (default 4 PTS = €1, i.e. 100 PTS = €25)
app.post('/api/member/points/convert', (req, res) => {
  const email = verifyMemberBearer(req.headers.authorization);
  if (!email) {
    res.status(401).json({ error: 'Member sign-in required.' });
    return;
  }
  const cfg = mapConfigRow();
  const rate = Math.max(1, Number(cfg.pointsPerEuroRate || 4));
  const requestedPoints = Math.floor(Number(req.body?.points || 0));
  const convertiblePoints = Math.floor(requestedPoints / rate) * rate;
  if (convertiblePoints < rate) {
    res.status(400).json({ error: `Enter at least ${rate} Stage Points to convert into €1.` });
    return;
  }
  const row = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email) as Record<string, unknown> | undefined;
  if (!row || Number(row.points) < convertiblePoints) {
    res.status(400).json({ error: 'Insufficient Stage Points for conversion.' });
    return;
  }
  const eliteMult = Boolean(row.elite_unlocked) ? 2 : 1;
  const eurGain = Math.floor(convertiblePoints / rate) * eliteMult;
  const now = new Date().toISOString();
  db.prepare('UPDATE users SET points = points - ?, balance = balance + ? WHERE LOWER(email) = ?').run(
    convertiblePoints,
    eurGain,
    email
  );
  db.prepare(
    'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(
    email,
    eurGain,
    `Points Conversion (${convertiblePoints} PTS → €${eurGain}${eliteMult > 1 ? ' · 2× Elite' : ''})`,
    'conversion',
    now
  );

  const justUnlockedElite = checkAndUnlockEliteTier(email);
  const updatedRow = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email) as Record<string, unknown>;
  res.json({
    user: mapUserRow(updatedRow),
    convertedPoints: convertiblePoints,
    eurGain,
    justUnlockedElite,
  });
});

// Request EUR withdrawal (minimum configured at €10,000 by default)
app.post('/api/member/withdrawals', (req, res) => {
  const email = verifyMemberBearer(req.headers.authorization);
  if (!email) {
    res.status(401).json({ error: 'Member sign-in required.' });
    return;
  }
  const cfg = mapConfigRow();
  const amountEur = Math.floor(Number(req.body?.amountEur || 0));
  const method = typeof req.body?.method === 'string' && req.body.method.trim() ? req.body.method.trim().slice(0, 60) : 'SEPA Bank Transfer';
  const destination = typeof req.body?.destination === 'string' ? req.body.destination.trim().slice(0, 140) : '';

  const row = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email) as Record<string, unknown> | undefined;
  const currentBal = Number(row?.balance || 0);
  const threshold = Number(cfg.minWithdrawalEur || 10000);
  if (currentBal < threshold) {
    const remaining = Math.max(0, Math.ceil(threshold - currentBal));
    const pct = Math.min(99, Math.round((currentBal / threshold) * 100));
    res.status(400).json({
      error: `You're close to withdrawal (${pct}% reached)! Earn €${remaining.toLocaleString('en-IE')} more to reach €${threshold.toLocaleString('en-IE')} and unlock withdrawals + 2× Elite earnings.`,
    });
    return;
  }
  if (!destination || destination.length < 5) {
    res.status(400).json({ error: 'Please provide a valid IBAN, account email, or payout reference.' });
    return;
  }
  if (amountEur < threshold) {
    res.status(400).json({
      error: `Minimum withdrawal is €${threshold.toLocaleString('en-IE')}. Your current eligible balance is €${Math.floor(currentBal).toLocaleString('en-IE')}.`,
    });
    return;
  }
  if (!row || currentBal < amountEur) {
    res.status(400).json({
      error: `Insufficient EUR balance for €${amountEur.toLocaleString('en-IE')}. Available balance: €${Math.floor(currentBal).toLocaleString('en-IE')}.`,
    });
    return;
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE users SET balance = balance - ? WHERE LOWER(email) = ?').run(amountEur, email);
  const info = db
    .prepare(
      `INSERT INTO withdrawals (user_email, user_name, amount_eur, method, destination, status, admin_note, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', '', ?)`
    )
    .run(email, String(row.name), amountEur, method, destination, now);

  db.prepare(
    'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(email, -amountEur, `Withdrawal Request (€${amountEur.toLocaleString('en-IE')} · ${method})`, 'withdrawal', now);

  db.prepare(
    'INSERT INTO support_messages (sender_email, sender_name, sender_role, message, created_at, read_by_user, read_by_admin) VALUES (?, ?, ?, ?, ?, 1, 0)'
  ).run(
    email,
    String(row.name),
    'user',
    `[Withdrawal Request · €${amountEur.toLocaleString('en-IE')}] Method: ${method} · Destination: ${destination}`,
    now
  );

  const created = db.prepare('SELECT * FROM withdrawals WHERE id = ?').get(info.lastInsertRowid) as Record<string, unknown>;
  const freshUser = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(email) as Record<string, unknown>;
  void dispatchAdminNotification({
    kind: 'withdrawal',
    title: `Withdrawal Request: €${amountEur.toLocaleString('en-IE')} (${String(row.name)})`,
    body: `${String(row.name)} requested a payout of €${amountEur.toLocaleString('en-IE')} via ${method}. Destination: ${destination}`,
    senderEmail: email,
    senderName: String(row.name),
  });
  res.json({
    withdrawal: mapWithdrawalRow(created),
    user: mapUserRow(freshUser),
  });
});

// Member saved payout accounts & cards
app.get('/api/member/payout-methods', (req, res) => {
  const email = verifyMemberBearer(req.headers.authorization);
  if (!email) {
    res.status(401).json({ error: 'Member sign-in required.' });
    return;
  }
  const rows = db
    .prepare('SELECT * FROM payout_methods WHERE LOWER(user_email) = ? ORDER BY is_default DESC, id DESC')
    .all(email) as Record<string, unknown>[];
  res.json({ payoutMethods: rows.map(mapPayoutMethodRow) });
});

app.post('/api/member/payout-methods', (req, res) => {
  const email = verifyMemberBearer(req.headers.authorization);
  if (!email) {
    res.status(401).json({ error: 'Member sign-in required.' });
    return;
  }
  const kindRaw = typeof req.body?.kind === 'string' ? req.body.kind : 'bank';
  const kind = (kindRaw === 'card' || kindRaw === 'wallet' ? kindRaw : 'bank') as 'bank' | 'card' | 'wallet';
  const accountHolder = typeof req.body?.accountHolder === 'string' ? req.body.accountHolder.trim().slice(0, 80) : '';
  const institution = typeof req.body?.institution === 'string' ? req.body.institution.trim().slice(0, 80) : '';
  const rawRef = typeof req.body?.accountRef === 'string' ? req.body.accountRef.trim().slice(0, 120) : '';
  const labelInput = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 60) : '';
  const expiry = typeof req.body?.expiry === 'string' ? req.body.expiry.trim().slice(0, 12) : '';
  const brandInput = typeof req.body?.brand === 'string' ? req.body.brand.trim().slice(0, 30) : '';
  const makeDefault = Boolean(req.body?.isDefault);

  if (!accountHolder || accountHolder.length < 2) {
    res.status(400).json({ error: 'Please enter the account or card holder name.' });
    return;
  }
  if (kind === 'card') {
    const digits = rawRef.replace(/\D/g, '');
    if (digits.length < 12 || digits.length > 19) {
      res.status(400).json({ error: 'Please enter a valid 12–19 digit card number.' });
      return;
    }
    if (!/^(0[1-9]|1[0-2])\/\d{2,4}$/.test(expiry)) {
      res.status(400).json({ error: 'Please enter card expiry in MM/YY format.' });
      return;
    }
  } else if (kind === 'bank') {
    if (rawRef.replace(/\s+/g, '').length < 6) {
      res.status(400).json({ error: 'Please enter a valid account identifier or payout reference.' });
      return;
    }
  } else if (rawRef.length < 4) {
    res.status(400).json({ error: 'Please enter a valid wallet email or account handle.' });
    return;
  }

  const { maskedRef, safeRef, detectedBrand } = maskPayoutRef(kind, rawRef);
  const brand = brandInput || detectedBrand || (kind === 'bank' ? 'Direct' : 'Wallet');
  const defaultInst =
    institution || (kind === 'card' ? `${brand} Card` : kind === 'bank' ? 'Direct Account' : 'Digital Wallet');
  const label = labelInput || (kind === 'card' ? `${brand} ${maskedRef.slice(-4)}` : defaultInst);

  const existingCountRow = db
    .prepare('SELECT COUNT(*) as c FROM payout_methods WHERE LOWER(user_email) = ?')
    .get(email) as { c?: number };
  const isDefault = makeDefault || Number(existingCountRow?.c || 0) === 0 ? 1 : 0;

  if (isDefault === 1) {
    db.prepare('UPDATE payout_methods SET is_default = 0 WHERE LOWER(user_email) = ?').run(email);
  }

  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO payout_methods (user_email, kind, label, account_holder, institution, account_ref, masked_ref, expiry, brand, is_default, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(email, kind, label, accountHolder, defaultInst, safeRef, maskedRef, expiry, brand, isDefault, now);

  const created = db.prepare('SELECT * FROM payout_methods WHERE id = ?').get(info.lastInsertRowid) as Record<string, unknown>;
  const allRows = db
    .prepare('SELECT * FROM payout_methods WHERE LOWER(user_email) = ? ORDER BY is_default DESC, id DESC')
    .all(email) as Record<string, unknown>[];

  res.json({
    payoutMethod: mapPayoutMethodRow(created),
    payoutMethods: allRows.map(mapPayoutMethodRow),
  });
});

app.post('/api/member/payout-methods/:id/default', (req, res) => {
  const email = verifyMemberBearer(req.headers.authorization);
  if (!email) {
    res.status(401).json({ error: 'Member sign-in required.' });
    return;
  }
  const id = Number(req.params.id);
  const owned = db
    .prepare('SELECT id FROM payout_methods WHERE id = ? AND LOWER(user_email) = ?')
    .get(id, email);
  if (!owned) {
    res.status(404).json({ error: 'Saved payout method not found.' });
    return;
  }
  db.prepare('UPDATE payout_methods SET is_default = 0 WHERE LOWER(user_email) = ?').run(email);
  db.prepare('UPDATE payout_methods SET is_default = 1 WHERE id = ? AND LOWER(user_email) = ?').run(id, email);
  const allRows = db
    .prepare('SELECT * FROM payout_methods WHERE LOWER(user_email) = ? ORDER BY is_default DESC, id DESC')
    .all(email) as Record<string, unknown>[];
  res.json({ payoutMethods: allRows.map(mapPayoutMethodRow) });
});

app.delete('/api/member/payout-methods/:id', (req, res) => {
  const email = verifyMemberBearer(req.headers.authorization);
  if (!email) {
    res.status(401).json({ error: 'Member sign-in required.' });
    return;
  }
  const id = Number(req.params.id);
  db.prepare('DELETE FROM payout_methods WHERE id = ? AND LOWER(user_email) = ?').run(id, email);
  const remaining = db
    .prepare('SELECT * FROM payout_methods WHERE LOWER(user_email) = ? ORDER BY is_default DESC, id DESC')
    .all(email) as Record<string, unknown>[];
  if (remaining.length > 0 && !remaining.some((r) => Boolean(r.is_default))) {
    db.prepare('UPDATE payout_methods SET is_default = 1 WHERE id = ?').run(Number(remaining[0].id));
    const refreshed = db
      .prepare('SELECT * FROM payout_methods WHERE LOWER(user_email) = ? ORDER BY is_default DESC, id DESC')
      .all(email) as Record<string, unknown>[];
    res.json({ payoutMethods: refreshed.map(mapPayoutMethodRow) });
    return;
  }
  res.json({ payoutMethods: remaining.map(mapPayoutMethodRow) });
});

app.post('/api/member/bookings', (req, res) => {
  const email = verifyMemberBearer(req.headers.authorization);
  if (!email) {
    res.status(401).json({ error: 'Member sign-in required.' });
    return;
  }
  const userRow = db.prepare('SELECT name FROM users WHERE LOWER(email) = ?').get(email) as { name: string } | undefined;
  const date = typeof req.body?.date === 'string' ? req.body.date.trim() : '';
  const venue = typeof req.body?.venue === 'string' ? req.body.venue.trim() : '';
  const tier = typeof req.body?.tier === 'string' ? req.body.tier.trim() : '';
  if (!date || !venue || !tier || !userRow) {
    res.status(400).json({ error: 'Date, venue, and tier are required.' });
    return;
  }
  const quantity = Math.max(1, Math.min(20, Math.round(Number(req.body?.quantity || 1))));
  const unitPrice = Math.max(0, Number(req.body?.priceEur || 0));
  const totalEur = Math.round(unitPrice * 100) / 100;
  const paymentReference =
    typeof req.body?.paymentReference === 'string' ? req.body.paymentReference.trim().slice(0, 120) : '';
  const paymentStatus = paymentReference ? 'submitted' : 'unpaid';
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO bookings (client_email, client_name, date, venue, tier, status, price_eur, quantity, payment_status, payment_reference, admin_note, created_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, '', ?)`
    )
    .run(email, userRow.name, date, venue, tier, totalEur, quantity, paymentStatus, paymentReference, now);

  const created = db.prepare('SELECT * FROM bookings WHERE id = ?').get(info.lastInsertRowid) as Record<string, unknown>;
  void dispatchAdminNotification({
    kind: 'booking',
    title: `Ticket Reservation: ${venue} (${userRow.name})`,
    body: `${userRow.name} reserved ${quantity} ticket(s) for ${venue} on ${date} · ${tier} · Total: €${totalEur.toLocaleString('en-IE')} · Payment: ${paymentStatus.toUpperCase()}${paymentReference ? ` (Ref: ${paymentReference})` : ''}`,
    senderEmail: email,
    senderName: userRow.name,
  });
  res.json({ booking: mapBookingRow(created) });
});

// ==================== VOLUNTEER APPLICATIONS (MULTI-TIME + INSTANT REWARDS) ====================
app.post('/api/volunteers/apply', async (req, res) => {
  const memberTokenEmail = verifyMemberBearer(req.headers.authorization);
  const memberName = typeof req.body?.memberName === 'string' ? req.body.memberName.trim() : '';
  const bodyEmail = typeof req.body?.memberEmail === 'string' ? req.body.memberEmail.trim().toLowerCase() : '';
  const memberEmail = memberTokenEmail || bodyEmail;

  const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
  const city = typeof req.body?.city === 'string' ? req.body.city.trim() : 'Paris';
  const planId = typeof req.body?.planId === 'string' ? req.body.planId.trim() : '';
  const availability = typeof req.body?.availability === 'string' ? req.body.availability.trim() : '';
  const skills = typeof req.body?.skills === 'string' ? req.body.skills.trim() : '';
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

  if (!memberName || !memberEmail || !planId || !availability) {
    res.status(400).json({ error: 'Name, email, plan, and availability are required.' });
    return;
  }

  const planRow = db.prepare('SELECT * FROM volunteer_plans WHERE id = ?').get(planId) as Record<string, unknown> | undefined;
  if (!planRow) {
    res.status(404).json({ error: 'Selected volunteer plan not found.' });
    return;
  }

  const rawContribution = Number(req.body?.contributionEur || 0);
  const contributionEur = Number.isFinite(rawContribution) ? Math.max(0, Math.min(50000, Math.round(rawContribution))) : 0;

  const plan = mapPlanRow(planRow);
  const now = new Date().toISOString();

  // Dynamic stacked perks based on chosen custom contribution range
  const bonusEur = contributionEur > 0 ? Math.round(contributionEur * 0.25) : 0;
  const bonusPoints = contributionEur > 0 ? Math.round(contributionEur * 2.5) : 0;
  const totalRewardEur = plan.rewardEur + bonusEur;
  const totalRewardPoints = plan.rewardPoints + bonusPoints;

  let merchReward = plan.merchReward;
  let accessReward = plan.accessReward;
  let passReward = plan.passReward;
  if (contributionEur >= 500) {
    merchReward = `${plan.merchReward} + Signed Collector Vinyl Box`;
    accessReward = 'VIP Backstage & Private Meet and Greet Access';
    passReward = 'Front-Row Meet & Greet + Backstage Patron Pass';
  } else if (contributionEur >= 250) {
    merchReward = `${plan.merchReward} + Embroidered Tour Hoodie`;
    accessReward = 'Soundcheck Lounge & Meet and Greet Access';
    passReward = 'Priority Meet & Greet Supporter Pass';
  } else if (contributionEur >= 100) {
    merchReward = `${plan.merchReward} + Tour Poster Edition`;
    accessReward = 'Early Soundcheck Backstage Access';
  }

  const info = db
    .prepare(
      `INSERT INTO volunteer_applications
       (member_email, member_name, phone, city, plan_id, plan_title, charity_name, availability, skills, notes, status, admin_reply, reward_eur, reward_points, merch_reward, access_reward, pass_reward, contribution_eur, read_by_admin, read_by_user, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', '', ?, ?, ?, ?, ?, ?, 0, 1, ?)`
    )
    .run(
      memberEmail,
      memberName,
      phone,
      city,
      plan.id,
      plan.title,
      plan.charityName,
      availability,
      skills,
      notes,
      totalRewardEur,
      totalRewardPoints,
      merchReward,
      accessReward,
      passReward,
      contributionEur,
      now
    );

  // Immediately grant rewards onto existing member account if present (supports unlimited repeat volunteering!)
  let updatedUser = null;
  const userRow = db
    .prepare('SELECT * FROM users WHERE LOWER(email) = ?')
    .get(memberEmail) as Record<string, unknown> | undefined;
  if (userRow) {
    const merch = [...safeParseArray(userRow.merchandise), merchReward];
    const access = Array.from(new Set([...safeParseArray(userRow.exclusive_access), accessReward]));
    const passes = [...safeParseArray(userRow.event_passes), `${passReward} (${availability})`];

    const badgeSet = new Set(safeParseArray(userRow.badges));
    badgeSet.add('Tour Volunteer');
    const nextVolCount = Number(userRow.volunteer_count || 0) + 1;
    if (nextVolCount >= 2) badgeSet.add('Repeat Volunteer');
    if (contributionEur >= 250) badgeSet.add('VIP Patron Volunteer');

    db.prepare(
      `UPDATE users SET
         balance = balance + ?,
         points = points + ?,
         xp = xp + 100,
         merchandise = ?,
         exclusive_access = ?,
         event_passes = ?,
         badges = ?,
         volunteer_count = volunteer_count + 1
       WHERE LOWER(email) = ?`
    ).run(
      totalRewardEur,
      totalRewardPoints,
      JSON.stringify(merch),
      JSON.stringify(access),
      JSON.stringify(passes),
      JSON.stringify(Array.from(badgeSet)),
      memberEmail
    );

    db.prepare(
      'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(
      memberEmail,
      totalRewardEur,
      `Volunteer Reward: ${plan.title}${contributionEur > 0 ? ` (€${contributionEur} pledge)` : ''}`,
      'volunteer',
      now
    );

    const freshUserRow = db.prepare('SELECT * FROM users WHERE LOWER(email) = ?').get(memberEmail) as Record<string, unknown>;
    updatedUser = mapUserRow(freshUserRow);
  }

  // Log notification into Admin support stream + multi-channel notification center (Dashboard, Gmail, optional Webhook)
  db.prepare(
    'INSERT INTO support_messages (sender_email, sender_name, sender_role, message, created_at, read_by_user, read_by_admin) VALUES (?, ?, ?, ?, ?, 1, 0)'
  ).run(
    memberEmail,
    memberName,
    'user',
    `[Volunteer Application · ${plan.title}]${contributionEur > 0 ? ` Contribution: €${contributionEur} ·` : ''} Availability: ${availability} · Charity: ${plan.charityName}${notes ? ` · Note: ${notes}` : ''}`,
    now
  );

  const notificationChannels = await dispatchAdminNotification({
    kind: 'volunteer',
    title: `Volunteer Submission: ${plan.title} — ${memberName}`,
    body: [
      `Plan: ${plan.title}`,
      `Charity: ${plan.charityName}`,
      `Volunteer: ${memberName} (${memberEmail})`,
      `Phone: ${phone || 'Not provided'} · City: ${city}`,
      `Availability: ${availability}`,
      `Contribution: €${contributionEur}`,
      `Skills: ${skills || 'General Hospitality'}`,
      notes ? `Notes: ${notes}` : '',
      `Rewards Credited: +€${totalRewardEur} · +${totalRewardPoints} PTS · ${merchReward} · ${accessReward} · ${passReward}`,
    ]
      .filter(Boolean)
      .join('\n'),
    senderEmail: memberEmail,
    senderName: memberName,
  });

  const createdApp = db
    .prepare('SELECT * FROM volunteer_applications WHERE id = ?')
    .get(info.lastInsertRowid) as Record<string, unknown>;

  const cfg = mapConfigRow();
  res.json({
    application: mapVolunteerAppRow(createdApp),
    updatedUser,
    notificationChannels: {
      dashboard: notificationChannels.dashboard,
      emailStatus: notificationChannels.emailStatus,
      whatsappStatus: notificationChannels.whatsappStatus,
      webhookStatus: notificationChannels.webhookStatus,
      publicSupportEmail: cfg.publicSupportEmail,
      adminWhatsapp: notificationChannels.adminWhatsapp,
      gmailComposeUrl: notificationChannels.gmailComposeUrl,
      whatsappUrl: notificationChannels.whatsappUrl,
    },
  });
});

// ==================== CHAT / SUPPORT MESSAGES ====================
app.get('/api/messages/thread', (req, res) => {
  const email = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';
  if (!email) {
    res.json({ messages: [] });
    return;
  }
  const rows = db
    .prepare('SELECT * FROM support_messages WHERE LOWER(sender_email) = ? ORDER BY id ASC')
    .all(email) as Record<string, unknown>[];
  res.json({ messages: rows.map(mapMessageRow) });
});

app.post('/api/messages/send', async (req, res) => {
  const senderName = typeof req.body?.senderName === 'string' ? req.body.senderName.trim() : '';
  const senderEmail = typeof req.body?.senderEmail === 'string' ? req.body.senderEmail.trim().toLowerCase() : '';
  const senderRole = req.body?.senderRole === 'assistant' ? 'assistant' : 'user';
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const readByUser = req.body?.readByUser ? 1 : senderRole === 'user' ? 1 : 0;
  const readByAdmin = senderRole === 'assistant' ? 1 : 0;

  if (!senderEmail || !message) {
    res.status(400).json({ error: 'Sender email and message are required.' });
    return;
  }

  const now = new Date().toISOString();
  const info = db
    .prepare(
      'INSERT INTO support_messages (sender_email, sender_name, sender_role, message, created_at, read_by_user, read_by_admin) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(senderEmail, senderName || senderEmail, senderRole, message, now, readByUser, readByAdmin);

  let notificationChannels: Awaited<ReturnType<typeof dispatchAdminNotification>> | undefined;
  if (senderRole === 'user') {
    notificationChannels = await dispatchAdminNotification({
      kind: 'message',
      title: `New Message from ${senderName || senderEmail}`,
      body: message,
      senderEmail,
      senderName: senderName || senderEmail,
    });
  }

  const row = db.prepare('SELECT * FROM support_messages WHERE id = ?').get(info.lastInsertRowid) as Record<string, unknown>;
  res.json({ message: mapMessageRow(row), notificationChannels });
});

app.post('/api/messages/mark-user-read', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (email) {
    db.prepare('UPDATE support_messages SET read_by_user = 1 WHERE LOWER(sender_email) = ?').run(email);
    db.prepare('UPDATE volunteer_applications SET read_by_user = 1 WHERE LOWER(member_email) = ?').run(email);
  }
  res.json({ ok: true });
});

// ==================== WEB PUSH NOTIFICATIONS ====================
app.get('/api/push/vapid-key', (_req, res) => {
  res.json({ publicKey: VAPID_KEYS.publicKey });
});

app.post('/api/push/subscribe', (req, res) => {
  const subscription = req.body?.subscription as { endpoint?: string; keys?: unknown } | undefined;
  if (!subscription || typeof subscription.endpoint !== 'string' || !subscription.endpoint.startsWith('http')) {
    res.status(400).json({ error: 'Valid push subscription endpoint is required.' });
    return;
  }
  const isAdminAuth = verifyAdminBearer(req.headers.authorization);
  const memberEmail = verifyMemberBearer(req.headers.authorization);
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const role: 'admin' | 'member' = isAdminAuth || req.body?.role === 'admin' ? 'admin' : 'member';
  const subjectEmail = isAdminAuth
    ? 'admin'
    : memberEmail || rawEmail || 'guest@stephaneicher.com';
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 180);

  db.prepare(
    `INSERT INTO push_subscriptions (endpoint, subject_email, role, subscription_json, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       subject_email = excluded.subject_email,
       role = excluded.role,
       subscription_json = excluded.subscription_json,
       user_agent = excluded.user_agent`
  ).run(
    subscription.endpoint,
    subjectEmail,
    role,
    JSON.stringify(subscription),
    userAgent,
    new Date().toISOString()
  );

  res.json({ ok: true, role });
});

app.post('/api/push/unsubscribe', (req, res) => {
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
  if (endpoint) {
    db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
  }
  res.json({ ok: true });
});

app.post('/api/push/test', async (req, res) => {
  const isAdminAuth = verifyAdminBearer(req.headers.authorization);
  const memberEmail = verifyMemberBearer(req.headers.authorization);
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const sent = isAdminAuth
    ? await sendPushToTargets({
        role: 'admin',
        title: 'Management Desk Alerts Ready',
        body: 'Live notifications are active on this device for new bookings, withdrawals, and messages.',
        tag: 'test-admin-push',
      })
    : await sendPushToTargets({
        subjectEmail: memberEmail || rawEmail || 'guest@stephaneicher.com',
        title: 'Stephan Eicher Circle',
        body: 'Push notifications are active for your Wallet, passes, and concert updates.',
        tag: 'test-member-push',
      });
  res.json({ ok: true, sent });
});

// ==================== ADMIN AUTHENTICATION & FULL DATABASE CRUD ====================
app.get('/api/admin/status', (req, res) => {
  ensureAdminAccount();
  const claimed = db.prepare('SELECT salt, hash, email FROM admin_creds WHERE id = 1').get() as
    | { salt: string; hash: string; email?: string }
    | undefined;
  const authenticated = verifyAdminBearer(req.headers.authorization);
  res.json({
    configured: Boolean(claimed),
    requiresEmail: true,
    source: 'database',
    authenticated,
  });
});

app.post('/api/admin/claim', (req, res) => {
  ensureAdminAccount();
  res.status(409).json({ error: 'Management access is ready. Please sign in with your credentials.' });
});

app.post('/api/admin/login', (req, res) => {
  ensureAdminAccount();
  const rawLogin =
    typeof req.body?.email === 'string'
      ? req.body.email
      : typeof req.body?.username === 'string'
        ? req.body.username
        : typeof req.body?.login === 'string'
          ? req.body.login
          : '';
  const submittedLogin = rawLogin.trim().toLowerCase();
  const passcode = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
  if (!submittedLogin || !passcode) {
    res.status(400).json({ error: 'Admin email/username and password are required.' });
    return;
  }
  const envUsername = (process.env.ADMIN_USERNAME || 'Admin').trim().toLowerCase();
  const envEmail = (process.env.ADMIN_EMAIL || 'martinantoinede@gmail.com').trim().toLowerCase();
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  if (envPass) {
    const idOk =
      safeEqualString(submittedLogin, envUsername) || safeEqualString(submittedLogin, envEmail);
    const isDefaultEnv =
      safeEqualString(envPass, 'Admin111') || safeEqualString(envPass, 'admin111');
    const passOk =
      safeEqualString(passcode, envPass) ||
      (isDefaultEnv &&
        (safeEqualString(passcode, 'admin111') || safeEqualString(passcode, 'Admin111')));
    if (!idOk || !passOk) {
      res.status(401).json({ error: 'Invalid admin credentials.' });
      return;
    }
    res.json({ token: issueAdminToken() });
    return;
  }

  const claimed = db.prepare('SELECT email, username, salt, hash, alt_hash FROM admin_creds WHERE id = 1').get() as
    | { email?: string; username?: string; salt: string; hash: string; alt_hash?: string }
    | undefined;
  if (!claimed) {
    res.status(409).json({ error: 'Admin credentials have not been configured yet.' });
    return;
  }
  const storedEmail = (claimed.email || envEmail).trim().toLowerCase();
  const storedUsername = (claimed.username || envUsername).trim().toLowerCase();
  const idMatches =
    safeEqualString(submittedLogin, storedUsername) || safeEqualString(submittedLogin, storedEmail);
  if (!idMatches) {
    res.status(401).json({ error: 'Invalid admin credentials.' });
    return;
  }
  const candidateHash = hashSecret(passcode, claimed.salt);
  const passMatches =
    safeEqualHex(candidateHash, claimed.hash) ||
    (claimed.alt_hash ? safeEqualHex(candidateHash, claimed.alt_hash) : false);
  if (!passMatches) {
    res.status(401).json({ error: 'Invalid admin credentials.' });
    return;
  }
  res.json({ token: issueAdminToken() });
});

app.post('/api/admin/logout', (req, res) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const tok = authHeader.slice(7).trim();
    ADMIN_TOKENS.delete(tok);
    db.prepare('DELETE FROM app_sessions WHERE token = ?').run(tok);
    db.prepare('INSERT OR REPLACE INTO revoked_tokens (token, expires_at) VALUES (?, ?)').run(
      tok,
      Date.now() + 24 * 60 * 60 * 1000
    );
  }
  res.json({ ok: true });
});

app.put('/api/admin/credentials', requireAdmin, (req, res) => {
  const existing = db.prepare('SELECT email, username, salt, hash, alt_hash FROM admin_creds WHERE id = 1').get() as
    | { email?: string; username?: string; salt: string; hash: string; alt_hash?: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Admin account not found.' });
    return;
  }
  const nextEmail =
    typeof req.body?.email === 'string' && req.body.email.trim().includes('@')
      ? req.body.email.trim().toLowerCase().slice(0, 160)
      : (existing.email || 'martinantoinede@gmail.com').trim().toLowerCase();
  const nextUsername =
    typeof req.body?.username === 'string' && req.body.username.trim().length >= 2
      ? req.body.username.trim().toLowerCase().slice(0, 60)
      : (existing.username || 'admin').trim().toLowerCase();
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword.trim() : '';

  if (newPassword) {
    if (newPassword.length < 6 || newPassword.length > 128) {
      res.status(400).json({ error: 'New admin password must be between 6 and 128 characters.' });
      return;
    }
    if (!currentPassword) {
      res.status(400).json({ error: 'Enter your current admin password to set a new password.' });
      return;
    }
    const candidate = hashSecret(currentPassword, existing.salt);
    const matchesCurrent =
      safeEqualHex(candidate, existing.hash) ||
      (existing.alt_hash ? safeEqualHex(candidate, existing.alt_hash) : false);
    if (!matchesCurrent) {
      res.status(401).json({ error: 'Current admin password is incorrect.' });
      return;
    }
    const nextSalt = crypto.randomBytes(16).toString('hex');
    const nextHash = hashSecret(newPassword, nextSalt);
    db.prepare('UPDATE admin_creds SET email = ?, username = ?, salt = ?, hash = ?, alt_hash = ? WHERE id = 1').run(
      nextEmail,
      nextUsername,
      nextSalt,
      nextHash,
      ''
    );
  } else {
    db.prepare('UPDATE admin_creds SET email = ?, username = ? WHERE id = 1').run(nextEmail, nextUsername);
  }

  res.json({
    adminAccount: {
      email: nextEmail,
      username: nextUsername,
    },
  });
});

function requireAdmin(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (!verifyAdminBearer(req.headers.authorization)) {
    res.status(401).json({ error: 'Admin authorization required.' });
    return;
  }
  next();
}

app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  const users = (db.prepare('SELECT * FROM users ORDER BY id DESC').all() as Record<string, unknown>[]).map(mapUserRow);
  const bookings = (db.prepare('SELECT * FROM bookings ORDER BY id DESC').all() as Record<string, unknown>[]).map(mapBookingRow);
  const volunteers = (
    db.prepare('SELECT * FROM volunteer_applications ORDER BY id DESC').all() as Record<string, unknown>[]
  ).map(mapVolunteerAppRow);
  const messages = (
    db.prepare('SELECT * FROM support_messages ORDER BY id DESC').all() as Record<string, unknown>[]
  ).map(mapMessageRow);
  const charities = (db.prepare('SELECT * FROM charities ORDER BY rowid ASC').all() as Record<string, unknown>[]).map(mapCharityRow);
  const volunteerPlans = (
    db.prepare('SELECT * FROM volunteer_plans ORDER BY rowid ASC').all() as Record<string, unknown>[]
  ).map(mapPlanRow);
  const gallery = (db.prepare('SELECT * FROM gallery ORDER BY rowid DESC').all() as Record<string, unknown>[]).map(mapGalleryRow);
  const withdrawals = (db.prepare('SELECT * FROM withdrawals ORDER BY id DESC').all() as Record<string, unknown>[]).map(mapWithdrawalRow);
  const siteMedia = getSiteMediaSlots();
  const uploadedMedia = listUploadedMedia();
  const notifications = (
    db.prepare('SELECT * FROM admin_notifications ORDER BY id DESC LIMIT 50').all() as Record<string, unknown>[]
  ).map(mapNotificationRow);
  const adminRow = db.prepare('SELECT email, username FROM admin_creds WHERE id = 1').get() as
    | { email?: string; username?: string }
    | undefined;

  res.json({
    users,
    bookings,
    volunteers,
    messages,
    charities,
    volunteerPlans,
    gallery,
    siteMedia,
    withdrawals,
    uploadedMedia,
    notifications,
    cmsContent: getCmsContent(),
    tourDates: getTourDates(),
    config: mapConfigRow(),
    adminAccount: {
      email: String(adminRow?.email || 'martinantoinede@gmail.com'),
      username: String(adminRow?.username || 'admin'),
    },
  });
});

app.post('/api/admin/notifications/mark-read', requireAdmin, (_req, res) => {
  db.prepare('UPDATE admin_notifications SET read_by_admin = 1').run();
  res.json({ ok: true });
});

app.post('/api/admin/notifications/test', requireAdmin, async (_req, res) => {
  const dispatch = await dispatchAdminNotification({
    kind: 'message',
    title: 'Admin Channel Test — Stephan Eicher Platform',
    body: 'Instant notification routing check confirmed across your connected Admin Dashboard, Gmail alert target, and webhook channel.',
    senderEmail: mapConfigRow().adminNotificationEmail,
    senderName: 'System Verification',
  });
  res.json({ dispatch });
});

app.get('/api/admin/webhook/logs', requireAdmin, (_req, res) => {
  const rows = db.prepare('SELECT * FROM webhook_logs ORDER BY id DESC LIMIT 25').all() as Record<string, unknown>[];
  res.json({ logs: rows.map(mapWebhookLogRow) });
});

app.post('/api/admin/webhook/test', requireAdmin, async (req, res) => {
  const cfg = mapConfigRow();
  const overrideUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const targetUrl = overrideUrl || cfg.webhookUrl || '';
  if (!targetUrl || !isSafeWebhookUrl(targetUrl)) {
    res.status(400).json({ error: 'Enter a valid public HTTPS webhook URL first.' });
    return;
  }
  const secretOverride = typeof req.body?.secret === 'string' ? req.body.secret.trim() : cfg.webhookSecret || '';
  const result = await deliverWebhookEvent({
    url: targetUrl,
    secret: secretOverride,
    eventKind: 'webhook.test',
    payload: {
      text: 'Stephan Eicher Management Desk — Live Webhook Test Ping OK',
      kind: 'webhook.test',
      title: 'Live Webhook Test Ping',
      message: 'Webhook delivery connection verified.',
      sentAt: new Date().toISOString(),
    },
  });
  res.json(result);
});

app.post('/api/admin/users', requireAdmin, (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  const city = typeof req.body?.city === 'string' && req.body.city.trim() ? req.body.city.trim() : 'Paris';
  if (!name || !email || !password) {
    res.status(400).json({ error: 'Name, email, and password are required.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'Email already exists.' });
    return;
  }
  const cfg = mapConfigRow();
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashSecret(password, salt);
  const now = new Date().toISOString();

  const info = db
    .prepare(
      `INSERT INTO users (name, email, password_salt, password_hash, approved, bonus_credited, balance, points, merchandise, exclusive_access, event_passes, volunteer_count, preferred_lang, preferred_currency, city, created_at)
       VALUES (?, ?, ?, ?, 1, 1, ?, 50, '[]', '[]', '[]', 0, 'fr', 'EUR', ?, ?)`
    )
    .run(name, email, salt, hash, cfg.welcomeBonusAmount, city, now);

  if (cfg.welcomeBonusAmount > 0) {
    db.prepare(
      'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(email, cfg.welcomeBonusAmount, 'Welcome Deposit (€200)', 'bonus', now);
  }
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid) as Record<string, unknown>;
  res.json({ user: mapUserRow(row) });
});

app.post('/api/admin/users/:id/approve', requireAdmin, (req, res) => {
  const userId = Number(req.params.id);
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const cfg = mapConfigRow();
  const creditBonus = row.bonus_credited ? 0 : cfg.welcomeBonusAmount;
  db.prepare('UPDATE users SET approved = 1, bonus_credited = 1, balance = balance + ? WHERE id = ?').run(
    creditBonus,
    userId
  );
  if (creditBonus > 0) {
    db.prepare(
      'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(String(row.email), creditBonus, 'Approval Welcome Deposit (€200)', 'bonus', new Date().toISOString());
  }
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
  res.json({ user: mapUserRow(updated), credited: creditBonus });
});

app.get('/api/admin/users/:id/details', requireAdmin, (req, res) => {
  const userId = Number(req.params.id);
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const email = String(row.email).toLowerCase();
  const payoutMethods = (
    db
      .prepare('SELECT * FROM payout_methods WHERE LOWER(user_email) = ? ORDER BY is_default DESC, id DESC')
      .all(email) as Record<string, unknown>[]
  ).map(mapPayoutMethodRow);
  const withdrawals = (
    db
      .prepare('SELECT * FROM withdrawals WHERE LOWER(user_email) = ? ORDER BY id DESC')
      .all(email) as Record<string, unknown>[]
  ).map(mapWithdrawalRow);
  const bookings = (
    db
      .prepare('SELECT * FROM bookings WHERE LOWER(client_email) = ? ORDER BY id DESC')
      .all(email) as Record<string, unknown>[]
  ).map(mapBookingRow);
  const ledger = (
    db
      .prepare('SELECT * FROM ledger_entries WHERE LOWER(user_email) = ? ORDER BY id DESC LIMIT 40')
      .all(email) as Record<string, unknown>[]
  ).map((r) => ({
    id: Number(r.id),
    userEmail: String(r.user_email),
    amount: Number(r.amount),
    label: String(r.label),
    kind: String(r.kind),
    createdAt: String(r.created_at),
  }));
  const volunteerApplications = (
    db
      .prepare('SELECT * FROM volunteer_applications WHERE LOWER(member_email) = ? ORDER BY id DESC')
      .all(email) as Record<string, unknown>[]
  ).map(mapVolunteerAppRow);

  const resetRow = db
    .prepare('SELECT expires_at FROM password_resets WHERE LOWER(email) = ?')
    .get(email) as { expires_at?: number } | undefined;

  res.json({
    user: mapUserRow(row),
    payoutMethods,
    withdrawals,
    bookings,
    ledger,
    volunteerApplications,
    security: {
      hasPassword: Boolean(row.password_hash),
      pendingRecoveryCode: Boolean(resetRow?.expires_at && Number(resetRow.expires_at) > Date.now()),
    },
  });
});

function sanitizeStringArray(input: unknown, fallback: string[]): string[] {
  if (!Array.isArray(input)) return fallback;
  return Array.from(
    new Set(
      input
        .map((v) => (typeof v === 'string' ? v.trim().slice(0, 100) : ''))
        .filter((v) => v.length > 0)
    )
  ).slice(0, 40);
}

app.put('/api/admin/users/:id', requireAdmin, (req, res) => {
  const userId = Number(req.params.id);
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const oldEmail = String(row.email).toLowerCase();
  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : String(row.name);
  const email = typeof req.body?.email === 'string' && req.body.email.trim() ? req.body.email.trim().toLowerCase() : oldEmail;
  if (email !== oldEmail) {
    const conflict = db.prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?').get(email, userId);
    if (conflict) {
      res.status(409).json({ error: 'Another member already uses this email address.' });
      return;
    }
  }
  const city = typeof req.body?.city === 'string' ? req.body.city.trim() : String(row.city);
  const preferredLang = typeof req.body?.preferredLang === 'string' ? req.body.preferredLang : String(row.preferred_lang);
  const preferredCurrency = typeof req.body?.preferredCurrency === 'string' ? req.body.preferredCurrency : String(row.preferred_currency);
  const balance = typeof req.body?.balance === 'number' && Number.isFinite(req.body.balance) ? Math.max(0, req.body.balance) : Number(row.balance);
  const points = typeof req.body?.points === 'number' && Number.isFinite(req.body.points) ? Math.max(0, Math.round(req.body.points)) : Number(row.points);
  const xp = typeof req.body?.xp === 'number' && Number.isFinite(req.body.xp) ? Math.max(0, Math.round(req.body.xp)) : Number(row.xp || 0);
  const volunteerCount =
    typeof req.body?.volunteerCount === 'number' && Number.isFinite(req.body.volunteerCount)
      ? Math.max(0, Math.round(req.body.volunteerCount))
      : Number(row.volunteer_count || 0);
  const checkInStreak =
    typeof req.body?.checkInStreak === 'number' && Number.isFinite(req.body.checkInStreak)
      ? Math.max(0, Math.round(req.body.checkInStreak))
      : Number(row.check_in_streak || 0);
  const totalCheckIns =
    typeof req.body?.totalCheckIns === 'number' && Number.isFinite(req.body.totalCheckIns)
      ? Math.max(0, Math.round(req.body.totalCheckIns))
      : Number(row.total_check_ins || 0);
  const approved = typeof req.body?.approved === 'boolean' ? (req.body.approved ? 1 : 0) : Number(row.approved);
  const badges = sanitizeStringArray(req.body?.badges, safeParseArray(row.badges));
  const merchandise = sanitizeStringArray(req.body?.merchandise, safeParseArray(row.merchandise));
  const exclusiveAccess = sanitizeStringArray(req.body?.exclusiveAccess, safeParseArray(row.exclusive_access));
  const eventPasses = sanitizeStringArray(req.body?.eventPasses, safeParseArray(row.event_passes));
  const eliteUnlocked =
    typeof req.body?.eliteUnlocked === 'boolean'
      ? req.body.eliteUnlocked
        ? 1
        : 0
      : Number(row.elite_unlocked || 0);
  const eliteTier =
    typeof req.body?.eliteTier === 'string'
      ? req.body.eliteTier.trim().slice(0, 60)
      : eliteUnlocked === 1
        ? String(row.elite_tier || 'Olympia Elite 2×')
        : '';
  const newPass = typeof req.body?.newPassword === 'string' ? req.body.newPassword.trim() : '';

  const cfg = mapConfigRow();
  let bonusCredited = Number(row.bonus_credited);
  let nextBalance = balance;
  if (approved === 1 && bonusCredited === 0) {
    bonusCredited = 1;
    nextBalance += cfg.welcomeBonusAmount;
    db.prepare(
      'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(email, cfg.welcomeBonusAmount, 'Approval Welcome Deposit (€200)', 'bonus', new Date().toISOString());
  }

  if (newPass.length >= 4) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashSecret(newPass, salt);
    db.prepare('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?').run(salt, hash, userId);
    db.prepare('DELETE FROM password_resets WHERE LOWER(email) = ?').run(oldEmail);
    db.prepare('DELETE FROM app_sessions WHERE kind = ? AND LOWER(subject) = ?').run('member', oldEmail);
    for (const [tok, sess] of MEMBER_TOKENS.entries()) {
      if (sess.email.toLowerCase() === oldEmail) {
        MEMBER_TOKENS.delete(tok);
      }
    }
  }

  db.prepare(
    `UPDATE users SET
       name = ?, email = ?, city = ?, preferred_lang = ?, preferred_currency = ?,
       balance = ?, points = ?, xp = ?, volunteer_count = ?, check_in_streak = ?, total_check_ins = ?,
       badges = ?, merchandise = ?, exclusive_access = ?, event_passes = ?,
       elite_unlocked = ?, elite_tier = ?, approved = ?, bonus_credited = ?
     WHERE id = ?`
  ).run(
    name,
    email,
    city,
    preferredLang,
    preferredCurrency,
    nextBalance,
    points,
    xp,
    volunteerCount,
    checkInStreak,
    totalCheckIns,
    JSON.stringify(badges),
    JSON.stringify(merchandise),
    JSON.stringify(exclusiveAccess),
    JSON.stringify(eventPasses),
    eliteUnlocked,
    eliteTier,
    approved,
    bonusCredited,
    userId
  );

  if (email !== oldEmail) {
    db.prepare('UPDATE clicker_state SET user_email = ? WHERE LOWER(user_email) = ?').run(email, oldEmail);
    db.prepare('UPDATE ledger_entries SET user_email = ? WHERE LOWER(user_email) = ?').run(email, oldEmail);
    db.prepare('UPDATE bookings SET client_email = ? WHERE LOWER(client_email) = ?').run(email, oldEmail);
    db.prepare('UPDATE withdrawals SET user_email = ? WHERE LOWER(user_email) = ?').run(email, oldEmail);
    db.prepare('UPDATE payout_methods SET user_email = ? WHERE LOWER(user_email) = ?').run(email, oldEmail);
    db.prepare('UPDATE volunteer_applications SET member_email = ? WHERE LOWER(member_email) = ?').run(email, oldEmail);
    db.prepare('UPDATE support_messages SET sender_email = ? WHERE LOWER(sender_email) = ?').run(email, oldEmail);
    db.prepare('UPDATE app_sessions SET subject = ? WHERE kind = ? AND LOWER(subject) = ?').run(email, 'member', oldEmail);
  }

  checkAndUnlockEliteTier(email);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
  res.json({ user: mapUserRow(updated) });
});

app.post('/api/admin/users/:id/adjust', requireAdmin, (req, res) => {
  const userId = Number(req.params.id);
  const delta = Number(req.body?.delta || 0);
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  const nextBal = Math.max(0, Number(row.balance) + delta);
  db.prepare('UPDATE users SET balance = ? WHERE id = ?').run(nextBal, userId);
  db.prepare(
    'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(
    String(row.email),
    delta,
    delta >= 0 ? 'Management Credit Adjustment' : 'Balance Adjustment',
    'adjustment',
    new Date().toISOString()
  );
  checkAndUnlockEliteTier(String(row.email));
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
  res.json({ user: mapUserRow(updated) });
});

app.delete('/api/admin/users/:id', requireAdmin, (req, res) => {
  const userId = Number(req.params.id);
  const existing = db.prepare('SELECT email FROM users WHERE id = ?').get(userId) as { email?: string } | undefined;
  if (existing?.email) {
    const email = String(existing.email).toLowerCase();
    db.prepare('DELETE FROM clicker_state WHERE LOWER(user_email) = ?').run(email);
    db.prepare('DELETE FROM ledger_entries WHERE LOWER(user_email) = ?').run(email);
    db.prepare('DELETE FROM bookings WHERE LOWER(client_email) = ?').run(email);
    db.prepare('DELETE FROM withdrawals WHERE LOWER(user_email) = ?').run(email);
    db.prepare('DELETE FROM payout_methods WHERE LOWER(user_email) = ?').run(email);
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  res.json({ ok: true });
});

app.patch('/api/admin/bookings/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  const nextStatus =
    req.body?.status === 'confirmed' || req.body?.status === 'cancelled' || req.body?.status === 'pending'
      ? req.body.status
      : String(existing.status || 'pending');
  const nextPaymentStatus =
    req.body?.paymentStatus === 'unpaid' ||
    req.body?.paymentStatus === 'submitted' ||
    req.body?.paymentStatus === 'confirmed' ||
    req.body?.paymentStatus === 'refunded'
      ? req.body.paymentStatus
      : String(existing.payment_status || 'unpaid');
  const adminNote =
    typeof req.body?.adminNote === 'string'
      ? req.body.adminNote.trim().slice(0, 300)
      : String(existing.admin_note || '');

  const shouldIssue = nextStatus === 'confirmed' || nextPaymentStatus === 'confirmed';
  const ticketCode =
    String(existing.ticket_code || '') ||
    (shouldIssue ? generateTicketCode(id, String(existing.venue || 'Concert')) : '');
  const receiptNumber =
    String(existing.receipt_number || '') ||
    (shouldIssue ? generateReceiptNumber(id) : '');
  const issuedAt =
    String(existing.issued_at || '') ||
    (shouldIssue ? new Date().toISOString() : '');
  const seatSection =
    String(existing.seat_section || '') ||
    (shouldIssue ? deriveSeatSection(String(existing.tier || 'General'), id) : '');

  db.prepare(
    'UPDATE bookings SET status = ?, payment_status = ?, admin_note = ?, ticket_code = ?, receipt_number = ?, issued_at = ?, seat_section = ? WHERE id = ?'
  ).run(
    nextStatus,
    nextPaymentStatus,
    adminNote,
    ticketCode,
    receiptNumber,
    issuedAt,
    seatSection,
    id
  );

  const messageText = shouldIssue
    ? `[Ticket & Receipt Issued · ${ticketCode}] Your booking for ${String(existing.venue)} (${String(existing.date)}) is ${nextStatus.toUpperCase()} · Payment: ${nextPaymentStatus.toUpperCase()} · Receipt: ${receiptNumber}${adminNote ? ` — ${adminNote}` : ''}`
    : `[Booking ${nextStatus.toUpperCase()} · Payment: ${nextPaymentStatus.toUpperCase()}] ${String(existing.venue)} (${String(existing.date)})${adminNote ? ` — ${adminNote}` : ''}`;

  db.prepare(
    'INSERT INTO support_messages (sender_email, sender_name, sender_role, message, created_at, read_by_user, read_by_admin) VALUES (?, ?, ?, ?, ?, 0, 1)'
  ).run(
    String(existing.client_email),
    String(existing.client_name),
    'admin',
    messageText,
    new Date().toISOString()
  );

  const row = db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  const mapped = row ? mapBookingRow(row) : null;
  if (mapped && shouldIssue && !String(existing.ticket_code || '')) {
    void dispatchAdminNotification({
      kind: 'booking',
      title: `Ticket Issued — ${mapped.ticketCode} (${mapped.venue})`,
      body: `${mapped.clientName} booking confirmed · Receipt ${mapped.receiptNumber} · €${mapped.priceEur || 0} (${mapped.quantity || 1} ticket(s)).`,
      senderEmail: mapped.clientEmail,
      senderName: mapped.clientName,
      extra: {
        ticketCode: mapped.ticketCode,
        receiptNumber: mapped.receiptNumber,
        venue: mapped.venue,
        date: mapped.date,
      },
    });
  }
  void sendPushToTargets({
    subjectEmail: String(existing.client_email),
    title: shouldIssue
      ? `Ticket Ready · ${mapped?.venue || String(existing.venue || 'Concert')}`
      : 'Booking Status Updated',
    body: shouldIssue
      ? `Your ticket (${ticketCode}) and receipt are ready in your Circle Passes.`
      : `Your reservation for ${String(existing.venue)} is now ${nextStatus}.`,
    url: '/',
    tag: `booking-${id}`,
  });
  res.json({ booking: mapped });
});

app.delete('/api/admin/bookings/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM bookings WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

app.post('/api/admin/gallery', requireAdmin, (req, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const subtitle = typeof req.body?.subtitle === 'string' ? req.body.subtitle.trim() : '';
  const year = typeof req.body?.year === 'string' ? req.body.year.trim() : '2026';
  const category = typeof req.body?.category === 'string' ? req.body.category.trim() : 'Scène';
  const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : 'concertHero';
  if (!title) {
    res.status(400).json({ error: 'Title is required.' });
    return;
  }
  const id = `gal_${Date.now()}`;
  db.prepare('INSERT INTO gallery (id, title, subtitle, year, image_url, category) VALUES (?, ?, ?, ?, ?, ?)').run(
    id,
    title,
    subtitle,
    year,
    imageUrl,
    category
  );
  const row = db.prepare('SELECT * FROM gallery WHERE id = ?').get(id) as Record<string, unknown>;
  res.json({ item: mapGalleryRow(row) });
});

app.put('/api/admin/gallery/:id', requireAdmin, (req, res) => {
  const id = String(req.params.id);
  const existing = db.prepare('SELECT * FROM gallery WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Gallery item not found.' });
    return;
  }
  const title = typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim() : String(existing.title);
  const subtitle = typeof req.body?.subtitle === 'string' ? req.body.subtitle.trim() : String(existing.subtitle);
  const year = typeof req.body?.year === 'string' && req.body.year.trim() ? req.body.year.trim() : String(existing.year);
  const category = typeof req.body?.category === 'string' && req.body.category.trim() ? req.body.category.trim() : String(existing.category);
  const imageUrl = typeof req.body?.imageUrl === 'string' && req.body.imageUrl.trim() ? req.body.imageUrl.trim() : String(existing.image_url);
  db.prepare('UPDATE gallery SET title = ?, subtitle = ?, year = ?, category = ?, image_url = ? WHERE id = ?').run(
    title,
    subtitle,
    year,
    category,
    imageUrl,
    id
  );
  const row = db.prepare('SELECT * FROM gallery WHERE id = ?').get(id) as Record<string, unknown>;
  res.json({ item: mapGalleryRow(row) });
});

app.delete('/api/admin/gallery/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM gallery WHERE id = ?').run(String(req.params.id));
  res.json({ ok: true });
});

app.post('/api/admin/gallery/bulk-delete', requireAdmin, (req, res) => {
  const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.filter((x: unknown): x is string => typeof x === 'string') : [];
  if (ids.length === 0) {
    res.status(400).json({ error: 'No gallery items selected.' });
    return;
  }
  const stmt = db.prepare('DELETE FROM gallery WHERE id = ?');
  let deleted = 0;
  for (const id of ids) {
    const info = stmt.run(id);
    if (info.changes > 0) deleted += 1;
  }
  res.json({ deleted });
});

// Single & batch image uploads stored safely in .data/uploads/
app.post('/api/admin/media/upload', requireAdmin, (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (items.length === 0 || items.length > 20) {
    res.status(400).json({ error: 'Upload between 1 and 20 images per batch.' });
    return;
  }
  const uploaded: { filename: string; url: string; sizeBytes: number; uploadedAt: string }[] = [];
  const addedGalleryItems: ReturnType<typeof mapGalleryRow>[] = [];
  const allowedSlots = new Set(['heroBanner', 'heroPortrait', 'volunteerBanner', 'charitySpotlight']);

  try {
    for (const item of items) {
      const dataUrl = typeof item?.dataUrl === 'string' ? item.dataUrl : '';
      const originalName = typeof item?.filename === 'string' ? item.filename : 'image.png';
      const saved = saveDataUrlToUploads(dataUrl, originalName);
      uploaded.push({ ...saved, uploadedAt: new Date().toISOString() });

      if (item?.addToGallery) {
        const cleanTitle =
          typeof item?.title === 'string' && item.title.trim()
            ? item.title.trim()
            : path.basename(originalName, path.extname(originalName)).replace(/[-_]+/g, ' ');
        const subtitle = typeof item?.subtitle === 'string' ? item.subtitle.trim() : 'Uploaded via Management Media Library';
        const category = typeof item?.category === 'string' && item.category.trim() ? item.category.trim() : 'Scène';
        const year = typeof item?.year === 'string' && item.year.trim() ? item.year.trim() : String(new Date().getFullYear());
        const galId = `gal_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
        db.prepare('INSERT INTO gallery (id, title, subtitle, year, image_url, category) VALUES (?, ?, ?, ?, ?, ?)').run(
          galId,
          cleanTitle,
          subtitle,
          year,
          saved.url,
          category
        );
        const row = db.prepare('SELECT * FROM gallery WHERE id = ?').get(galId) as Record<string, unknown>;
        addedGalleryItems.push(mapGalleryRow(row));
      }

      if (typeof item?.assignSlot === 'string' && allowedSlots.has(item.assignSlot)) {
        db.prepare(
          'INSERT INTO site_media (slot, image_url) VALUES (?, ?) ON CONFLICT(slot) DO UPDATE SET image_url = excluded.image_url'
        ).run(item.assignSlot, saved.url);
      }
    }
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Upload failed.' });
    return;
  }

  res.json({
    uploaded,
    addedGalleryItems,
    siteMedia: getSiteMediaSlots(),
    uploadedMedia: listUploadedMedia(),
  });
});

app.delete('/api/admin/media/:filename', requireAdmin, (req, res) => {
  const ok = safeDeleteUploadedFile(String(req.params.filename || ''));
  if (!ok) {
    res.status(404).json({ error: 'Media asset not found.' });
    return;
  }
  res.json({ ok: true, siteMedia: getSiteMediaSlots(), uploadedMedia: listUploadedMedia() });
});

app.post('/api/admin/media/bulk-delete', requireAdmin, (req, res) => {
  const filenames: string[] = Array.isArray(req.body?.filenames)
    ? req.body.filenames.filter((x: unknown): x is string => typeof x === 'string')
    : [];
  if (filenames.length === 0) {
    res.status(400).json({ error: 'No media files selected.' });
    return;
  }
  let deleted = 0;
  for (const name of filenames) {
    if (safeDeleteUploadedFile(name)) deleted += 1;
  }
  res.json({ deleted, siteMedia: getSiteMediaSlots(), uploadedMedia: listUploadedMedia() });
});

app.post('/api/admin/media/replace', requireAdmin, (req, res) => {
  const oldFilename = path.basename(typeof req.body?.oldFilename === 'string' ? req.body.oldFilename.trim() : '');
  const newOriginalName = typeof req.body?.filename === 'string' ? req.body.filename : 'replacement.png';
  const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
  if (!oldFilename || !dataUrl) {
    res.status(400).json({ error: 'oldFilename and dataUrl are required.' });
    return;
  }
  try {
    const saved = saveDataUrlToUploads(dataUrl, newOriginalName);
    const oldUrl = `/api/media/${oldFilename}`;
    db.prepare('UPDATE gallery SET image_url = ? WHERE image_url = ?').run(saved.url, oldUrl);
    db.prepare('UPDATE site_media SET image_url = ? WHERE image_url = ?').run(saved.url, oldUrl);
    db.prepare('UPDATE charities SET image_url = ? WHERE image_url = ?').run(saved.url, oldUrl);
    const oldTarget = path.resolve(UPLOAD_DIR, oldFilename);
    if (oldFilename !== saved.filename && oldTarget.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(oldTarget)) {
      fs.unlinkSync(oldTarget);
    }
    if (oldFilename !== saved.filename) {
      db.prepare('DELETE FROM uploaded_media WHERE filename = ?').run(oldFilename);
    }
    const gallery = (db.prepare('SELECT * FROM gallery ORDER BY rowid DESC').all() as Record<string, unknown>[]).map(mapGalleryRow);
    const charities = (db.prepare('SELECT * FROM charities ORDER BY rowid ASC').all() as Record<string, unknown>[]).map(mapCharityRow);
    res.json({
      replaced: true,
      asset: { ...saved, uploadedAt: new Date().toISOString() },
      siteMedia: getSiteMediaSlots(),
      gallery,
      charities,
      uploadedMedia: listUploadedMedia(),
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Image replacement failed.' });
  }
});

app.put('/api/admin/site-media', requireAdmin, (req, res) => {
  const allowedSlots = ['heroBanner', 'heroPortrait', 'volunteerBanner', 'charitySpotlight'];
  const stmt = db.prepare(
    'INSERT INTO site_media (slot, image_url) VALUES (?, ?) ON CONFLICT(slot) DO UPDATE SET image_url = excluded.image_url'
  );
  for (const slot of allowedSlots) {
    const val = req.body?.[slot];
    if (typeof val === 'string' && val.trim()) {
      stmt.run(slot, val.trim().slice(0, 300));
    }
  }
  res.json({ siteMedia: getSiteMediaSlots() });
});

app.patch('/api/admin/withdrawals/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM withdrawals WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Withdrawal request not found.' });
    return;
  }
  const prevStatus = String(row.status);
  const nextStatus =
    req.body?.status === 'approved' || req.body?.status === 'rejected' || req.body?.status === 'pending'
      ? req.body.status
      : prevStatus;
  const adminNote = typeof req.body?.adminNote === 'string' ? req.body.adminNote.trim().slice(0, 300) : String(row.admin_note || '');

  db.prepare('UPDATE withdrawals SET status = ?, admin_note = ? WHERE id = ?').run(nextStatus, adminNote, id);

  // Automatically refund EUR balance if a pending/approved request is rejected
  if (prevStatus !== 'rejected' && nextStatus === 'rejected') {
    const amt = Number(row.amount_eur);
    const email = String(row.user_email).toLowerCase();
    db.prepare('UPDATE users SET balance = balance + ? WHERE LOWER(email) = ?').run(amt, email);
    db.prepare(
      'INSERT INTO ledger_entries (user_email, amount, label, kind, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(email, amt, `Withdrawal Refunded (€${amt.toLocaleString('en-IE')})`, 'adjustment', new Date().toISOString());
  }

  db.prepare(
    'INSERT INTO support_messages (sender_email, sender_name, sender_role, message, created_at, read_by_user, read_by_admin) VALUES (?, ?, ?, ?, ?, 0, 1)'
  ).run(
    String(row.user_email),
    String(row.user_name),
    'admin',
    `[Withdrawal ${nextStatus.toUpperCase()} · €${Number(row.amount_eur).toLocaleString('en-IE')}] ${adminNote || 'Updated by Management.'}`,
    new Date().toISOString()
  );

  const updated = db.prepare('SELECT * FROM withdrawals WHERE id = ?').get(id) as Record<string, unknown>;
  void sendPushToTargets({
    subjectEmail: String(row.user_email),
    title: nextStatus === 'approved' ? 'Wallet Withdrawal Approved' : nextStatus === 'rejected' ? 'Wallet Withdrawal Returned' : 'Wallet Withdrawal Updated',
    body: `Your withdrawal request of €${Number(row.amount_eur).toLocaleString('en-IE')} is now ${nextStatus}.`,
    url: '/',
    tag: `withdrawal-${id}`,
  });
  res.json({ withdrawal: mapWithdrawalRow(updated) });
});

app.post('/api/admin/volunteer-plans', requireAdmin, (req, res) => {
  const id = typeof req.body?.id === 'string' && req.body.id.trim() ? req.body.id.trim() : `plan_${Date.now()}`;
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const badge = typeof req.body?.badge === 'string' ? req.body.badge.trim() : 'Community Shift';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  const charityName = typeof req.body?.charityName === 'string' ? req.body.charityName.trim() : 'Fondation Enfance & Musique Bern';
  const rewardEur = Math.max(0, Number(req.body?.rewardEur || 50));
  const rewardPoints = Math.max(0, Math.round(Number(req.body?.rewardPoints || 150)));
  const merchReward = typeof req.body?.merchReward === 'string' ? req.body.merchReward.trim() : 'Official Tour Pin & Linen Tote';
  const accessReward = typeof req.body?.accessReward === 'string' ? req.body.accessReward.trim() : 'Soundcheck Lounge Invite';
  const passReward = typeof req.body?.passReward === 'string' ? req.body.passReward.trim() : 'Volunteer Supporter Event Pass';
  const hoursLabel = typeof req.body?.hoursLabel === 'string' ? req.body.hoursLabel.trim() : '4 Hours';
  const spotsLabel = typeof req.body?.spotsLabel === 'string' ? req.body.spotsLabel.trim() : 'Open All Cities';

  if (!title) {
    res.status(400).json({ error: 'Plan title is required.' });
    return;
  }

  db.prepare(
    `INSERT INTO volunteer_plans (id, title, badge, description, charity_name, reward_eur, reward_points, merch_reward, access_reward, pass_reward, hours_label, spots_label)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title, badge = excluded.badge, description = excluded.description, charity_name = excluded.charity_name,
       reward_eur = excluded.reward_eur, reward_points = excluded.reward_points, merch_reward = excluded.merch_reward,
       access_reward = excluded.access_reward, pass_reward = excluded.pass_reward, hours_label = excluded.hours_label, spots_label = excluded.spots_label`
  ).run(id, title, badge, description, charityName, rewardEur, rewardPoints, merchReward, accessReward, passReward, hoursLabel, spotsLabel);

  const row = db.prepare('SELECT * FROM volunteer_plans WHERE id = ?').get(id) as Record<string, unknown>;
  res.json({ plan: mapPlanRow(row) });
});

app.delete('/api/admin/volunteer-plans/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM volunteer_plans WHERE id = ?').run(String(req.params.id));
  res.json({ ok: true });
});

app.post('/api/admin/charities', requireAdmin, (req, res) => {
  const id = typeof req.body?.id === 'string' && req.body.id.trim() ? req.body.id.trim() : `charity_${Date.now()}`;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const city = typeof req.body?.city === 'string' ? req.body.city.trim() : 'Bern, Suisse';
  const cause = typeof req.body?.cause === 'string' ? req.body.cause.trim() : 'Community Impact';
  const impactStat = typeof req.body?.impactStat === 'string' ? req.body.impactStat.trim() : '100+ patrons helped';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  const imageUrl = typeof req.body?.imageUrl === 'string' ? req.body.imageUrl.trim() : 'volunteerGala';
  if (!name) {
    res.status(400).json({ error: 'Charity name is required.' });
    return;
  }
  db.prepare(
    `INSERT INTO charities (id, name, city, cause, impact_stat, description, image_url)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, city = excluded.city, cause = excluded.cause, impact_stat = excluded.impact_stat, description = excluded.description, image_url = excluded.image_url`
  ).run(id, name, city, cause, impactStat, description, imageUrl);
  const row = db.prepare('SELECT * FROM charities WHERE id = ?').get(id) as Record<string, unknown>;
  res.json({ charity: mapCharityRow(row) });
});

app.delete('/api/admin/charities/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM charities WHERE id = ?').run(String(req.params.id));
  res.json({ ok: true });
});

app.patch('/api/admin/volunteers/:id', requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT * FROM volunteer_applications WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Application not found.' });
    return;
  }
  const status =
    req.body?.status === 'completed' || req.body?.status === 'approved' || req.body?.status === 'pending'
      ? req.body.status
      : String(row.status);
  const adminReply = typeof req.body?.adminReply === 'string' ? req.body.adminReply.trim() : String(row.admin_reply || '');

  const isApprovedOrDone = status === 'approved' || status === 'completed';
  const accessPassCode =
    String(row.access_pass_code || '') ||
    (isApprovedOrDone ? generateVolunteerPassCode(id, String(row.member_email)) : '');
  const approvedAt =
    String(row.approved_at || '') ||
    (isApprovedOrDone ? new Date().toISOString() : '');

  db.prepare(
    'UPDATE volunteer_applications SET status = ?, admin_reply = ?, access_pass_code = ?, approved_at = ?, read_by_admin = 1, read_by_user = 0 WHERE id = ?'
  ).run(status, adminReply, accessPassCode, approvedAt, id);

  if (adminReply || (isApprovedOrDone && !String(row.access_pass_code || ''))) {
    const passMsg =
      isApprovedOrDone && accessPassCode
        ? `[3D Volunteer Pass Issued · ${accessPassCode}] ${String(row.plan_title)} (${String(row.charity_name)}) is ${status.toUpperCase()}.${adminReply ? ` ${adminReply}` : ' View and download your animated 3D Volunteer Access Card in your dashboard.'}`
        : `[Volunteer Update · ${String(row.plan_title)}] ${adminReply}`;
    db.prepare(
      'INSERT INTO support_messages (sender_email, sender_name, sender_role, message, created_at, read_by_user, read_by_admin) VALUES (?, ?, ?, ?, ?, 0, 1)'
    ).run(
      String(row.member_email),
      String(row.member_name),
      'admin',
      passMsg,
      new Date().toISOString()
    );
  }

  const updated = db.prepare('SELECT * FROM volunteer_applications WHERE id = ?').get(id) as Record<string, unknown>;
  const mapped = mapVolunteerAppRow(updated);
  if (isApprovedOrDone && !String(row.access_pass_code || '')) {
    void dispatchAdminNotification({
      kind: 'volunteer',
      title: `3D Volunteer Pass Issued — ${mapped.accessPassCode}`,
      body: `${mapped.memberName} approved for ${mapped.planTitle} (${mapped.charityName}).`,
      senderEmail: mapped.memberEmail,
      senderName: mapped.memberName,
      extra: {
        accessPassCode: mapped.accessPassCode,
        planTitle: mapped.planTitle,
        status: mapped.status,
      },
    });
  }
  void sendPushToTargets({
    subjectEmail: String(row.member_email),
    title: isApprovedOrDone ? 'Volunteer Access Card Ready' : 'Volunteer Application Update',
    body: isApprovedOrDone
      ? `Your 3D Volunteer Access Card (${accessPassCode}) is unlocked in your Circle Wallet & Passes.`
      : `Your application for ${String(row.plan_title)} was updated.`,
    url: '/',
    tag: `volunteer-${id}`,
  });
  res.json({ application: mapped });
});

app.post('/api/admin/messages/mark-read', requireAdmin, (_req, res) => {
  db.prepare('UPDATE support_messages SET read_by_admin = 1').run();
  db.prepare('UPDATE volunteer_applications SET read_by_admin = 1').run();
  res.json({ ok: true });
});

app.post('/api/admin/messages/reply', requireAdmin, (req, res) => {
  const targetEmail = typeof req.body?.targetEmail === 'string' ? req.body.targetEmail.trim().toLowerCase() : '';
  const targetName = typeof req.body?.targetName === 'string' ? req.body.targetName.trim() : 'Member';
  const replyText = typeof req.body?.replyText === 'string' ? req.body.replyText.trim() : '';
  if (!targetEmail || !replyText) {
    res.status(400).json({ error: 'Target email and reply text are required.' });
    return;
  }
  const now = new Date().toISOString();
  const info = db
    .prepare(
      'INSERT INTO support_messages (sender_email, sender_name, sender_role, message, created_at, read_by_user, read_by_admin) VALUES (?, ?, ?, ?, ?, 0, 1)'
    )
    .run(targetEmail, targetName, 'admin', replyText, now);
  const row = db.prepare('SELECT * FROM support_messages WHERE id = ?').get(info.lastInsertRowid) as Record<string, unknown>;
  void sendPushToTargets({
    subjectEmail: targetEmail,
    title: 'New Reply from Tour Support',
    body: replyText.slice(0, 140),
    url: '/',
    tag: `reply-${info.lastInsertRowid}`,
  });
  res.json({ message: mapMessageRow(row) });
});

app.put('/api/admin/config', requireAdmin, (req, res) => {
  const dailyClickerMax = Math.max(100, Number(req.body?.dailyClickerMax || 2000));
  const baseTapAmount = Math.max(5, Number(req.body?.baseTapAmount || 25));
  const welcomeBonusAmount = Math.max(0, Number(req.body?.welcomeBonusAmount || 200));
  const requireAdminApproval = req.body?.requireAdminApproval === false ? 0 : 1;
  const tourUpdateNotice = typeof req.body?.tourUpdateNotice === 'string' ? req.body.tourUpdateNotice.trim() : '';
  const minWithdrawalEur = Math.max(100, Number(req.body?.minWithdrawalEur || 10000));
  const pointsPerEuroRate = Math.max(1, Math.round(Number(req.body?.pointsPerEuroRate || 4)));
  const dailyCheckInEur = Math.max(1, Number(req.body?.dailyCheckInEur || 20));
  const streak7BonusEur = Math.max(0, Number(req.body?.streak7BonusEur || 50));
  const streak7BonusPoints = Math.max(0, Math.round(Number(req.body?.streak7BonusPoints || 150)));
  const currentCfg = mapConfigRow();
  const publicSupportEmail =
    typeof req.body?.publicSupportEmail === 'string' && req.body.publicSupportEmail.includes('@')
      ? req.body.publicSupportEmail.trim().slice(0, 160)
      : currentCfg.publicSupportEmail;
  const publicSupportPhone =
    typeof req.body?.publicSupportPhone === 'string' && req.body.publicSupportPhone.trim().length > 0
      ? req.body.publicSupportPhone.trim().slice(0, 48)
      : currentCfg.publicSupportPhone;
  const adminNotificationEmail =
    typeof req.body?.adminNotificationEmail === 'string' && req.body.adminNotificationEmail.includes('@')
      ? req.body.adminNotificationEmail.trim().slice(0, 160)
      : currentCfg.adminNotificationEmail;
  const adminWhatsappPhone =
    typeof req.body?.adminWhatsappPhone === 'string' && req.body.adminWhatsappPhone.trim().length > 0
      ? req.body.adminWhatsappPhone.trim().slice(0, 48)
      : currentCfg.adminWhatsappPhone;
  const rawWebhook = typeof req.body?.webhookUrl === 'string' ? req.body.webhookUrl.trim() : '';
  if (rawWebhook !== '' && !isSafeWebhookUrl(rawWebhook)) {
    res.status(400).json({
      error: 'Webhook URL must be a valid public HTTPS endpoint (for example, Slack, Discord, Zapier, or Make).',
    });
    return;
  }
  const webhookUrl = rawWebhook.slice(0, 300);
  const webhookEnabled = req.body?.webhookEnabled === false ? 0 : 1;
  const allowedKinds = new Set(['booking', 'volunteer', 'withdrawal', 'member', 'message']);
  const rawEvents = Array.isArray(req.body?.webhookEvents)
    ? req.body.webhookEvents.filter((x: unknown): x is string => typeof x === 'string' && allowedKinds.has(x))
    : currentCfg.webhookEvents || ['booking', 'volunteer', 'withdrawal', 'member', 'message'];
  const webhookEventsJson = JSON.stringify(rawEvents);
  const webhookSecret =
    typeof req.body?.webhookSecret === 'string'
      ? req.body.webhookSecret.trim().slice(0, 128)
      : currentCfg.webhookSecret || '';

  db.prepare(
    `UPDATE platform_config SET
       daily_clicker_max = ?, base_tap_amount = ?, welcome_bonus_amount = ?, require_admin_approval = ?,
       tour_update_notice = ?, min_withdrawal_eur = ?, points_per_euro_rate = ?,
       daily_checkin_eur = ?, streak7_bonus_eur = ?, streak7_bonus_points = ?,
       public_support_email = ?, public_support_phone = ?,
       admin_notification_email = ?, admin_whatsapp_phone = ?, webhook_url = ?,
       webhook_enabled = ?, webhook_events = ?, webhook_secret = ?
     WHERE id = 1`
  ).run(
    dailyClickerMax,
    baseTapAmount,
    welcomeBonusAmount,
    requireAdminApproval,
    tourUpdateNotice,
    minWithdrawalEur,
    pointsPerEuroRate,
    dailyCheckInEur,
    streak7BonusEur,
    streak7BonusPoints,
    publicSupportEmail,
    publicSupportPhone,
    adminNotificationEmail,
    adminWhatsappPhone,
    webhookUrl,
    webhookEnabled,
    webhookEventsJson,
    webhookSecret
  );

  res.json({ config: mapConfigRow() });
});

// ==================== CMS CONTENT, TOUR DATES & DATABASE MANAGEMENT ====================
app.put('/api/admin/cms', requireAdmin, (req, res) => {
  const allowed = new Set<string>(ALLOWED_CMS_KEYS);
  const now = new Date().toISOString();
  const upsert = db.prepare(
    `INSERT INTO cms_content (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  );
  const del = db.prepare('DELETE FROM cms_content WHERE key = ?');
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  for (const [k, rawVal] of Object.entries(body)) {
    if (!allowed.has(k)) continue;
    const val = typeof rawVal === 'string' ? rawVal.trim().slice(0, 2000) : '';
    if (val) {
      upsert.run(k, val, now);
    } else {
      del.run(k);
    }
  }
  res.json({ cmsContent: getCmsContent() });
});

app.post('/api/admin/cms/reset', requireAdmin, (_req, res) => {
  db.prepare('DELETE FROM cms_content').run();
  res.json({ cmsContent: getCmsContent() });
});

app.post('/api/admin/tour-dates', requireAdmin, (req, res) => {
  const rawId = typeof req.body?.id === 'string' && req.body.id.trim()
    ? req.body.id.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 60)
    : `tour-${Date.now()}`;
  const date = typeof req.body?.date === 'string' ? req.body.date.trim().slice(0, 32) : '';
  const venue = typeof req.body?.venue === 'string' ? req.body.venue.trim().slice(0, 140) : '';
  const city = typeof req.body?.city === 'string' ? req.body.city.trim().slice(0, 80) : '';
  const country = typeof req.body?.country === 'string' && req.body.country.trim() ? req.body.country.trim().slice(0, 60) : 'France';
  const tier = typeof req.body?.tier === 'string' && req.body.tier.trim() ? req.body.tier.trim().slice(0, 100) : 'Tournée Acoustique';
  const priceEur = Math.max(0, Math.round(Number(req.body?.priceEur ?? 115) * 100) / 100);
  const sortOrder = Math.max(0, Math.round(Number(req.body?.sortOrder ?? 99)));
  if (!date || !venue || !city) {
    res.status(400).json({ error: 'Date, venue, and city are required.' });
    return;
  }
  db.prepare(
    `INSERT INTO tour_dates (id, date, venue, city, country, tier, price_eur, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       date = excluded.date,
       venue = excluded.venue,
       city = excluded.city,
       country = excluded.country,
       tier = excluded.tier,
       price_eur = excluded.price_eur,
       sort_order = excluded.sort_order`
  ).run(rawId, date, venue, city, country, tier, priceEur, sortOrder);
  const savedRow = db.prepare('SELECT * FROM tour_dates WHERE id = ?').get(rawId) as Record<string, unknown>;
  res.json({ tourDate: mapTourDateRow(savedRow), tourDates: getTourDates() });
});

app.delete('/api/admin/tour-dates/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM tour_dates WHERE id = ?').run(String(req.params.id || ''));
  res.json({ tourDates: getTourDates() });
});

app.post('/api/admin/gallery/reset-defaults', requireAdmin, (_req, res) => {
  seedDefaultGalleryRows();
  const gallery = (db.prepare('SELECT * FROM gallery ORDER BY rowid DESC').all() as Record<string, unknown>[]).map(mapGalleryRow);
  res.json({ gallery });
});

app.get('/api/admin/database/stats', requireAdmin, (_req, res) => {
  const tableSpecs = [
    { table: 'users', label: 'Members' },
    { table: 'bookings', label: 'Concert Bookings' },
    { table: 'withdrawals', label: 'Withdrawals' },
    { table: 'volunteer_applications', label: 'Volunteer Apps' },
    { table: 'volunteer_plans', label: 'Volunteer Plans' },
    { table: 'charities', label: 'Charity Partners' },
    { table: 'gallery', label: '3D Gallery Items' },
    { table: 'site_media', label: 'Banner Slots' },
    { table: 'uploaded_media', label: 'Uploaded Media Library' },
    { table: 'cms_content', label: 'CMS Overrides' },
    { table: 'tour_dates', label: 'Tour Dates' },
    { table: 'payout_methods', label: 'Saved Payout Cards' },
    { table: 'support_messages', label: 'Messages' },
    { table: 'admin_notifications', label: 'Admin Alerts' },
    { table: 'webhook_logs', label: 'Webhook Deliveries' },
    { table: 'ledger_entries', label: 'Ledger Entries' },
  ];
  const tables = tableSpecs.map((spec) => {
    const row = db.prepare(`SELECT COUNT(*) as c FROM ${spec.table}`).get() as { c: number };
    return { ...spec, count: Number(row?.c || 0) };
  });
  let dbSizeBytes = 0;
  try {
    dbSizeBytes = fs.statSync(DB_PATH).size;
  } catch {
    dbSizeBytes = 0;
  }
  const mediaList = listUploadedMedia();
  const uploadsSizeBytes = mediaList.reduce((acc, m) => acc + m.sizeBytes, 0);
  const dbMediaAgg = db.prepare('SELECT COUNT(*) as c, COALESCE(SUM(size_bytes), 0) as totalBytes FROM uploaded_media').get() as {
    c: number;
    totalBytes: number;
  };
  const memUsage = process.memoryUsage();
  const journalRow = db.prepare('PRAGMA journal_mode').get() as { journal_mode?: string } | undefined;
  const recentLedger = (
    db.prepare('SELECT * FROM ledger_entries ORDER BY id DESC LIMIT 25').all() as Record<string, unknown>[]
  ).map((r) => ({
    id: Number(r.id),
    userEmail: String(r.user_email),
    amount: Number(r.amount),
    label: String(r.label),
    kind: String(r.kind),
    createdAt: String(r.created_at),
  }));

  res.json({
    dbSizeBytes,
    uploadsCount: mediaList.length,
    uploadsSizeBytes,
    dbMediaCount: Number(dbMediaAgg?.c || 0),
    dbMediaBytes: Number(dbMediaAgg?.totalBytes || 0),
    memoryRssBytes: memUsage.rss,
    memoryHeapUsedBytes: memUsage.heapUsed,
    journalMode: String(journalRow?.journal_mode || 'wal').toUpperCase(),
    checkedAt: new Date().toISOString(),
    tables,
    recentLedger,
  });
});

app.get('/api/admin/database/export', requireAdmin, (_req, res) => {
  const users = (db.prepare('SELECT * FROM users ORDER BY id ASC').all() as Record<string, unknown>[]).map(mapUserRow);
  const bookings = (db.prepare('SELECT * FROM bookings ORDER BY id ASC').all() as Record<string, unknown>[]).map(mapBookingRow);
  const withdrawals = (db.prepare('SELECT * FROM withdrawals ORDER BY id ASC').all() as Record<string, unknown>[]).map(mapWithdrawalRow);
  const volunteers = (
    db.prepare('SELECT * FROM volunteer_applications ORDER BY id ASC').all() as Record<string, unknown>[]
  ).map(mapVolunteerAppRow);
  const volunteerPlans = (db.prepare('SELECT * FROM volunteer_plans ORDER BY rowid ASC').all() as Record<string, unknown>[]).map(mapPlanRow);
  const charities = (db.prepare('SELECT * FROM charities ORDER BY rowid ASC').all() as Record<string, unknown>[]).map(mapCharityRow);
  const gallery = (db.prepare('SELECT * FROM gallery ORDER BY rowid DESC').all() as Record<string, unknown>[]).map(mapGalleryRow);
  const messages = (db.prepare('SELECT * FROM support_messages ORDER BY id ASC').all() as Record<string, unknown>[]).map(mapMessageRow);
  const cfgPrivate = mapConfigRow();
  const privateEmailLower = (cfgPrivate.adminNotificationEmail || '').trim().toLowerCase();
  const notifications = (
    db.prepare('SELECT * FROM admin_notifications ORDER BY id DESC').all() as Record<string, unknown>[]
  ).map((row) => {
    const mapped = mapNotificationRow(row);
    const emailLower = (mapped.senderEmail || '').toLowerCase();
    const isPrivate = Boolean(privateEmailLower && emailLower === privateEmailLower);
    return {
      ...mapped,
      senderEmail: isPrivate ? '[redacted-admin-inbox]' : mapped.senderEmail,
      channels: mapped.channels.map((ch) => ch.replace(/\s*\([^)]*@[^)]*\)/g, '')),
    };
  });
  const ledger = db.prepare('SELECT id, user_email, amount, label, kind, created_at FROM ledger_entries ORDER BY id DESC').all();

  res.json({
    exportedAt: new Date().toISOString(),
    config: mapPublicConfig(),
    siteMedia: getSiteMediaSlots(),
    cmsContent: getCmsContent(),
    tourDates: getTourDates(),
    users,
    bookings,
    withdrawals,
    volunteers,
    volunteerPlans,
    charities,
    gallery,
    messages,
    notifications,
    ledger,
  });
});

function buildConciergeReply(
  message: string,
  lang: string,
  publicCfg: ReturnType<typeof mapPublicConfig>,
  tours: { date: string; venue: string; city: string; priceEur: number }[]
): string {
  const q = message.toLowerCase();
  const fr = lang === 'fr';
  const de = lang === 'de';
  const tourLine = tours
    .slice(0, 4)
    .map((t) => `${t.date} · ${t.venue} (€${t.priceEur})`)
    .join(' | ');

  if (q.includes('paris') || q.includes('olympia') || q.includes('tour') || q.includes('date') || q.includes('concert') || q.includes('bern') || q.includes('montreux') || q.includes('lille') || q.includes('show') || q.includes('ticket')) {
    if (fr) {
      return `Les prochaines dates officielles 2026–2027 incluent ${tourLine}. Vous pouvez sélectionner n'importe quel concert dans la section Tournée pour envoyer votre demande de réservation et recevoir vos billets confirmés dans votre espace membre.`;
    }
    if (de) {
      return `Die offiziellen Tourdaten 2026–2027 umfassen ${tourLine}. Wählen Sie Ihr Wunschkonzert im Tour-Bereich, um direkt Ihre Reservierungsanfrage abzusenden.`;
    }
    return `Upcoming 2026–2027 tour dates include ${tourLine}. Select any show in the Tour Dates section to reserve seats and unlock verified concert tickets once confirmed.`;
  }

  if (q.includes('200') || q.includes('bonus') || q.includes('welcome') || q.includes('bienvenue') || q.includes('approv')) {
    if (fr) {
      return `À l'inscription, votre dépôt de bienvenue de €${publicCfg.welcomeBonusAmount} est crédité automatiquement dès la validation de votre compte par l'équipe. Vous pouvez suivre votre solde en direct depuis votre Tableau de Bord.`;
    }
    return `Once you register and your member account is approved, your €${publicCfg.welcomeBonusAmount} welcome deposit is automatically credited to your EUR balance and visible inside your Member Dashboard.`;
  }

  if (q.includes('2000') || q.includes('2,000') || q.includes('2 000') || q.includes('clic') || q.includes('tap') || q.includes('click') || q.includes('earn') || q.includes('gag') || q.includes('point') || q.includes('check') || q.includes('streak') || q.includes('withdraw') || q.includes('retrait') || q.includes('10000') || q.includes('10,000')) {
    if (fr) {
      return `Vous pouvez gagner jusqu'à €${publicCfg.dailyClickerMax}/jour dans le Stage Clicker, €${publicCfg.dailyCheckInEur}/jour via le Check-In quotidien (avec +€${publicCfg.streak7BonusEur} et ${publicCfg.streak7BonusPoints} PTS bonus tous les 7 jours consécutifs), et convertir vos points du Jeu Vinyle 2D en euros. Les demandes de retrait sont disponibles dès €${publicCfg.minWithdrawalEur.toLocaleString('en-US')}.`;
    }
    return `Approved members can earn up to €${publicCfg.dailyClickerMax}/day in the Stage Clicker, claim €${publicCfg.dailyCheckInEur}/day via Daily Check-In (+€${publicCfg.streak7BonusEur} & ${publicCfg.streak7BonusPoints} PTS on every 7-day streak), and earn convertible Stage Points anytime in the 2D Vinyl Arcade. Withdrawals open at €${publicCfg.minWithdrawalEur.toLocaleString('en-US')}.`;
  }

  if (q.includes('volunt') || q.includes('bénévol') || q.includes('benevol') || q.includes('backstage') || q.includes('pass') || q.includes('merch') || q.includes('charit')) {
    if (fr) {
      return `Vous pouvez participer plusieurs fois aux missions bénévoles solidaires (Acoustique, Vinyle Caritatif, Gala) et recevoir à chaque validation des primes en euros, des points, du merchandising officiel et votre carte d'accès bénévole 3D téléchargeable.`;
    }
    return `Members can volunteer multiple times across tour charity missions to accumulate EUR bonuses, Stage Points, signed merchandise, backstage access, and a downloadable 3D Volunteer Access Card upon approval.`;
  }

  if (fr) {
    return `Bienvenue dans le Cercle officiel Stephan Eicher. Je peux vous renseigner sur la tournée 2026–2027 (${tours[0]?.date || '15 déc. 2026'} à l'Olympia Paris), votre dépôt de bienvenue de €${publicCfg.welcomeBonusAmount}, les gains jusqu'à €${publicCfg.dailyClickerMax}/jour ou le programme Bénévoles. Contact direct : ${publicCfg.publicSupportEmail}.`;
  }
  return `Welcome to the official Stephan Eicher Circle. I can help you with 2026–2027 tour bookings (${tours[0]?.venue || 'Olympia, Paris'}), your €${publicCfg.welcomeBonusAmount} welcome bonus, daily €${publicCfg.dailyClickerMax} Stage Clicker & Check-In streaks, or charity volunteering. Direct support: ${publicCfg.publicSupportEmail}.`;
}

// ==================== LIVE CONCIERGE (SQLITE + OPTIONAL GEMINI SSE) ====================
app.post('/api/assistant/chat', async (req, res) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const lang = typeof req.body?.lang === 'string' ? req.body.lang.trim() : 'fr';
  const contextSummary =
    typeof req.body?.contextSummary === 'string' ? req.body.contextSummary.slice(0, 1200) : '';
  const history = Array.isArray(req.body?.history) ? req.body.history.slice(-6) : [];

  if (!message || message.length > 1500) {
    res.status(400).json({ error: 'Message must be between 1 and 1500 characters.' });
    return;
  }

  const publicCfg = mapPublicConfig();
  const tourRows = (
    db.prepare('SELECT date, venue, city, price_eur FROM tour_dates ORDER BY sort_order ASC, date ASC').all() as Record<
      string,
      unknown
    >[]
  ).map((r) => ({
    date: String(r.date),
    venue: String(r.venue),
    city: String(r.city),
    priceEur: Number(r.price_eur),
  }));

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');

  const streamFallback = async () => {
    const reply = buildConciergeReply(message, lang, publicCfg, tourRows);
    const words = reply.split(' ');
    for (let i = 0; i < words.length; i++) {
      const chunk = (i === 0 ? '' : ' ') + words[i];
      res.write(`data: ${JSON.stringify({ delta: chunk })}\n\n`);
    }
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  };

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.startsWith('AIzaSy_PLACEHOLDER')) {
    await streamFallback();
    return;
  }

  const systemInstruction = `You are the official multilingual Tour, Volunteer & Fan Community Concierge for the Stephan Eicher Circle.
Respond warmly, concisely (2-4 clear sentences max unless detailed dates are asked), and accurately in language code "${lang}".
Verified platform & artist facts:
- Stephan Eicher: Born 17 August 1960 in Münchenbuchsee near Bern, Switzerland, of Yenish and Alsatian heritage. Founded techno-punk band Grauzone ("Eisbär", 1981) with brother Martin before his solo debut Chansons Bleues (1983) and iconic collaborations with novelist Philippe Djian ("Déjeuner en paix", "Combien de temps", "Hemmige", and Ode 2022). 2021 Swiss Grand Prix Musik recipient.
- Upcoming Tour Dates: ${tourRows.map((t) => `${t.date} ${t.venue} (€${t.priceEur})`).join(', ')}.
- Welcome Deposit & Earnings: Get €${publicCfg.welcomeBonusAmount} welcome deposit when you join once approved. Approved members earn up to €${publicCfg.dailyClickerMax}/day on the Stage Clicker, €${publicCfg.dailyCheckInEur}/day via Daily Check-In (plus €${publicCfg.streak7BonusEur} & ${publicCfg.streak7BonusPoints} PTS + new badge every 7-day streak), Stage Points anytime in the 2D Rhythm Vinyl Arcade (convertible into EUR), and can request withdrawals starting at €${publicCfg.minWithdrawalEur}.
- Volunteer Program: Members can volunteer multiple times with custom contribution ranges (€25–€5,000+) across Acoustics, Charity Vinyl, and End-of-Year Gala tiers to earn EUR bonuses, Stage Points, signed merchandise, backstage access, event passes, and Meet & Greet access while climbing the Volunteer Leaderboard.
- Public Contact: ${publicCfg.publicSupportEmail} · ${publicCfg.publicSupportPhone}.
Live session context: ${contextSummary || 'Visitor browsing showcase.'}`;

  const conversationInput =
    history.length > 0
      ? history
          .map(
            (h: { role?: string; text?: string }) =>
              `${h.role === 'model' ? 'Concierge' : 'User'}: ${String(h.text || '').slice(0, 500)}`
          )
          .join('\n') + `\nUser: ${message}`
      : message;

  let wroteDelta = false;
  try {
    const aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 8000);
    try {
      const stream = await aiClient.interactions.create(
        {
          model: 'gemini-4-hydrogen',
          input: conversationInput,
          system_instruction: systemInstruction,
          generation_config: { thinking_level: 'low' },
          stream: true,
          store: false,
        },
        { signal: ac.signal }
      );

      for await (const event of stream) {
        const deltaText =
          event.event_type === 'step.delta' &&
          event.delta?.type === 'text' &&
          typeof event.delta.text === 'string'
            ? event.delta.text
            : '';
        if (deltaText) {
          wroteDelta = true;
          res.write(`data: ${JSON.stringify({ delta: deltaText })}\n\n`);
        }
      }
    } finally {
      clearTimeout(timer);
    }
    if (!wroteDelta) {
      await streamFallback();
      return;
    }
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch {
    if (!wroteDelta) {
      await streamFallback();
    } else {
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    }
  }
});

app.use('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const status =
    typeof err === 'object' && err !== null && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : 500;
  const message =
    err instanceof Error && err.message ? err.message : 'Unexpected server error.';
  if (!res.headersSent) {
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd && !IS_SERVERLESS) {
    const vitePkg = 'vite';
    const { createServer } = (await import(/* @vite-ignore */ vitePkg)) as typeof import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    // Vite 8 injects /@vite/client and invokes transport.connect() even when ws/hmr are false.
    // Neutralize only the WS connect call so CSS/style helpers stay intact with zero WS errors.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result) return next();
        const patched = result.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled in middleware mode */'
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;'
          )
          .replace(
            'else throw new SendBeforeConnectError("invoke was called before connect");',
            'else return;'
          );
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(patched);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

if (!IS_SERVERLESS) {
  void startServer();
}

export { app };
export default app;
