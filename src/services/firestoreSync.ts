import {
  User,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  FIREBASE_CONFIG,
  OperationType,
  auth,
  db,
  getSecondaryAuth,
  googleProvider,
  handleFirestoreError,
  isFirebaseAdminUser,
} from '../firebase';
import {
  AdminNotification,
  AdminUserDetails,
  BalanceLedgerEntry,
  BookingPaymentStatus,
  BookingStatus,
  CharityPartner,
  ClickerData,
  CmsContent,
  DailyCheckInStatus,
  DatabaseStats,
  DisplayCurrency,
  GalleryItem,
  Lang,
  PayoutMethodKind,
  PlatformConfig,
  SavedPayoutMethod,
  SiteBooking,
  SiteMediaSlots,
  SiteUser,
  SupportChatMessage,
  TourDateItem,
  VolunteerApplication,
  VolunteerPlan,
  VolunteerStatus,
  WithdrawalRequest,
  WithdrawalStatus,
} from '../types';
import { DEFAULT_CONFIG, DEFAULT_SITE_MEDIA } from './refData';

// ─── Numeric ID mapping cache so existing UI numeric IDs stay stable ───────
const uidByNumericId = new Map<number, string>();
const emailByNumericId = new Map<number, string>();
const docIdByNumericId = new Map<string, string>();

// Prevent onAuthStateChanged from racing with explicit email registration
let registrationInFlightFlag = false;
let activeRegistrationUid: string | null = null;
export function isRegistrationInFlight(uid: string | undefined): boolean {
  return registrationInFlightFlag || Boolean(uid && activeRegistrationUid === uid);
}

// Deduplicate concurrent profile initialization per UID (e.g. Google popup + onAuthStateChanged)
const ensureProfileInFlight = new Map<string, Promise<SiteUser>>();

function generateNumericId(): number {
  return Date.now() + Math.floor(Math.random() * 999);
}

function generateMemberCode(name: string, numericId: number): string {
  const prefix = (name || 'SE')
    .replace(/[^a-zA-Z]/g, '')
    .slice(0, 3)
    .toUpperCase()
    .padEnd(2, 'X');
  return `SE-${prefix}-${String(numericId).slice(-5)}`;
}

function sanitizeId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 96);
  return cleaned || `${fallbackPrefix}-${Date.now()}`;
}

function clampString(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

export function isClientOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isOfflineError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('client is offline') ||
    msg.includes('the client is offline') ||
    msg.includes('network-request-failed') ||
    msg.includes('unavailable')
  );
}

async function wrapFs<T>(
  operationType: OperationType,
  path: string,
  fn: () => Promise<T>
): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    handleFirestoreError(err, operationType, path);
  }
}

/**
 * Runs a Firestore write without hanging when offline (persistentLocalCache
 * queues it in IndexedDB for automatic replay once reconnected), while still
 * awaiting server verification when online so permission/validation errors surface.
 */
async function commitWrite(
  operationType: OperationType,
  path: string,
  fn: () => Promise<void>
): Promise<void> {
  const promise = fn();
  if (isClientOffline()) {
    void promise.catch((err) => {
      console.warn('Queued offline Firestore write issue:', path, err);
    });
    return;
  }
  try {
    await promise;
  } catch (err) {
    if (isOfflineError(err)) {
      console.warn('Firestore write queued while offline:', path);
      return;
    }
    handleFirestoreError(err, operationType, path);
  }
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object' && !(value instanceof Timestamp)) {
    const ctor = (value as object).constructor;
    if (ctor && ctor !== Object) {
      return value;
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function isPermissionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return msg.toLowerCase().includes('permission');
}

const ALLOWED_USER_PROFILE_KEYS = new Set([
  'uid', 'numericId', 'name', 'email', 'city', 'preferredLang', 'preferredCurrency',
  'approved', 'bonusCredited', 'balance', 'points', 'merchandise', 'exclusiveAccess',
  'eventPasses', 'badges', 'volunteerCount', 'volunteerTotalEur', 'checkInStreak',
  'lastCheckInDate', 'totalCheckIns', 'xp', 'level', 'memberCode', 'eliteUnlocked',
  'eliteTier', 'earningMultiplier', 'personalDailyCap', 'createdAt', 'updatedAt',
]);

function coerceTimestamp(val: unknown): Timestamp | null {
  if (val instanceof Timestamp) return val;
  if (typeof val === 'string' && val.trim()) {
    const ms = Date.parse(val);
    if (Number.isFinite(ms)) return Timestamp.fromMillis(ms);
  }
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    const secs = Number((val as { seconds?: unknown }).seconds);
    if (Number.isFinite(secs) && secs >= 0) {
      return Timestamp.fromMillis(Math.round(secs * 1000));
    }
  }
  return null;
}

function normalizeUserPatchForUpdate(cur: Record<string, unknown>, expectedUid?: string): Record<string, unknown> {
  const validLangs: Lang[] = ['fr', 'en', 'de', 'it', 'es', 'pt'];
  const validCur: DisplayCurrency[] = ['EUR', 'CHF', 'USD', 'GBP'];
  const patch: Record<string, unknown> = {};

  for (const key of Object.keys(cur)) {
    if (!ALLOWED_USER_PROFILE_KEYS.has(key)) {
      patch[key] = deleteField();
    }
  }

  if (expectedUid && cur.uid !== expectedUid) {
    patch.uid = expectedUid;
  }
  if (typeof cur.numericId !== 'number' || !Number.isFinite(cur.numericId) || cur.numericId < 1) {
    patch.numericId = generateNumericId();
  }
  if (!(cur.createdAt instanceof Timestamp)) {
    patch.createdAt = coerceTimestamp(cur.createdAt) || serverTimestamp();
  }

  const rawName = typeof cur.name === 'string' ? cur.name.trim() : '';
  if (!rawName || cur.name !== rawName.slice(0, 120)) {
    patch.name = clampString(rawName || 'Circle Member', 120);
  }
  const rawEmail = typeof cur.email === 'string' ? cur.email.trim() : '';
  if (rawEmail.length < 3 || cur.email !== rawEmail.slice(0, 200)) {
    patch.email = clampString(rawEmail.length >= 3 ? rawEmail : 'member@stephaneicher.circle', 200);
  }

  if (typeof cur.approved !== 'boolean') patch.approved = false;
  if (typeof cur.bonusCredited !== 'boolean') patch.bonusCredited = false;
  if (typeof cur.balance !== 'number' || !Number.isFinite(cur.balance) || cur.balance < 0 || cur.balance > 10000000) {
    patch.balance = Math.min(10000000, Math.max(0, Number.isFinite(Number(cur.balance)) ? Number(cur.balance) : 0));
  }
  if (typeof cur.points !== 'number' || !Number.isFinite(cur.points) || cur.points < 0 || cur.points > 100000000) {
    patch.points = Math.min(100000000, Math.max(0, Math.round(Number.isFinite(Number(cur.points)) ? Number(cur.points) : 0)));
  }
  if (!validLangs.includes(cur.preferredLang as Lang)) patch.preferredLang = 'en';
  if (!validCur.includes(cur.preferredCurrency as DisplayCurrency)) patch.preferredCurrency = 'EUR';

  const optStrLimits: [string, number][] = [
    ['city', 120],
    ['lastCheckInDate', 32],
    ['memberCode', 64],
    ['eliteTier', 64],
  ];
  for (const [key, maxLen] of optStrLimits) {
    if (key in cur && (typeof cur[key] !== 'string' || (cur[key] as string).length > maxLen)) {
      patch[key] = typeof cur[key] === 'string' ? clampString(cur[key] as string, maxLen) : '';
    }
  }

  if ('eliteUnlocked' in cur && typeof cur.eliteUnlocked !== 'boolean') {
    patch.eliteUnlocked = Boolean(cur.eliteUnlocked);
  }

  const optNumRanges: [string, number, number][] = [
    ['volunteerCount', 0, 10000],
    ['volunteerTotalEur', 0, 10000000],
    ['checkInStreak', 0, 10000],
    ['totalCheckIns', 0, 50000],
    ['xp', 0, 50000000],
    ['level', 1, 500],
    ['earningMultiplier', 1, 20],
    ['personalDailyCap', 0, 1000000],
  ];
  for (const [key, minVal, maxVal] of optNumRanges) {
    if (key in cur) {
      const n = cur[key];
      if (typeof n !== 'number' || !Number.isFinite(n) || n < minVal || n > maxVal) {
        const coerced = Number(n);
        patch[key] = Math.min(maxVal, Math.max(minVal, Number.isFinite(coerced) ? coerced : minVal));
      }
    }
  }

  const cleanStrList = (val: unknown, maxLen: number) =>
    Array.isArray(val)
      ? val.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, maxLen)
      : [];
  const listLimits: [string, number][] = [
    ['badges', 60],
    ['merchandise', 100],
    ['exclusiveAccess', 100],
    ['eventPasses', 100],
  ];
  for (const [key, maxLen] of listLimits) {
    const val = cur[key];
    if (
      !Array.isArray(val) ||
      val.length > maxLen ||
      (val.length > 0 && typeof val[0] !== 'string') ||
      val.some((x) => typeof x !== 'string')
    ) {
      patch[key] = cleanStrList(val, maxLen);
    }
  }
  return patch;
}

function getMemberUnknownFieldRemovals(cur: Record<string, unknown>): Record<string, unknown> {
  const removals: Record<string, unknown> = {};
  for (const key of Object.keys(cur)) {
    if (!ALLOWED_USER_PROFILE_KEYS.has(key)) {
      removals[key] = deleteField();
    }
  }
  return removals;
}

function toIsoString(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    const secs = Number((val as { seconds?: number }).seconds || 0);
    return new Date(secs * 1000).toISOString();
  }
  return new Date().toISOString();
}

function todayKeyUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function mapUserDoc(uid: string, data: Record<string, unknown>): SiteUser {
  const numericId = Number(data.numericId) || generateNumericId();
  uidByNumericId.set(numericId, uid);
  const email = String(data.email || '');
  if (email) emailByNumericId.set(numericId, email.toLowerCase());

  const validLangs: Lang[] = ['fr', 'en', 'de', 'it', 'es', 'pt'];
  const validCur: DisplayCurrency[] = ['EUR', 'CHF', 'USD', 'GBP'];
  const preferredLang = validLangs.includes(data.preferredLang as Lang)
    ? (data.preferredLang as Lang)
    : 'en';
  const preferredCurrency = validCur.includes(data.preferredCurrency as DisplayCurrency)
    ? (data.preferredCurrency as DisplayCurrency)
    : 'EUR';

  return {
    id: numericId,
    name: String(data.name || 'Circle Member'),
    email,
    approved: Boolean(data.approved),
    bonusCredited: Boolean(data.bonusCredited),
    balance: Number(data.balance || 0),
    points: Number(data.points || 0),
    merchandise: Array.isArray(data.merchandise) ? (data.merchandise as string[]) : [],
    exclusiveAccess: Array.isArray(data.exclusiveAccess) ? (data.exclusiveAccess as string[]) : [],
    eventPasses: Array.isArray(data.eventPasses) ? (data.eventPasses as string[]) : [],
    badges: Array.isArray(data.badges) ? (data.badges as string[]) : [],
    volunteerCount: Number(data.volunteerCount || 0),
    volunteerTotalEur: Number(data.volunteerTotalEur || 0),
    preferredLang,
    preferredCurrency,
    city: String(data.city || ''),
    createdAt: toIsoString(data.createdAt),
    checkInStreak: Number(data.checkInStreak || 0),
    lastCheckInDate: String(data.lastCheckInDate || ''),
    totalCheckIns: Number(data.totalCheckIns || 0),
    xp: Number(data.xp || 0),
    level: Number(data.level || 1),
    memberCode: String(data.memberCode || generateMemberCode(String(data.name || ''), numericId)),
    eliteUnlocked: Boolean(data.eliteUnlocked),
    eliteTier: String(data.eliteTier || ''),
    earningMultiplier: Number(data.earningMultiplier || 1),
    personalDailyCap: Number(data.personalDailyCap || 0),
  };
}

function buildCheckInStatus(user: SiteUser, config: PlatformConfig = DEFAULT_CONFIG): DailyCheckInStatus {
  const today = todayKeyUtc();
  const claimedToday = user.lastCheckInDate === today;
  return {
    canClaimToday: !claimedToday,
    claimedToday,
    streak: user.checkInStreak || 0,
    lastCheckInDate: user.lastCheckInDate || '',
    todayKey: today,
    dailyRewardEur: config.dailyCheckInEur ?? 50,
    cycleBonusEur: config.streak7BonusEur ?? 250,
    cycleBonusPoints: config.streak7BonusPoints ?? 500,
    totalCheckIns: user.totalCheckIns || 0,
  };
}

// ─── Local Persistence Fallback Helpers ────────────────────────────────────
const CACHE_PUBLIC_KEY = 'se_fs_public_cache_v1';
const CACHE_MEMBER_KEY_PREFIX = 'se_fs_member_cache_v1_';
const CACHE_ADMIN_KEY = 'se_fs_admin_cache_v1';

function writeCache(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function readCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function patchCachedMemberUser(uid: string, user: SiteUser): void {
  const key = `${CACHE_MEMBER_KEY_PREFIX}${uid}`;
  const existing = readCache<MemberFullState>(key);
  if (existing) {
    writeCache(key, { ...existing, user });
  }
}

export function clearCachedMember(uid: string): void {
  try {
    localStorage.removeItem(`${CACHE_MEMBER_KEY_PREFIX}${uid}`);
  } catch {
    // ignore
  }
}

export async function fsEnsureAdminSetup(fbUser: User): Promise<void> {
  if (!fbUser.email || !fbUser.emailVerified || !isFirebaseAdminUser()) return;
  try {
    await fbUser.getIdToken(false).catch(() => {});
    const adminRef = doc(db, 'admins', fbUser.uid);
    const adminSnap = await getDoc(adminRef).catch(() => null);
    if (!adminSnap?.exists()) {
      await commitWrite(OperationType.CREATE, `admins/${fbUser.uid}`, () =>
        setDoc(adminRef, {
          email: fbUser.email!.toLowerCase(),
          role: 'admin',
          grantedAt: serverTimestamp(),
        })
      ).catch(() => {});
    }
    const cfgRef = doc(db, 'platform', 'config');
    const cfgSnap = await getDoc(cfgRef).catch(() => null);
    if (!cfgSnap?.exists()) {
      await commitWrite(OperationType.WRITE, 'platform/config', () =>
        setDoc(cfgRef, { ...stripUndefined(DEFAULT_CONFIG), updatedAt: serverTimestamp() }, { merge: true })
      ).catch(() => {});
    }
  } catch {
    // Non-fatal bootstrap helper
  }
}

async function ensureUserSubcollections(fbUser: User, fallbackEmail: string, provider?: string): Promise<void> {
  const uid = fbUser.uid;
  const cleanEmail = clampString((fbUser.email || fallbackEmail || 'member@stephaneicher.circle').toLowerCase(), 200);
  try {
    const infoRef = doc(db, 'users', uid, 'private', 'info');
    const infoSnap = await getDoc(infoRef).catch(() => null);
    if (!infoSnap?.exists()) {
      await setDoc(infoRef, {
        uid,
        email: cleanEmail,
        phone: '',
        provider: clampString(provider || fbUser.providerData?.[0]?.providerId || 'password', 40),
        emailVerified: Boolean(fbUser.emailVerified),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal subcollection heal
  }
  try {
    const clickerRef = doc(db, 'users', uid, 'clicker', 'state');
    const clickerSnap = await getDoc(clickerRef).catch(() => null);
    if (!clickerSnap?.exists()) {
      await setDoc(clickerRef, {
        uid,
        clicks: 0,
        earnedToday: 0,
        nextReset: 0,
        unlockedMilestones: [],
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal subcollection heal
  }
}

// ─── Ensure Member Profile Exists (Idempotent, Zero Recursion) ─────────────
export async function fsEnsureUserProfile(
  fbUser: User,
  overrides?: {
    name?: string;
    city?: string;
    lang?: Lang;
    currency?: DisplayCurrency;
    provider?: string;
    fromServer?: boolean;
    requireAdminApproval?: boolean;
  }
): Promise<SiteUser> {
  const uid = fbUser.uid;
  const inflight = ensureProfileInFlight.get(uid);
  if (inflight) {
    return inflight;
  }

  const run = (async (): Promise<SiteUser> => {
    const userRef = doc(db, 'users', uid);

    try {
      let existingSnap = null;
      if (overrides?.fromServer && !isClientOffline()) {
        try {
          existingSnap = await getDocFromServer(userRef);
        } catch {
          existingSnap = await getDoc(userRef);
        }
      } else {
        existingSnap = await getDoc(userRef);
      }
      if (existingSnap && existingSnap.exists()) {
        const mappedExisting = mapUserDoc(uid, existingSnap.data() as Record<string, unknown>);
        void ensureUserSubcollections(fbUser, mappedExisting.email, overrides?.provider);
        return mappedExisting;
      }
    } catch (err) {
      const cached = readCache<MemberFullState>(`${CACHE_MEMBER_KEY_PREFIX}${uid}`);
      if (cached?.user) return cached.user;
      if (!isOfflineError(err)) {
        handleFirestoreError(err, OperationType.GET, `users/${uid}`);
      }
    }

    const validLangs: Lang[] = ['fr', 'en', 'de', 'it', 'es', 'pt'];
    const validCur: DisplayCurrency[] = ['EUR', 'CHF', 'USD', 'GBP'];
    const numericId = generateNumericId();
    const displayName = clampString(
      overrides?.name || fbUser.displayName || fbUser.email?.split('@')[0] || 'Circle Member',
      120
    );
    const email = clampString((fbUser.email || '').toLowerCase(), 200);
    const city = clampString(overrides?.city || '', 120);
    const preferredLang: Lang =
      overrides?.lang && validLangs.includes(overrides.lang) ? overrides.lang : 'en';
    const preferredCurrency: DisplayCurrency =
      overrides?.currency && validCur.includes(overrides.currency) ? overrides.currency : 'EUR';
    const memberCode = generateMemberCode(displayName, numericId);

    // Match firestore.rules strictly: non-admin creators may only set approved: true
    // when /platform/config explicitly exists in Firestore with requireAdminApproval == false.
    let autoApprove = isFirebaseAdminUser();
    if (!autoApprove && overrides?.requireAdminApproval === false && !isClientOffline()) {
      try {
        const cfgSnap = await getDoc(doc(db, 'platform', 'config'));
        if (cfgSnap.exists() && cfgSnap.data()?.requireAdminApproval === false) {
          autoApprove = true;
        }
      } catch {
        autoApprove = false;
      }
    }

    const payload = {
      uid,
      numericId,
      name: displayName || 'Circle Member',
      email: email || 'member@stephaneicher.circle',
      city,
      preferredLang,
      preferredCurrency,
      approved: autoApprove,
      bonusCredited: false,
      balance: 0,
      points: 0,
      merchandise: [] as string[],
      exclusiveAccess: [] as string[],
      eventPasses: [] as string[],
      badges: [] as string[],
      volunteerCount: 0,
      volunteerTotalEur: 0,
      checkInStreak: 0,
      lastCheckInDate: '',
      totalCheckIns: 0,
      xp: 0,
      level: 1,
      memberCode,
      eliteUnlocked: false,
      eliteTier: '',
      earningMultiplier: 1,
      personalDailyCap: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await commitWrite(OperationType.CREATE, `users/${uid}`, () => setDoc(userRef, payload));
    } catch (err) {
      // A stale empty cache or concurrent tab may have created the doc first
      try {
        const serverSnap = await getDocFromServer(userRef);
        if (serverSnap.exists()) {
          return mapUserDoc(uid, serverSnap.data() as Record<string, unknown>);
        }
      } catch {
        // Fall through to rethrow the structured create error
      }
      throw err;
    }

    // Split-collection private info & clicker state (best-effort follow-ups)
    void commitWrite(OperationType.CREATE, `users/${uid}/private/info`, () =>
      setDoc(doc(db, 'users', uid, 'private', 'info'), {
        uid,
        email: payload.email,
        phone: '',
        provider: clampString(
          overrides?.provider || fbUser.providerData?.[0]?.providerId || 'password',
          40
        ),
        emailVerified: Boolean(fbUser.emailVerified),
        updatedAt: serverTimestamp(),
      })
    ).catch(() => {});

    void commitWrite(OperationType.CREATE, `users/${uid}/clicker/state`, () =>
      setDoc(doc(db, 'users', uid, 'clicker', 'state'), {
        uid,
        clicks: 0,
        earnedToday: 0,
        nextReset: 0,
        unlockedMilestones: [],
        updatedAt: serverTimestamp(),
      })
    ).catch(() => {});

    // Alert Management Desk about the new registration
    const notifNum = generateNumericId();
    void commitWrite(OperationType.CREATE, `notifications/notif_${notifNum}`, () =>
      setDoc(doc(db, 'notifications', `notif_${notifNum}`), {
        numericId: notifNum,
        kind: 'member',
        title: clampString(`New Member Registered: ${payload.name}`, 200),
        body: clampString(`${payload.email}${city ? ` · ${city}` : ''} is awaiting approval.`, 1000),
        senderEmail: clampString(payload.email, 200),
        senderName: clampString(payload.name, 120),
        channels: ['dashboard'],
        readByAdmin: false,
        createdAt: serverTimestamp(),
      })
    ).catch(() => {});

    const mapped: SiteUser = {
      id: numericId,
      name: payload.name,
      email: payload.email,
      approved: autoApprove,
      bonusCredited: false,
      balance: 0,
      points: 0,
      merchandise: [],
      exclusiveAccess: [],
      eventPasses: [],
      badges: [],
      volunteerCount: 0,
      volunteerTotalEur: 0,
      preferredLang,
      preferredCurrency,
      city,
      createdAt: new Date().toISOString(),
      checkInStreak: 0,
      lastCheckInDate: '',
      totalCheckIns: 0,
      xp: 0,
      level: 1,
      memberCode,
      eliteUnlocked: false,
      eliteTier: '',
      earningMultiplier: 1,
      personalDailyCap: 0,
    };
    uidByNumericId.set(numericId, uid);
    emailByNumericId.set(numericId, payload.email);
    return mapped;
  })();

  ensureProfileInFlight.set(uid, run);
  try {
    return await run;
  } finally {
    if (ensureProfileInFlight.get(uid) === run) {
      ensureProfileInFlight.delete(uid);
    }
  }
}

// ─── Friendly Firebase Auth Error Formatter ────────────────────────────────
export function formatAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (raw.startsWith('{') && raw.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; path?: string; operationType?: string };
      if (parsed.error) {
        return parsed.path
          ? `${parsed.error} (${parsed.operationType || 'access'} on ${parsed.path})`
          : parsed.error;
      }
    } catch {
      // Fall through to standard formatting
    }
  }
  const codeMatch = raw.match(/\((auth\/[^)]+)\)/);
  const code = codeMatch ? codeMatch[1] : '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
      return 'Incorrect email or password. Please double-check your details or reset your password.';
    case 'auth/user-not-found':
      return 'No account found with this email. Please create an account first.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please sign in instead.';
    case 'auth/weak-password':
      return 'Please choose a password with at least 6 characters.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before finishing.';
    case 'auth/unauthorized-domain':
      return 'This domain needs to be added to Authorized Domains in Firebase Authentication.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in the Firebase Console.';
    default:
      return raw || 'Unable to complete sign-in right now. Please try again.';
  }
}

// ─── Auth Flows ────────────────────────────────────────────────────────────
export async function fsRegisterEmailMember(payload: {
  name: string;
  email: string;
  password: string;
  city: string;
  lang: Lang;
  currency: DisplayCurrency;
  requireAdminApproval?: boolean;
}): Promise<{ user: SiteUser; fbUser: User }> {
  registrationInFlightFlag = true;
  try {
    const cred = await createUserWithEmailAndPassword(auth, payload.email.trim(), payload.password);
    activeRegistrationUid = cred.user.uid;
    try {
      await updateProfile(cred.user, { displayName: clampString(payload.name, 120) });
    } catch {
      // non-fatal
    }
    const user = await fsEnsureUserProfile(cred.user, {
      name: payload.name,
      city: payload.city,
      lang: payload.lang,
      currency: payload.currency,
      provider: 'password',
      requireAdminApproval: payload.requireAdminApproval,
    });
    // Send verification email quietly (best-effort)
    void sendEmailVerification(cred.user).catch(() => {});
    return { user, fbUser: cred.user };
  } finally {
    activeRegistrationUid = null;
    registrationInFlightFlag = false;
  }
}

export async function fsLoginEmailMember(
  email: string,
  password: string
): Promise<{ user: SiteUser; fbUser: User }> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  const user = await fsEnsureUserProfile(cred.user, {
    provider: 'password',
    fromServer: true,
  });
  return { user, fbUser: cred.user };
}

export async function fsSignInWithGoogle(
  lang: Lang = 'en',
  currency: DisplayCurrency = 'EUR'
): Promise<{ user: SiteUser; fbUser: User; isAdmin: boolean }> {
  const cred = await signInWithPopup(auth, googleProvider);
  await cred.user.getIdToken(true).catch(() => {});
  const isAdm = isFirebaseAdminUser();
  if (isAdm) {
    await fsEnsureAdminSetup(cred.user);
  }
  const user = await fsEnsureUserProfile(cred.user, {
    name: cred.user.displayName || undefined,
    lang,
    currency,
    provider: 'google.com',
  });
  return { user, fbUser: cred.user, isAdmin: isAdm };
}

export async function fsSendPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function fsSignOut(): Promise<void> {
  await signOut(auth);
}

// ─── Member State Fetch (Zero Recursion + Offline Fallback) ────────────────
export interface MemberFullState {
  user: SiteUser;
  bookings: SiteBooking[];
  ledger: BalanceLedgerEntry[];
  clicker: ClickerData;
  volunteerApplications: VolunteerApplication[];
  messages: SupportChatMessage[];
  withdrawals: WithdrawalRequest[];
  payoutMethods: SavedPayoutMethod[];
  checkIn: DailyCheckInStatus;
}

export async function fsFetchMemberState(uid: string, config?: PlatformConfig): Promise<MemberFullState> {
  const cacheKey = `${CACHE_MEMBER_KEY_PREFIX}${uid}`;
  try {
    let user: SiteUser;
    const inflightProfile = ensureProfileInFlight.get(uid);
    if (inflightProfile) {
      user = await inflightProfile;
    } else {
      const userRef = doc(db, 'users', uid);
      const userSnap = await wrapFs(OperationType.GET, `users/${uid}`, () =>
        isClientOffline() ? getDoc(userRef) : getDocFromServer(userRef).catch(() => getDoc(userRef))
      );
      if (userSnap.exists()) {
        user = mapUserDoc(uid, userSnap.data() as Record<string, unknown>);
      } else if (auth.currentUser?.uid === uid) {
        // Auto-provision missing profile ONCE directly without recursing!
        user = await fsEnsureUserProfile(auth.currentUser);
      } else {
        throw new Error('Member profile not found in Cloud Firestore.');
      }
    }

    const [
      clickerSnap,
      bookingsSnap,
      ledgerSnap,
      volSnap,
      msgSnap,
      wdSnap,
      pmSnap,
    ] = await Promise.all([
      getDoc(doc(db, 'users', uid, 'clicker', 'state')).catch(() => null),
      getDocs(query(collection(db, 'bookings'), where('ownerUid', '==', uid), limit(100))).catch(() => null),
      getDocs(query(collection(db, 'ledger'), where('ownerUid', '==', uid), limit(100))).catch(() => null),
      getDocs(query(collection(db, 'volunteers'), where('ownerUid', '==', uid), limit(100))).catch(() => null),
      getDocs(query(collection(db, 'messages'), where('ownerUid', '==', uid), limit(150))).catch(() => null),
      getDocs(query(collection(db, 'withdrawals'), where('ownerUid', '==', uid), limit(100))).catch(() => null),
      getDocs(query(collection(db, 'payoutMethods'), where('ownerUid', '==', uid), limit(50))).catch(() => null),
    ]);

    const clickerData = clickerSnap?.exists()
      ? (clickerSnap.data() as Record<string, unknown>)
      : {};
    const clicker: ClickerData = {
      clicks: Number(clickerData.clicks || 0),
      earnedToday: Number(clickerData.earnedToday || 0),
      nextReset: Number(clickerData.nextReset || 0),
      unlockedMilestones: Array.isArray(clickerData.unlockedMilestones)
        ? (clickerData.unlockedMilestones as number[])
        : [],
    };

    const bookings: SiteBooking[] = bookingsSnap
      ? bookingsSnap.docs
          .map((d) => {
            const x = d.data() as Record<string, unknown>;
            const numId = Number(x.numericId) || generateNumericId();
            docIdByNumericId.set(`bookings:${numId}`, d.id);
            return {
              id: numId,
              clientEmail: String(x.clientEmail || ''),
              clientName: String(x.clientName || ''),
              date: String(x.date || ''),
              venue: String(x.venue || ''),
              tier: String(x.tier || ''),
              status: (x.status as BookingStatus) || 'pending',
              priceEur: Number(x.priceEur || 0),
              quantity: Number(x.quantity || 1),
              paymentStatus: (x.paymentStatus as BookingPaymentStatus) || 'unpaid',
              paymentReference: String(x.paymentReference || ''),
              adminNote: String(x.adminNote || ''),
              ticketCode: String(x.ticketCode || ''),
              receiptNumber: String(x.receiptNumber || ''),
              issuedAt: String(x.issuedAt || ''),
              seatSection: String(x.seatSection || ''),
              createdAt: toIsoString(x.createdAt),
            };
          })
          .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      : [];

    const ledger: BalanceLedgerEntry[] = ledgerSnap
      ? ledgerSnap.docs
          .map((d) => {
            const x = d.data() as Record<string, unknown>;
            return {
              id: Number(x.numericId) || generateNumericId(),
              userEmail: String(x.userEmail || ''),
              amount: Number(x.amount || 0),
              label: String(x.label || ''),
              kind: (x.kind as BalanceLedgerEntry['kind']) || 'adjustment',
              createdAt: toIsoString(x.createdAt),
            };
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      : [];

    const volunteerApplications: VolunteerApplication[] = volSnap
      ? volSnap.docs
          .map((d) => mapVolunteerDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      : [];

    const messages: SupportChatMessage[] = msgSnap
      ? msgSnap.docs
          .map((d) => mapMessageDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      : [];

    const withdrawals: WithdrawalRequest[] = wdSnap
      ? wdSnap.docs
          .map((d) => mapWithdrawalDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      : [];

    const payoutMethods: SavedPayoutMethod[] = pmSnap
      ? pmSnap.docs
          .map((d) => mapPayoutMethodDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
      : [];

    const result: MemberFullState = {
      user,
      bookings,
      ledger,
      clicker,
      volunteerApplications,
      messages,
      withdrawals,
      payoutMethods,
      checkIn: buildCheckInStatus(user, config),
    };
    writeCache(cacheKey, result);
    return result;
  } catch (err) {
    const cached = readCache<MemberFullState>(cacheKey);
    if (cached && cached.user) {
      return cached;
    }
    throw err;
  }
}

function mapVolunteerDoc(docId: string, x: Record<string, unknown>): VolunteerApplication {
  const numId = Number(x.numericId) || generateNumericId();
  docIdByNumericId.set(`volunteers:${numId}`, docId);
  return {
    id: numId,
    memberEmail: String(x.memberEmail || ''),
    memberName: String(x.memberName || ''),
    phone: String(x.phone || ''),
    city: String(x.city || ''),
    planId: String(x.planId || ''),
    planTitle: String(x.planTitle || ''),
    charityName: String(x.charityName || ''),
    availability: String(x.availability || ''),
    contributionEur: Number(x.contributionEur || 0),
    skills: String(x.skills || ''),
    notes: String(x.notes || ''),
    status: (x.status as VolunteerStatus) || 'pending',
    adminReply: String(x.adminReply || ''),
    rewardEur: Number(x.rewardEur || 0),
    rewardPoints: Number(x.rewardPoints || 0),
    merchReward: String(x.merchReward || ''),
    accessReward: String(x.accessReward || ''),
    passReward: String(x.passReward || ''),
    accessPassCode: String(x.accessPassCode || ''),
    approvedAt: String(x.approvedAt || ''),
    readByAdmin: Boolean(x.readByAdmin),
    readByUser: Boolean(x.readByUser),
    createdAt: toIsoString(x.createdAt),
  };
}

function mapMessageDoc(docId: string, x: Record<string, unknown>): SupportChatMessage {
  const numId = Number(x.numericId) || generateNumericId();
  docIdByNumericId.set(`messages:${numId}`, docId);
  return {
    id: numId,
    senderEmail: String(x.senderEmail || ''),
    senderName: String(x.senderName || ''),
    senderRole: (x.senderRole as SupportChatMessage['senderRole']) || 'user',
    message: String(x.message || ''),
    createdAt: toIsoString(x.createdAt),
    readByUser: Boolean(x.readByUser),
    readByAdmin: Boolean(x.readByAdmin),
  };
}

function mapWithdrawalDoc(docId: string, x: Record<string, unknown>): WithdrawalRequest {
  const numId = Number(x.numericId) || generateNumericId();
  docIdByNumericId.set(`withdrawals:${numId}`, docId);
  return {
    id: numId,
    userEmail: String(x.userEmail || ''),
    userName: String(x.userName || ''),
    amountEur: Number(x.amountEur || 0),
    method: String(x.method || ''),
    destination: String(x.destination || ''),
    status: (x.status as WithdrawalStatus) || 'pending',
    adminNote: String(x.adminNote || ''),
    createdAt: toIsoString(x.createdAt),
  };
}

function mapPayoutMethodDoc(docId: string, x: Record<string, unknown>): SavedPayoutMethod {
  const numId = Number(x.numericId) || generateNumericId();
  docIdByNumericId.set(`payoutMethods:${numId}`, docId);
  return {
    id: numId,
    userEmail: String(x.userEmail || ''),
    kind: (x.kind as PayoutMethodKind) || 'bank',
    label: String(x.label || ''),
    accountHolder: String(x.accountHolder || ''),
    institution: String(x.institution || ''),
    maskedRef: String(x.maskedRef || ''),
    expiry: String(x.expiry || ''),
    brand: String(x.brand || ''),
    isDefault: Boolean(x.isDefault),
    createdAt: toIsoString(x.createdAt),
  };
}

// ─── Member Self-Service Account Settings ──────────────────────────────────
export async function fsUpdateMemberProfile(
  uid: string,
  updates: {
    name?: string;
    city?: string;
    preferredLang?: Lang;
    preferredCurrency?: DisplayCurrency;
  }
): Promise<SiteUser> {
  const userRef = doc(db, 'users', uid);
  let liveRemovals: Record<string, unknown> = {};
  if (!isClientOffline()) {
    const liveSnap = await getDoc(userRef).catch(() => null);
    if (liveSnap?.exists()) {
      liveRemovals = getMemberUnknownFieldRemovals(liveSnap.data() as Record<string, unknown>);
    }
  }
  const patch: Record<string, unknown> = { ...liveRemovals, updatedAt: serverTimestamp() };
  if (typeof updates.name === 'string' && updates.name.trim()) {
    patch.name = clampString(updates.name, 120);
  }
  if (typeof updates.city === 'string') {
    patch.city = clampString(updates.city, 120);
  }
  if (updates.preferredLang) {
    patch.preferredLang = updates.preferredLang;
  }
  if (updates.preferredCurrency) {
    patch.preferredCurrency = updates.preferredCurrency;
  }

  await commitWrite(OperationType.UPDATE, `users/${uid}`, () => updateDoc(userRef, patch));
  if (patch.name && auth.currentUser?.uid === uid) {
    void updateProfile(auth.currentUser, { displayName: String(patch.name) }).catch(() => {});
  }
  const fresh = await getDoc(userRef).catch(() => null);
  if (fresh?.exists()) {
    const updated = mapUserDoc(uid, fresh.data() as Record<string, unknown>);
    patchCachedMemberUser(uid, updated);
    return updated;
  }
  const cached = readCache<MemberFullState>(`${CACHE_MEMBER_KEY_PREFIX}${uid}`);
  if (cached?.user) {
    const merged: SiteUser = {
      ...cached.user,
      ...(typeof patch.name === 'string' ? { name: patch.name } : {}),
      ...(typeof patch.city === 'string' ? { city: patch.city } : {}),
      ...(updates.preferredLang ? { preferredLang: updates.preferredLang } : {}),
      ...(updates.preferredCurrency ? { preferredCurrency: updates.preferredCurrency } : {}),
    };
    patchCachedMemberUser(uid, merged);
    return merged;
  }
  throw new Error('Member profile unavailable offline.');
}

// ─── Member Rewards, Check-In, Clicker, Withdrawals, Bookings ──────────────
async function addLedgerEntry(params: {
  ownerUid: string;
  userEmail: string;
  amount: number;
  label: string;
  kind: BalanceLedgerEntry['kind'];
}): Promise<void> {
  const numId = generateNumericId();
  await commitWrite(OperationType.CREATE, `ledger/led_${numId}`, () =>
    setDoc(doc(db, 'ledger', `led_${numId}`), {
      numericId: numId,
      ownerUid: params.ownerUid,
      userEmail: clampString(params.userEmail.toLowerCase(), 200),
      amount: Number(params.amount),
      label: clampString(params.label, 200),
      kind: params.kind,
      createdAt: serverTimestamp(),
    })
  );
}

export async function fsPostDailyCheckIn(uid: string, user: SiteUser, config: PlatformConfig) {
  const userRef = doc(db, 'users', uid);
  let effectiveUser = user;
  let liveRemovals: Record<string, unknown> = {};
  if (!isClientOffline()) {
    const liveSnap = await getDocFromServer(userRef).catch(() => getDoc(userRef).catch(() => null));
    if (liveSnap?.exists()) {
      const liveData = liveSnap.data() as Record<string, unknown>;
      effectiveUser = mapUserDoc(uid, liveData);
      liveRemovals = getMemberUnknownFieldRemovals(liveData);
    }
  }
  if (!effectiveUser.approved && !isFirebaseAdminUser()) {
    throw new Error('Your account is awaiting approval before rewards can be claimed.');
  }
  const today = todayKeyUtc();
  if (effectiveUser.lastCheckInDate === today) {
    throw new Error('Daily check-in already claimed today.');
  }
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const nextStreak = effectiveUser.lastCheckInDate === yesterday ? (effectiveUser.checkInStreak || 0) + 1 : 1;
  const milestoneHit = nextStreak > 0 && nextStreak % 7 === 0;
  const earnedEur = config.dailyCheckInEur ?? 50;
  const milestoneBonusEur = milestoneHit ? (config.streak7BonusEur ?? 250) : 0;
  const earnedPoints = 50 + (milestoneHit ? (config.streak7BonusPoints ?? 500) : 0);
  const nextBalance = effectiveUser.balance + earnedEur + milestoneBonusEur;
  const nextXp = (effectiveUser.xp || 0) + 80;
  const nextLevel = Math.max(1, Math.floor(nextXp / 500) + 1);
  const justUnlockedElite = !effectiveUser.eliteUnlocked && nextBalance >= (config.minWithdrawalEur || 10000);
  const badges = new Set(effectiveUser.badges || []);
  let unlockedBadge: string | null = null;
  if (nextStreak === 7 && !badges.has('7-Day Streak')) {
    badges.add('7-Day Streak');
    unlockedBadge = '7-Day Streak';
  }
  await commitWrite(OperationType.UPDATE, `users/${uid}`, () =>
    updateDoc(userRef, {
      ...liveRemovals,
      balance: nextBalance,
      points: effectiveUser.points + earnedPoints,
      checkInStreak: nextStreak,
      lastCheckInDate: today,
      totalCheckIns: (effectiveUser.totalCheckIns || 0) + 1,
      xp: nextXp,
      level: nextLevel,
      badges: Array.from(badges),
      ...(justUnlockedElite ? { eliteUnlocked: true, eliteTier: 'Circle Elite' } : {}),
      updatedAt: serverTimestamp(),
    })
  );
  await addLedgerEntry({
    ownerUid: uid,
    userEmail: effectiveUser.email,
    amount: earnedEur + milestoneBonusEur,
    label: milestoneHit ? `7-Day Streak Check-In Bonus` : `Daily Check-In (Day ${nextStreak})`,
    kind: 'checkin',
  }).catch(() => {});
  const optimisticUser: SiteUser = {
    ...effectiveUser,
    balance: nextBalance,
    points: effectiveUser.points + earnedPoints,
    checkInStreak: nextStreak,
    lastCheckInDate: today,
    totalCheckIns: (effectiveUser.totalCheckIns || 0) + 1,
    xp: nextXp,
    level: nextLevel,
    badges: Array.from(badges),
    ...(justUnlockedElite ? { eliteUnlocked: true, eliteTier: 'Circle Elite' } : {}),
  };
  const updatedSnap = isClientOffline() ? null : await getDoc(userRef).catch(() => null);
  const updatedUser = updatedSnap?.exists()
    ? mapUserDoc(uid, updatedSnap.data() as Record<string, unknown>)
    : optimisticUser;
  patchCachedMemberUser(uid, updatedUser);
  return {
    user: updatedUser,
    checkIn: buildCheckInStatus(updatedUser, config),
    earnedEur,
    earnedPoints,
    milestoneHit,
    milestoneBonusEur,
    unlockedBadge,
    justUnlockedElite,
  };
}

export async function fsPostClickerTap(
  uid: string,
  user: SiteUser,
  clicker: ClickerData,
  earnedEur: number,
  pointsEarned: number,
  config: PlatformConfig
) {
  if (!user.approved && !isFirebaseAdminUser()) {
    throw new Error('Account awaiting Management approval.');
  }
  const safeEur = Math.max(0, Math.min(earnedEur, 500));
  const safePts = Math.max(0, Math.min(pointsEarned, 500));
  const nextBalance = user.balance + safeEur;
  const nextXp = (user.xp || 0) + 5;
  const nextLevel = Math.max(1, Math.floor(nextXp / 500) + 1);
  const justUnlockedElite = !user.eliteUnlocked && nextBalance >= (config.minWithdrawalEur || 10000);
  const nextClicker: ClickerData = {
    clicks: clicker.clicks + 1,
    earnedToday: clicker.earnedToday + safeEur,
    nextReset: clicker.nextReset || Date.now() + 86400000,
    unlockedMilestones: clicker.unlockedMilestones,
  };
  await Promise.all([
    commitWrite(OperationType.UPDATE, `users/${uid}`, () =>
      updateDoc(doc(db, 'users', uid), {
        balance: nextBalance,
        points: user.points + safePts,
        xp: nextXp,
        level: nextLevel,
        ...(justUnlockedElite ? { eliteUnlocked: true, eliteTier: 'Circle Elite' } : {}),
        updatedAt: serverTimestamp(),
      })
    ),
    commitWrite(OperationType.WRITE, `users/${uid}/clicker/state`, () =>
      setDoc(
        doc(db, 'users', uid, 'clicker', 'state'),
        {
          uid,
          clicks: nextClicker.clicks,
          earnedToday: nextClicker.earnedToday,
          nextReset: nextClicker.nextReset,
          unlockedMilestones: nextClicker.unlockedMilestones,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      )
    ),
  ]);
  const updatedUser: SiteUser = {
    ...user,
    balance: nextBalance,
    points: user.points + safePts,
    xp: nextXp,
    level: nextLevel,
    ...(justUnlockedElite ? { eliteUnlocked: true, eliteTier: 'Circle Elite' } : {}),
  };
  patchCachedMemberUser(uid, updatedUser);
  return {
    user: updatedUser,
    clicker: nextClicker,
    newlyUnlocked: [] as { threshold: number; bonusEur: number }[],
    justUnlockedElite,
  };
}

export async function fsPostPurchaseBooster(
  uid: string,
  user: SiteUser,
  clicker: ClickerData,
  costPoints: number,
  kind: 'crate' | 'surge',
  crateEur: number,
  config: PlatformConfig
): Promise<{ user: SiteUser; clicker: ClickerData; crateGain: number }> {
  if (!user.approved && !isFirebaseAdminUser()) {
    throw new Error('Your account must be approved before claiming boosters.');
  }
  const safeCost = Math.max(1, Math.floor(costPoints));
  if (user.points < safeCost) {
    throw new Error(`Not enough Stage Points (${safeCost} PTS needed).`);
  }
  const crateGain = kind === 'crate' ? Math.max(25, Math.min(500, Math.round(crateEur || 100))) : 0;
  const nextBalance = user.balance + crateGain;
  const nextXp = (user.xp || 0) + (kind === 'crate' ? 40 : 20);
  const nextLevel = Math.min(500, Math.max(1, Math.floor(nextXp / 500) + 1));
  const justUnlockedElite = !user.eliteUnlocked && nextBalance >= (config.minWithdrawalEur || 10000);
  const nextClicker: ClickerData = {
    clicks: clicker.clicks + 1,
    earnedToday: clicker.earnedToday + crateGain,
    nextReset: clicker.nextReset || Date.now() + 86400000,
    unlockedMilestones: clicker.unlockedMilestones,
  };

  await Promise.all([
    commitWrite(OperationType.UPDATE, `users/${uid}`, () =>
      updateDoc(doc(db, 'users', uid), {
        balance: nextBalance,
        points: Math.max(0, user.points - safeCost),
        xp: nextXp,
        level: nextLevel,
        ...(justUnlockedElite ? { eliteUnlocked: true, eliteTier: 'Circle Elite' } : {}),
        updatedAt: serverTimestamp(),
      })
    ),
    commitWrite(OperationType.WRITE, `users/${uid}/clicker/state`, () =>
      setDoc(
        doc(db, 'users', uid, 'clicker', 'state'),
        {
          uid,
          clicks: nextClicker.clicks,
          earnedToday: nextClicker.earnedToday,
          nextReset: nextClicker.nextReset,
          unlockedMilestones: nextClicker.unlockedMilestones,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      )
    ),
  ]);

  if (crateGain > 0) {
    await addLedgerEntry({
      ownerUid: uid,
      userEmail: user.email,
      amount: crateGain,
      label: `Stage Reward Crate (+€${crateGain})`,
      kind: 'booster',
    }).catch(() => {});
  }

  const updatedUser: SiteUser = {
    ...user,
    balance: nextBalance,
    points: Math.max(0, user.points - safeCost),
    xp: nextXp,
    level: nextLevel,
    ...(justUnlockedElite ? { eliteUnlocked: true, eliteTier: 'Circle Elite' } : {}),
  };
  patchCachedMemberUser(uid, updatedUser);
  return {
    user: updatedUser,
    clicker: nextClicker,
    crateGain,
  };
}

export async function fsPostArcadePoints(
  uid: string,
  user: SiteUser,
  clicker: ClickerData,
  pointsEarned: number
): Promise<{ user: SiteUser; clicker: ClickerData }> {
  if (!user.approved && !isFirebaseAdminUser()) {
    throw new Error('Your account must be approved before earning arcade rewards.');
  }
  const safePts = Math.max(1, Math.min(300, Math.round(pointsEarned)));
  const nextXp = (user.xp || 0) + 10;
  const nextLevel = Math.min(500, Math.max(1, Math.floor(nextXp / 500) + 1));
  const nextClicker: ClickerData = {
    clicks: clicker.clicks + 1,
    earnedToday: clicker.earnedToday,
    nextReset: clicker.nextReset || Date.now() + 86400000,
    unlockedMilestones: clicker.unlockedMilestones,
  };

  await Promise.all([
    commitWrite(OperationType.UPDATE, `users/${uid}`, () =>
      updateDoc(doc(db, 'users', uid), {
        points: user.points + safePts,
        xp: nextXp,
        level: nextLevel,
        updatedAt: serverTimestamp(),
      })
    ),
    commitWrite(OperationType.WRITE, `users/${uid}/clicker/state`, () =>
      setDoc(
        doc(db, 'users', uid, 'clicker', 'state'),
        {
          uid,
          clicks: nextClicker.clicks,
          earnedToday: nextClicker.earnedToday,
          nextReset: nextClicker.nextReset,
          unlockedMilestones: nextClicker.unlockedMilestones,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      )
    ),
  ]);

  const updatedUser: SiteUser = {
    ...user,
    points: user.points + safePts,
    xp: nextXp,
    level: nextLevel,
  };
  patchCachedMemberUser(uid, updatedUser);
  return {
    user: updatedUser,
    clicker: nextClicker,
  };
}

export async function fsPostConvertPoints(
  uid: string,
  user: SiteUser,
  points: number,
  config: PlatformConfig
) {
  const userRef = doc(db, 'users', uid);
  let effectiveUser = user;
  let liveRemovals: Record<string, unknown> = {};
  if (!isClientOffline()) {
    const liveSnap = await getDocFromServer(userRef).catch(() => getDoc(userRef).catch(() => null));
    if (liveSnap?.exists()) {
      const liveData = liveSnap.data() as Record<string, unknown>;
      effectiveUser = mapUserDoc(uid, liveData);
      liveRemovals = getMemberUnknownFieldRemovals(liveData);
    }
  }
  if (!effectiveUser.approved && !isFirebaseAdminUser()) {
    throw new Error('Your account must be approved before converting points.');
  }
  const rate = config.pointsPerEuroRate || 10;
  const ptsToSpend = Math.min(Math.max(0, Math.floor(points)), effectiveUser.points);
  const eurGain = Math.floor(ptsToSpend / rate);
  if (eurGain <= 0) throw new Error('Not enough points to convert yet.');
  const spent = eurGain * rate;
  const nextBalance = effectiveUser.balance + eurGain;
  const justUnlockedElite = !effectiveUser.eliteUnlocked && nextBalance >= (config.minWithdrawalEur || 10000);
  await commitWrite(OperationType.UPDATE, `users/${uid}`, () =>
    updateDoc(userRef, {
      ...liveRemovals,
      balance: nextBalance,
      points: Math.max(0, effectiveUser.points - spent),
      ...(justUnlockedElite ? { eliteUnlocked: true, eliteTier: 'Circle Elite' } : {}),
      updatedAt: serverTimestamp(),
    })
  );
  await addLedgerEntry({
    ownerUid: uid,
    userEmail: effectiveUser.email,
    amount: eurGain,
    label: `Converted ${spent} PTS`,
    kind: 'conversion',
  }).catch(() => {});
  const updatedUser: SiteUser = {
    ...effectiveUser,
    balance: nextBalance,
    points: Math.max(0, effectiveUser.points - spent),
    ...(justUnlockedElite ? { eliteUnlocked: true, eliteTier: 'Circle Elite' } : {}),
  };
  patchCachedMemberUser(uid, updatedUser);
  return {
    user: updatedUser,
    convertedPoints: spent,
    eurGain,
    justUnlockedElite,
  };
}

export async function fsSavePayoutMethod(
  uid: string,
  userEmail: string,
  payload: {
    kind: PayoutMethodKind;
    label: string;
    accountHolder: string;
    institution: string;
    accountRef: string;
    expiry?: string;
    brand?: string;
    isDefault?: boolean;
  }
): Promise<SavedPayoutMethod[]> {
  const existingSnap = await wrapFs(OperationType.LIST, 'payoutMethods', () =>
    getDocs(query(collection(db, 'payoutMethods'), where('ownerUid', '==', uid), limit(50)))
  );
  const shouldBeDefault = existingSnap.empty || Boolean(payload.isDefault);
  if (shouldBeDefault && !existingSnap.empty) {
    const batch = writeBatch(db);
    let dirty = false;
    existingSnap.docs.forEach((d) => {
      if (d.data().isDefault) {
        batch.update(d.ref, { isDefault: false });
        dirty = true;
      }
    });
    if (dirty) {
      await wrapFs(OperationType.UPDATE, 'payoutMethods', () => batch.commit());
    }
  }

  const numId = generateNumericId();
  const refStr = clampString(payload.accountRef, 80);
  const maskedRef =
    refStr.length > 4 ? `•••• ${refStr.slice(-4)}` : refStr || '••••';
  await wrapFs(OperationType.CREATE, `payoutMethods/pm_${numId}`, () =>
    setDoc(doc(db, 'payoutMethods', `pm_${numId}`), {
      numericId: numId,
      ownerUid: uid,
      userEmail: userEmail.toLowerCase(),
      kind: payload.kind,
      label: clampString(payload.label || `${payload.kind.toUpperCase()} Account`, 100),
      accountHolder: clampString(payload.accountHolder, 120),
      institution: clampString(payload.institution || '', 120),
      maskedRef,
      expiry: clampString(payload.expiry || '', 20),
      brand: clampString(payload.brand || '', 40),
      isDefault: shouldBeDefault,
      createdAt: serverTimestamp(),
    })
  );
  const snap = await wrapFs(OperationType.LIST, 'payoutMethods', () =>
    getDocs(query(collection(db, 'payoutMethods'), where('ownerUid', '==', uid), limit(50)))
  );
  return snap.docs
    .map((d) => mapPayoutMethodDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

export async function fsSetDefaultPayoutMethod(uid: string, numericId: number): Promise<SavedPayoutMethod[]> {
  const snap = await wrapFs(OperationType.LIST, 'payoutMethods', () =>
    getDocs(query(collection(db, 'payoutMethods'), where('ownerUid', '==', uid), limit(50)))
  );
  const batch = writeBatch(db);
  snap.docs.forEach((d) => {
    const isTarget = Number(d.data().numericId) === numericId;
    batch.update(d.ref, { isDefault: isTarget });
  });
  await wrapFs(OperationType.UPDATE, 'payoutMethods', () => batch.commit());
  const refreshed = await wrapFs(OperationType.LIST, 'payoutMethods', () =>
    getDocs(query(collection(db, 'payoutMethods'), where('ownerUid', '==', uid), limit(50)))
  );
  return refreshed.docs
    .map((d) => mapPayoutMethodDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

export async function fsDeletePayoutMethod(uid: string, numericId: number): Promise<SavedPayoutMethod[]> {
  const docId = docIdByNumericId.get(`payoutMethods:${numericId}`);
  if (docId) {
    await wrapFs(OperationType.DELETE, `payoutMethods/${docId}`, () =>
      deleteDoc(doc(db, 'payoutMethods', docId))
    );
  } else {
    const snap = await wrapFs(OperationType.LIST, 'payoutMethods', () =>
      getDocs(
        query(collection(db, 'payoutMethods'), where('ownerUid', '==', uid), where('numericId', '==', numericId), limit(1))
      )
    );
    if (!snap.empty) {
      await wrapFs(OperationType.DELETE, `payoutMethods/${snap.docs[0].id}`, () =>
        deleteDoc(snap.docs[0].ref)
      );
    }
  }
  const refreshed = await wrapFs(OperationType.LIST, 'payoutMethods', () =>
    getDocs(query(collection(db, 'payoutMethods'), where('ownerUid', '==', uid), limit(50)))
  );
  return refreshed.docs
    .map((d) => mapPayoutMethodDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

export async function fsSubmitWithdrawal(
  uid: string,
  user: SiteUser,
  payload: { amountEur: number; method: string; destination: string }
): Promise<{ user: SiteUser }> {
  const userRef = doc(db, 'users', uid);
  let effectiveUser = user;
  let liveRemovals: Record<string, unknown> = {};
  if (!isClientOffline()) {
    const liveSnap = await getDocFromServer(userRef).catch(() => getDoc(userRef).catch(() => null));
    if (liveSnap?.exists()) {
      const liveData = liveSnap.data() as Record<string, unknown>;
      effectiveUser = mapUserDoc(uid, liveData);
      liveRemovals = getMemberUnknownFieldRemovals(liveData);
    }
  }
  if (payload.amountEur <= 0 || payload.amountEur > effectiveUser.balance) {
    throw new Error('Withdrawal amount exceeds your available balance.');
  }
  const numId = generateNumericId();
  await commitWrite(OperationType.CREATE, `withdrawals/wd_${numId}`, () =>
    setDoc(doc(db, 'withdrawals', `wd_${numId}`), {
      numericId: numId,
      ownerUid: uid,
      userEmail: effectiveUser.email.toLowerCase(),
      userName: effectiveUser.name,
      amountEur: Number(payload.amountEur),
      method: clampString(payload.method, 80),
      destination: clampString(payload.destination, 200),
      status: 'pending',
      adminNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  const nextBalance = Math.max(0, effectiveUser.balance - payload.amountEur);
  await commitWrite(OperationType.UPDATE, `users/${uid}`, () =>
    updateDoc(userRef, {
      ...liveRemovals,
      balance: nextBalance,
      updatedAt: serverTimestamp(),
    })
  );
  await addLedgerEntry({
    ownerUid: uid,
    userEmail: effectiveUser.email,
    amount: -payload.amountEur,
    label: `Withdrawal Request (${payload.method})`,
    kind: 'withdrawal',
  }).catch(() => {});
  const notifNum = generateNumericId();
  void commitWrite(OperationType.CREATE, `notifications/notif_${notifNum}`, () =>
    setDoc(doc(db, 'notifications', `notif_${notifNum}`), {
      numericId: notifNum,
      kind: 'withdrawal',
      title: clampString(`Withdrawal Request: €${payload.amountEur.toLocaleString('en-US')}`, 200),
      body: clampString(`${effectiveUser.name} (${effectiveUser.email}) requested payout via ${payload.method}.`, 1000),
      senderEmail: clampString(effectiveUser.email, 200),
      senderName: clampString(effectiveUser.name, 120),
      channels: ['dashboard'],
      readByAdmin: false,
      createdAt: serverTimestamp(),
    })
  ).catch(() => {});
  const updatedUser: SiteUser = { ...effectiveUser, balance: nextBalance };
  patchCachedMemberUser(uid, updatedUser);
  return { user: updatedUser };
}

export async function fsCreateBooking(
  uid: string,
  user: SiteUser,
  date: string,
  venue: string,
  tier: string,
  extras?: { quantity?: number; priceEur?: number; paymentReference?: string }
): Promise<void> {
  const numId = generateNumericId();
  await commitWrite(OperationType.CREATE, `bookings/bk_${numId}`, () =>
    setDoc(doc(db, 'bookings', `bk_${numId}`), {
      numericId: numId,
      ownerUid: uid,
      clientEmail: user.email.toLowerCase(),
      clientName: user.name,
      date: clampString(date, 32),
      venue: clampString(venue, 160),
      tier: clampString(tier, 120),
      status: 'pending',
      priceEur: Number(extras?.priceEur ?? 0),
      quantity: Number(extras?.quantity ?? 1),
      paymentStatus: extras?.paymentReference ? 'submitted' : 'unpaid',
      paymentReference: clampString(extras?.paymentReference || '', 120),
      adminNote: '',
      ticketCode: '',
      receiptNumber: '',
      issuedAt: '',
      seatSection: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  const notifNum = generateNumericId();
  void commitWrite(OperationType.CREATE, `notifications/notif_${notifNum}`, () =>
    setDoc(doc(db, 'notifications', `notif_${notifNum}`), {
      numericId: notifNum,
      kind: 'booking',
      title: clampString(`New Booking: ${venue}`, 200),
      body: clampString(`${user.name} · ${date} · ${tier}`, 1000),
      senderEmail: clampString(user.email, 200),
      senderName: clampString(user.name, 120),
      channels: ['dashboard'],
      readByAdmin: false,
      createdAt: serverTimestamp(),
    })
  ).catch(() => {});
}

export async function fsSendMessage(
  uid: string,
  payload: {
    senderName: string;
    senderEmail: string;
    senderRole: 'user' | 'admin' | 'assistant';
    message: string;
    readByUser?: boolean;
  }
): Promise<SupportChatMessage> {
  const numId = generateNumericId();
  const docRef = doc(db, 'messages', `msg_${numId}`);
  const data = {
    numericId: numId,
    ownerUid: uid,
    senderEmail: clampString(payload.senderEmail.toLowerCase(), 200),
    senderName: clampString(payload.senderName, 120),
    senderRole: payload.senderRole,
    message: clampString(payload.message, 2000),
    readByUser: Boolean(payload.readByUser ?? true),
    readByAdmin: payload.senderRole === 'admin',
    createdAt: serverTimestamp(),
  };
  await commitWrite(OperationType.CREATE, `messages/msg_${numId}`, () => setDoc(docRef, data));
  return {
    id: numId,
    senderEmail: data.senderEmail,
    senderName: data.senderName,
    senderRole: data.senderRole,
    message: data.message,
    readByUser: data.readByUser,
    readByAdmin: data.readByAdmin,
    createdAt: new Date().toISOString(),
  };
}

// ─── Public Showcase Fetch (with localStorage fallback) ────────────────────
export async function fsFetchPublicBootstrap(): Promise<{
  config: PlatformConfig | null;
  cmsContent: CmsContent | null;
  siteMedia: SiteMediaSlots | null;
  gallery: GalleryItem[];
  charities: CharityPartner[];
  volunteerPlans: VolunteerPlan[];
  tourDates: TourDateItem[];
}> {
  try {
    const [configSnap, cmsSnap, mediaSnap, galSnap, chSnap, vpSnap, tdSnap] = await Promise.all([
      getDoc(doc(db, 'platform', 'config')).catch(() => null),
      getDoc(doc(db, 'platform', 'cmsContent')).catch(() => null),
      getDoc(doc(db, 'platform', 'siteMedia')).catch(() => null),
      getDocs(query(collection(db, 'gallery'), limit(100))).catch(() => null),
      getDocs(query(collection(db, 'charities'), limit(50))).catch(() => null),
      getDocs(query(collection(db, 'volunteerPlans'), limit(50))).catch(() => null),
      getDocs(query(collection(db, 'tourDates'), limit(50))).catch(() => null),
    ]);
    const result = {
      config: configSnap?.exists() ? (configSnap.data() as PlatformConfig) : null,
      cmsContent: cmsSnap?.exists() ? (cmsSnap.data() as CmsContent) : null,
      siteMedia: mediaSnap?.exists() ? (mediaSnap.data() as SiteMediaSlots) : null,
      gallery: galSnap ? galSnap.docs.map((d) => d.data() as GalleryItem) : [],
      charities: chSnap ? chSnap.docs.map((d) => d.data() as CharityPartner) : [],
      volunteerPlans: vpSnap ? vpSnap.docs.map((d) => d.data() as VolunteerPlan) : [],
      tourDates: tdSnap
        ? tdSnap.docs
            .map((d) => d.data() as TourDateItem)
            .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
        : [],
    };
    writeCache(CACHE_PUBLIC_KEY, result);
    return result;
  } catch {
    return (
      readCache<{
        config: PlatformConfig | null;
        cmsContent: CmsContent | null;
        siteMedia: SiteMediaSlots | null;
        gallery: GalleryItem[];
        charities: CharityPartner[];
        volunteerPlans: VolunteerPlan[];
        tourDates: TourDateItem[];
      }>(CACHE_PUBLIC_KEY) || {
        config: null,
        cmsContent: null,
        siteMedia: null,
        gallery: [],
        charities: [],
        volunteerPlans: [],
        tourDates: [],
      }
    );
  }
}

// ─── Helper to resolve a member UID by numericId ───────────────────────────
async function resolveUserUid(numericId: number): Promise<string | null> {
  const cached = uidByNumericId.get(numericId);
  if (cached) return cached;
  const snap = await wrapFs(OperationType.LIST, 'users', () =>
    getDocs(query(collection(db, 'users'), where('numericId', '==', numericId), limit(1)))
  );
  if (snap.empty) return null;
  const uid = snap.docs[0].id;
  uidByNumericId.set(numericId, uid);
  return uid;
}

async function resolveCollectionDocId(col: string, numericId: number): Promise<string | null> {
  const cached = docIdByNumericId.get(`${col}:${numericId}`);
  if (cached) return cached;
  const snap = await wrapFs(OperationType.LIST, col, () =>
    getDocs(query(collection(db, col), where('numericId', '==', numericId), limit(1)))
  );
  if (snap.empty) return null;
  docIdByNumericId.set(`${col}:${numericId}`, snap.docs[0].id);
  return snap.docs[0].id;
}

// ─── Admin Cloud Firestore Operations ──────────────────────────────────────
export interface AdminOverviewData {
  users: SiteUser[];
  bookings: SiteBooking[];
  volunteers: VolunteerApplication[];
  withdrawals: WithdrawalRequest[];
  messages: SupportChatMessage[];
  notifications: AdminNotification[];
  gallery: GalleryItem[];
  charities: CharityPartner[];
  volunteerPlans: VolunteerPlan[];
  tourDates: TourDateItem[];
  config: PlatformConfig;
  cmsContent: CmsContent;
  siteMedia: SiteMediaSlots;
}

export async function fsAdminFetchOverview(): Promise<AdminOverviewData> {
  if (!isFirebaseAdminUser()) {
    throw new Error('Verified Google Admin session required for Cloud Firestore management.');
  }
  await auth.currentUser?.getIdToken(false).catch(() => {});
  try {
    const [
      usersSnap,
      bookingsSnap,
      volSnap,
      wdSnap,
      msgSnap,
      notifSnap,
      galSnap,
      chSnap,
      vpSnap,
      tdSnap,
      configSnap,
      cmsSnap,
      mediaSnap,
    ] = await Promise.all([
      wrapFs(OperationType.LIST, 'users', () => getDocs(query(collection(db, 'users'), limit(300)))),
      wrapFs(OperationType.LIST, 'bookings', () => getDocs(query(collection(db, 'bookings'), limit(300)))),
      wrapFs(OperationType.LIST, 'volunteers', () => getDocs(query(collection(db, 'volunteers'), limit(300)))),
      wrapFs(OperationType.LIST, 'withdrawals', () => getDocs(query(collection(db, 'withdrawals'), limit(300)))),
      wrapFs(OperationType.LIST, 'messages', () => getDocs(query(collection(db, 'messages'), limit(300)))),
      wrapFs(OperationType.LIST, 'notifications', () =>
        getDocs(query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(100))).catch((err) => {
          if (isPermissionError(err)) throw err;
          return getDocs(query(collection(db, 'notifications'), limit(100)));
        })
      ),
      getDocs(query(collection(db, 'gallery'), limit(100))),
      getDocs(query(collection(db, 'charities'), limit(50))),
      getDocs(query(collection(db, 'volunteerPlans'), limit(50))),
      getDocs(query(collection(db, 'tourDates'), limit(100))),
      getDoc(doc(db, 'platform', 'config')).catch(() => null),
      getDoc(doc(db, 'platform', 'cmsContent')).catch(() => null),
      getDoc(doc(db, 'platform', 'siteMedia')).catch(() => null),
    ]);

    const users = usersSnap.docs
      .map((d) => mapUserDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const bookings: SiteBooking[] = bookingsSnap.docs
      .map((d) => {
        const x = d.data() as Record<string, unknown>;
        const numId = Number(x.numericId) || generateNumericId();
        docIdByNumericId.set(`bookings:${numId}`, d.id);
        return {
          id: numId,
          clientEmail: String(x.clientEmail || ''),
          clientName: String(x.clientName || ''),
          date: String(x.date || ''),
          venue: String(x.venue || ''),
          tier: String(x.tier || ''),
          status: (x.status as BookingStatus) || 'pending',
          priceEur: Number(x.priceEur || 0),
          quantity: Number(x.quantity || 1),
          paymentStatus: (x.paymentStatus as BookingPaymentStatus) || 'unpaid',
          paymentReference: String(x.paymentReference || ''),
          adminNote: String(x.adminNote || ''),
          ticketCode: String(x.ticketCode || ''),
          receiptNumber: String(x.receiptNumber || ''),
          issuedAt: String(x.issuedAt || ''),
          seatSection: String(x.seatSection || ''),
          createdAt: toIsoString(x.createdAt),
        };
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

    const volunteers = volSnap.docs
      .map((d) => mapVolunteerDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const withdrawals = wdSnap.docs
      .map((d) => mapWithdrawalDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const messages = msgSnap.docs
      .map((d) => mapMessageDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    const notifications: AdminNotification[] = notifSnap.docs
      .map((d) => {
        const x = d.data() as Record<string, unknown>;
        return {
          id: Number(x.numericId) || generateNumericId(),
          kind: (x.kind as AdminNotification['kind']) || 'member',
          title: String(x.title || ''),
          body: String(x.body || ''),
          senderEmail: String(x.senderEmail || ''),
          senderName: String(x.senderName || ''),
          channels: Array.isArray(x.channels) ? (x.channels as string[]) : ['dashboard'],
          readByAdmin: Boolean(x.readByAdmin),
          createdAt: toIsoString(x.createdAt),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const result: AdminOverviewData = {
      users,
      bookings,
      volunteers,
      withdrawals,
      messages,
      notifications,
      gallery: galSnap.docs.map((d) => d.data() as GalleryItem),
      charities: chSnap.docs.map((d) => d.data() as CharityPartner),
      volunteerPlans: vpSnap.docs.map((d) => d.data() as VolunteerPlan),
      tourDates: tdSnap.docs
        .map((d) => d.data() as TourDateItem)
        .sort((a, b) => (a.date || '').localeCompare(b.date || '')),
      config: configSnap?.exists() ? { ...DEFAULT_CONFIG, ...(configSnap.data() as PlatformConfig) } : DEFAULT_CONFIG,
      cmsContent: cmsSnap?.exists() ? (cmsSnap.data() as CmsContent) : {},
      siteMedia: mediaSnap?.exists() ? { ...DEFAULT_SITE_MEDIA, ...(mediaSnap.data() as SiteMediaSlots) } : DEFAULT_SITE_MEDIA,
    };
    writeCache(CACHE_ADMIN_KEY, result);
    return result;
  } catch (err) {
    const cached = readCache<AdminOverviewData>(CACHE_ADMIN_KEY);
    if (cached && isOfflineError(err)) {
      return cached;
    }
    throw err;
  }
}

export async function fsAdminFetchUserDetails(numericId: number): Promise<AdminUserDetails> {
  const uid = await resolveUserUid(numericId);
  if (!uid) throw new Error('Member not found in Cloud Firestore.');
  const [userSnap, pmSnap, wdSnap, bkSnap, ledSnap, volSnap] = await Promise.all([
    wrapFs(OperationType.GET, `users/${uid}`, () => getDoc(doc(db, 'users', uid))),
    wrapFs(OperationType.LIST, 'payoutMethods', () => getDocs(query(collection(db, 'payoutMethods'), where('ownerUid', '==', uid), limit(50)))),
    wrapFs(OperationType.LIST, 'withdrawals', () => getDocs(query(collection(db, 'withdrawals'), where('ownerUid', '==', uid), limit(100)))),
    wrapFs(OperationType.LIST, 'bookings', () => getDocs(query(collection(db, 'bookings'), where('ownerUid', '==', uid), limit(100)))),
    wrapFs(OperationType.LIST, 'ledger', () => getDocs(query(collection(db, 'ledger'), where('ownerUid', '==', uid), limit(100)))),
    wrapFs(OperationType.LIST, 'volunteers', () => getDocs(query(collection(db, 'volunteers'), where('ownerUid', '==', uid), limit(100)))),
  ]);
  if (!userSnap.exists()) throw new Error('Member profile missing.');
  return {
    user: mapUserDoc(uid, userSnap.data() as Record<string, unknown>),
    payoutMethods: pmSnap.docs.map((d) => mapPayoutMethodDoc(d.id, d.data() as Record<string, unknown>)),
    withdrawals: wdSnap.docs.map((d) => mapWithdrawalDoc(d.id, d.data() as Record<string, unknown>)),
    bookings: bkSnap.docs.map((d) => {
      const x = d.data() as Record<string, unknown>;
      return {
        id: Number(x.numericId) || generateNumericId(),
        clientEmail: String(x.clientEmail || ''),
        clientName: String(x.clientName || ''),
        date: String(x.date || ''),
        venue: String(x.venue || ''),
        tier: String(x.tier || ''),
        status: (x.status as BookingStatus) || 'pending',
        priceEur: Number(x.priceEur || 0),
        quantity: Number(x.quantity || 1),
        paymentStatus: (x.paymentStatus as BookingPaymentStatus) || 'unpaid',
        paymentReference: String(x.paymentReference || ''),
        adminNote: String(x.adminNote || ''),
        ticketCode: String(x.ticketCode || ''),
        receiptNumber: String(x.receiptNumber || ''),
        issuedAt: String(x.issuedAt || ''),
        seatSection: String(x.seatSection || ''),
        createdAt: toIsoString(x.createdAt),
      };
    }),
    ledger: ledSnap.docs
      .map((d) => {
        const x = d.data() as Record<string, unknown>;
        return {
          id: Number(x.numericId) || generateNumericId(),
          userEmail: String(x.userEmail || ''),
          amount: Number(x.amount || 0),
          label: String(x.label || ''),
          kind: (x.kind as BalanceLedgerEntry['kind']) || 'adjustment',
          createdAt: toIsoString(x.createdAt),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    volunteerApplications: volSnap.docs.map((d) => mapVolunteerDoc(d.id, d.data() as Record<string, unknown>)),
    security: {
      hasPassword: true,
      pendingRecoveryCode: false,
    },
  };
}

/**
 * Creates a brand-new member account using a secondary Firebase App instance
 * so the currently signed-in admin is NEVER signed out.
 */
export async function fsAdminCreateUser(
  payload: { name: string; email: string; password: string; city: string; lang?: Lang; currency?: DisplayCurrency },
  welcomeBonusAmount: number
): Promise<SiteUser> {
  if (!isFirebaseAdminUser() || !auth.currentUser) {
    throw new Error('Please connect your verified Google Admin account before creating Cloud members.');
  }
  if (isClientOffline()) {
    throw new Error('Creating a new member login requires an active internet connection.');
  }

  await auth.currentUser.getIdToken(true).catch(() => {});
  await fsEnsureAdminSetup(auth.currentUser);

  const email = clampString(payload.email.trim().toLowerCase(), 200);
  if (!email.includes('@') || email.length < 3) {
    throw new Error('Please enter a valid email address.');
  }

  const existingEmailSnap = await getDocs(
    query(collection(db, 'users'), where('email', '==', email), limit(1))
  ).catch(() => null);
  if (existingEmailSnap && !existingEmailSnap.empty) {
    throw new Error('A member with this email already exists in the Cloud directory.');
  }

  const secondary = getSecondaryAuth();
  let createdAuthUser: User | null = null;
  let newUid = '';
  try {
    const cred = await createUserWithEmailAndPassword(secondary, email, payload.password);
    createdAuthUser = cred.user;
    newUid = cred.user.uid;
    await updateProfile(cred.user, { displayName: clampString(payload.name, 120) }).catch(() => {});
  } catch (authErr: unknown) {
    const msg = authErr instanceof Error ? authErr.message : String(authErr || '');
    if (msg.includes('auth/email-already-in-use')) {
      throw new Error(
        'An account with this email already exists in Firebase Authentication. Have them sign in once to sync into the directory.'
      );
    }
    throw authErr;
  }

  const numericId = generateNumericId();
  const memberCode = generateMemberCode(payload.name, numericId);
  const name = clampString(payload.name, 120) || 'Circle Member';
  const city = clampString(payload.city, 120);
  const validLangs: Lang[] = ['fr', 'en', 'de', 'it', 'es', 'pt'];
  const validCur: DisplayCurrency[] = ['EUR', 'CHF', 'USD', 'GBP'];
  const preferredLang: Lang =
    payload.lang && validLangs.includes(payload.lang) ? payload.lang : 'en';
  const preferredCurrency: DisplayCurrency =
    payload.currency && validCur.includes(payload.currency) ? payload.currency : 'EUR';
  const bonus = Math.min(10000000, Math.max(0, Number(welcomeBonusAmount || 500)));

  try {
    await wrapFs(OperationType.CREATE, `users/${newUid}`, () =>
      setDoc(doc(db, 'users', newUid), {
        uid: newUid,
        numericId,
        name,
        email,
        city,
        preferredLang,
        preferredCurrency,
        approved: true,
        bonusCredited: true,
        balance: bonus,
        points: 0,
        merchandise: [],
        exclusiveAccess: [],
        eventPasses: [],
        badges: ['Founding Member'],
        volunteerCount: 0,
        volunteerTotalEur: 0,
        checkInStreak: 0,
        lastCheckInDate: '',
        totalCheckIns: 0,
        xp: 0,
        level: 1,
        memberCode,
        eliteUnlocked: false,
        eliteTier: '',
        earningMultiplier: 1,
        personalDailyCap: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  } catch (fsErr) {
    // Clean up orphaned Auth user if Firestore create failed so email stays reusable
    if (createdAuthUser) {
      await createdAuthUser.delete().catch(() => {});
    }
    await signOut(secondary).catch(() => {});
    throw fsErr;
  }

  await signOut(secondary).catch(() => {});

  await Promise.all([
    setDoc(doc(db, 'users', newUid, 'private', 'info'), {
      uid: newUid,
      email,
      phone: '',
      provider: 'password',
      emailVerified: false,
      updatedAt: serverTimestamp(),
    }).catch(() => {}),
    setDoc(doc(db, 'users', newUid, 'clicker', 'state'), {
      uid: newUid,
      clicks: 0,
      earnedToday: 0,
      nextReset: 0,
      unlockedMilestones: [],
      updatedAt: serverTimestamp(),
    }).catch(() => {}),
    addLedgerEntry({
      ownerUid: newUid,
      userEmail: email,
      amount: bonus,
      label: 'Welcome Deposit (Created by Management Desk)',
      kind: 'bonus',
    }).catch(() => {}),
  ]);

  uidByNumericId.set(numericId, newUid);
  emailByNumericId.set(numericId, email);

  return {
    id: numericId,
    name,
    email,
    approved: true,
    bonusCredited: true,
    balance: bonus,
    points: 0,
    merchandise: [],
    exclusiveAccess: [],
    eventPasses: [],
    badges: ['Founding Member'],
    volunteerCount: 0,
    volunteerTotalEur: 0,
    preferredLang,
    preferredCurrency,
    city,
    createdAt: new Date().toISOString(),
    checkInStreak: 0,
    lastCheckInDate: '',
    totalCheckIns: 0,
    xp: 0,
    level: 1,
    memberCode,
    eliteUnlocked: false,
    eliteTier: '',
    earningMultiplier: 1,
    personalDailyCap: 0,
  };
}

export async function fsAdminApproveUser(numericId: number, welcomeBonusAmount: number): Promise<{ user: SiteUser; credited: number }> {
  if (!isFirebaseAdminUser() || !auth.currentUser) {
    throw new Error('Please connect your verified Google Admin account to approve Cloud members.');
  }
  await auth.currentUser.getIdToken(true).catch(() => {});
  await fsEnsureAdminSetup(auth.currentUser);

  const uid = await resolveUserUid(numericId);
  if (!uid) throw new Error('Member not found in Cloud Firestore.');
  const userRef = doc(db, 'users', uid);
  const snap = await wrapFs(OperationType.GET, `users/${uid}`, () =>
    isClientOffline() ? getDoc(userRef) : getDocFromServer(userRef).catch(() => getDoc(userRef))
  );
  if (!snap.exists()) throw new Error('Member profile missing.');
  const data = snap.data() as Record<string, unknown>;
  const alreadyCredited = Boolean(data.bonusCredited);
  const credited = alreadyCredited ? 0 : Math.max(0, Number(welcomeBonusAmount || 500));
  const nextBalance = Math.min(10000000, Math.max(0, Number(data.balance || 0) + credited));

  const patch = {
    ...normalizeUserPatchForUpdate(data, uid),
    approved: true,
    bonusCredited: true,
    balance: nextBalance,
    updatedAt: serverTimestamp(),
  };

  await commitWrite(OperationType.UPDATE, `users/${uid}`, () => updateDoc(userRef, patch));
  if (credited > 0) {
    await addLedgerEntry({
      ownerUid: uid,
      userEmail: String(data.email || ''),
      amount: credited,
      label: 'Welcome Deposit Upon Approval',
      kind: 'bonus',
    }).catch(() => {});
  }
  const fresh = isClientOffline() ? null : await getDoc(userRef).catch(() => null);
  const mapped = fresh?.exists()
    ? mapUserDoc(uid, fresh.data() as Record<string, unknown>)
    : mapUserDoc(uid, { ...data, approved: true, bonusCredited: true, balance: nextBalance });
  return { user: mapped, credited };
}

export async function fsAdminUpdateUser(
  numericId: number,
  updates: Partial<SiteUser> & { newPassword?: string; welcomeBonusAmount?: number }
): Promise<{ user: SiteUser; passwordResetSent: boolean; bonusCreditedDelta: number }> {
  if (!isFirebaseAdminUser() || !auth.currentUser) {
    throw new Error('Please connect your verified Google Admin account to update Cloud members.');
  }
  await auth.currentUser.getIdToken(true).catch(() => {});
  await fsEnsureAdminSetup(auth.currentUser);

  const uid = await resolveUserUid(numericId);
  if (!uid) throw new Error('Member not found in Cloud Firestore.');
  const userRef = doc(db, 'users', uid);
  const existingSnap = await wrapFs(OperationType.GET, `users/${uid}`, () =>
    isClientOffline() ? getDoc(userRef) : getDocFromServer(userRef).catch(() => getDoc(userRef))
  );
  if (!existingSnap.exists()) throw new Error('Member profile missing in Cloud Firestore.');
  const cur = existingSnap.data() as Record<string, unknown>;

  const oldEmail = String(cur.email || '').toLowerCase();
  const oldBalance = Number(cur.balance || 0);
  const wasApproved = Boolean(cur.approved);
  const wasBonusCredited = Boolean(cur.bonusCredited);

  const allowed: Record<string, unknown> = {
    ...normalizeUserPatchForUpdate(cur, uid),
    updatedAt: serverTimestamp(),
  };
  if (typeof updates.name === 'string') {
    const cleanName = clampString(updates.name, 120);
    if (cleanName.length >= 1) allowed.name = cleanName;
  }
  let targetEmail = oldEmail;
  if (typeof updates.email === 'string') {
    const cleanEmail = clampString(updates.email.toLowerCase(), 200);
    if (cleanEmail.includes('@') && cleanEmail.length >= 3) {
      allowed.email = cleanEmail;
      targetEmail = cleanEmail;
    }
  }
  if (typeof updates.city === 'string') allowed.city = clampString(updates.city, 120);
  if (updates.preferredLang) allowed.preferredLang = updates.preferredLang;
  if (updates.preferredCurrency) allowed.preferredCurrency = updates.preferredCurrency;
  if (typeof updates.approved === 'boolean') allowed.approved = updates.approved;
  if (typeof updates.bonusCredited === 'boolean') allowed.bonusCredited = updates.bonusCredited;

  let nextBalance =
    typeof updates.balance === 'number' && Number.isFinite(updates.balance)
      ? Math.min(10000000, Math.max(0, updates.balance))
      : oldBalance;

  let bonusCreditedDelta = 0;
  if (updates.approved === true && !wasApproved && !wasBonusCredited && updates.welcomeBonusAmount && updates.welcomeBonusAmount > 0) {
    bonusCreditedDelta = Math.max(0, Number(updates.welcomeBonusAmount));
    nextBalance = Math.min(10000000, Math.max(0, nextBalance + bonusCreditedDelta));
    allowed.bonusCredited = true;
  }
  if (typeof updates.balance === 'number' || bonusCreditedDelta > 0) {
    allowed.balance = nextBalance;
  }

  if (typeof updates.points === 'number' && Number.isFinite(updates.points)) {
    allowed.points = Math.min(100000000, Math.max(0, Math.round(updates.points)));
  }
  if (typeof updates.xp === 'number' && Number.isFinite(updates.xp)) {
    const safeXp = Math.min(50000000, Math.max(0, Math.round(updates.xp)));
    allowed.xp = safeXp;
    allowed.level = Math.min(500, Math.max(1, Math.floor(safeXp / 500) + 1));
  }
  if (typeof updates.volunteerCount === 'number' && Number.isFinite(updates.volunteerCount)) {
    allowed.volunteerCount = Math.min(10000, Math.max(0, Math.round(updates.volunteerCount)));
  }
  if (typeof updates.volunteerTotalEur === 'number' && Number.isFinite(updates.volunteerTotalEur)) {
    allowed.volunteerTotalEur = Math.min(10000000, Math.max(0, updates.volunteerTotalEur));
  }
  if (typeof updates.checkInStreak === 'number' && Number.isFinite(updates.checkInStreak)) {
    allowed.checkInStreak = Math.min(10000, Math.max(0, Math.round(updates.checkInStreak)));
  }
  if (typeof updates.totalCheckIns === 'number' && Number.isFinite(updates.totalCheckIns)) {
    allowed.totalCheckIns = Math.min(50000, Math.max(0, Math.round(updates.totalCheckIns)));
  }
  if (typeof updates.lastCheckInDate === 'string') {
    allowed.lastCheckInDate = clampString(updates.lastCheckInDate, 32);
  }
  if (Array.isArray(updates.merchandise)) allowed.merchandise = updates.merchandise.slice(0, 100);
  if (Array.isArray(updates.exclusiveAccess)) allowed.exclusiveAccess = updates.exclusiveAccess.slice(0, 100);
  if (Array.isArray(updates.eventPasses)) allowed.eventPasses = updates.eventPasses.slice(0, 100);
  if (Array.isArray(updates.badges)) allowed.badges = updates.badges.slice(0, 60);
  if (typeof updates.eliteUnlocked === 'boolean') allowed.eliteUnlocked = updates.eliteUnlocked;
  if (typeof updates.eliteTier === 'string') allowed.eliteTier = clampString(updates.eliteTier, 64);
  if (typeof updates.earningMultiplier === 'number' && Number.isFinite(updates.earningMultiplier)) {
    allowed.earningMultiplier = Math.max(1, Math.min(20, updates.earningMultiplier));
  }
  if (typeof updates.personalDailyCap === 'number' && Number.isFinite(updates.personalDailyCap)) {
    allowed.personalDailyCap = Math.min(1000000, Math.max(0, updates.personalDailyCap));
  }

  await commitWrite(OperationType.UPDATE, `users/${uid}`, () => updateDoc(userRef, allowed));

  if (targetEmail !== oldEmail) {
    emailByNumericId.set(numericId, targetEmail);
    void updateDoc(doc(db, 'users', uid, 'private', 'info'), {
      email: targetEmail,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }

  if (bonusCreditedDelta > 0) {
    await addLedgerEntry({
      ownerUid: uid,
      userEmail: targetEmail,
      amount: bonusCreditedDelta,
      label: 'Welcome Deposit Upon Approval',
      kind: 'bonus',
    }).catch(() => {});
  } else if (typeof updates.balance === 'number' && Math.abs(nextBalance - oldBalance) >= 0.01) {
    const delta = Number((nextBalance - oldBalance).toFixed(2));
    await addLedgerEntry({
      ownerUid: uid,
      userEmail: targetEmail,
      amount: delta,
      label: 'Management Desk Profile Update',
      kind: 'adjustment',
    }).catch(() => {});
  }

  let passwordResetSent = false;
  if (typeof updates.newPassword === 'string' && updates.newPassword.trim().length >= 6 && targetEmail.includes('@') && !isClientOffline()) {
    try {
      await sendPasswordResetEmail(auth, targetEmail);
      passwordResetSent = true;
    } catch {
      passwordResetSent = false;
    }
  }

  const fresh = isClientOffline() ? null : await getDoc(userRef).catch(() => null);
  const mapped = fresh?.exists()
    ? mapUserDoc(uid, fresh.data() as Record<string, unknown>)
    : mapUserDoc(uid, { ...cur, ...allowed });
  return {
    user: mapped,
    passwordResetSent,
    bonusCreditedDelta,
  };
}

export async function fsAdminAdjustBalance(numericId: number, delta: number): Promise<SiteUser> {
  if (!isFirebaseAdminUser() || !auth.currentUser) {
    throw new Error('Please connect your verified Google Admin account to adjust balances.');
  }
  await auth.currentUser.getIdToken(true).catch(() => {});

  const uid = await resolveUserUid(numericId);
  if (!uid) throw new Error('Member not found in Cloud Firestore.');
  const userRef = doc(db, 'users', uid);
  const snap = await wrapFs(OperationType.GET, `users/${uid}`, () =>
    isClientOffline() ? getDoc(userRef) : getDocFromServer(userRef).catch(() => getDoc(userRef))
  );
  if (!snap.exists()) throw new Error('Member not found.');
  const cur = snap.data() as Record<string, unknown>;
  const nextBal = Math.min(10000000, Math.max(0, Number(cur.balance || 0) + delta));
  await commitWrite(OperationType.UPDATE, `users/${uid}`, () =>
    updateDoc(userRef, {
      ...normalizeUserPatchForUpdate(cur, uid),
      balance: nextBal,
      updatedAt: serverTimestamp(),
    })
  );
  await addLedgerEntry({
    ownerUid: uid,
    userEmail: String(cur.email || ''),
    amount: delta,
    label: delta >= 0 ? 'Management Desk Credit' : 'Management Desk Adjustment',
    kind: 'adjustment',
  }).catch(() => {});
  const fresh = isClientOffline() ? null : await getDoc(userRef).catch(() => null);
  return fresh?.exists()
    ? mapUserDoc(uid, fresh.data() as Record<string, unknown>)
    : mapUserDoc(uid, { ...cur, balance: nextBal });
}

export async function fsAdminDeleteUser(numericId: number): Promise<void> {
  if (!isFirebaseAdminUser() || !auth.currentUser) {
    throw new Error('Please connect your verified Google Admin account to remove Cloud members.');
  }
  await auth.currentUser.getIdToken(true).catch(() => {});
  const uid = await resolveUserUid(numericId);
  if (!uid) return;
  await Promise.allSettled([
    deleteDoc(doc(db, 'users', uid, 'private', 'info')),
    deleteDoc(doc(db, 'users', uid, 'clicker', 'state')),
  ]);
  await commitWrite(OperationType.DELETE, `users/${uid}`, () => deleteDoc(doc(db, 'users', uid)));
  uidByNumericId.delete(numericId);
}

export async function fsAdminUpdateBookingStatus(
  numericId: number,
  status: BookingStatus,
  extras?: { paymentStatus?: BookingPaymentStatus; adminNote?: string }
): Promise<SiteBooking | null> {
  const docId = await resolveCollectionDocId('bookings', numericId);
  if (!docId) return null;
  const patch: Record<string, unknown> = { status, updatedAt: serverTimestamp() };
  if (extras?.paymentStatus) patch.paymentStatus = extras.paymentStatus;
  if (typeof extras?.adminNote === 'string') patch.adminNote = clampString(extras.adminNote, 500);
  if (status === 'confirmed') {
    patch.ticketCode = `SE-${String(numericId).slice(-6)}`;
    patch.receiptNumber = `REC-${new Date().getFullYear()}-${String(numericId).slice(-5)}`;
    patch.issuedAt = new Date().toISOString();
  }
  await wrapFs(OperationType.UPDATE, `bookings/${docId}`, () => updateDoc(doc(db, 'bookings', docId), patch));
  const fresh = await wrapFs(OperationType.GET, `bookings/${docId}`, () => getDoc(doc(db, 'bookings', docId)));
  if (!fresh.exists()) return null;
  const x = fresh.data() as Record<string, unknown>;
  return {
    id: numericId,
    clientEmail: String(x.clientEmail || ''),
    clientName: String(x.clientName || ''),
    date: String(x.date || ''),
    venue: String(x.venue || ''),
    tier: String(x.tier || ''),
    status: (x.status as BookingStatus) || status,
    ticketCode: String(x.ticketCode || ''),
    receiptNumber: String(x.receiptNumber || ''),
    paymentStatus: (x.paymentStatus as BookingPaymentStatus) || 'unpaid',
    adminNote: String(x.adminNote || ''),
  };
}

export async function fsAdminReviewWithdrawal(numericId: number, status: WithdrawalStatus, adminNote: string) {
  const docId = await resolveCollectionDocId('withdrawals', numericId);
  if (!docId) return;
  const wdRef = doc(db, 'withdrawals', docId);
  const prevSnap = await wrapFs(OperationType.GET, `withdrawals/${docId}`, () => getDoc(wdRef));
  if (!prevSnap.exists()) return;
  const prevData = prevSnap.data() as Record<string, unknown>;
  const prevStatus = String(prevData.status || 'pending');
  const ownerUid = String(prevData.ownerUid || '');
  const userEmail = String(prevData.userEmail || '').toLowerCase();
  const userName = String(prevData.userName || 'Circle Member');
  const amountEur = Math.max(0, Number(prevData.amountEur || 0));
  const cleanNote = clampString(adminNote, 500);

  await wrapFs(OperationType.UPDATE, `withdrawals/${docId}`, () =>
    updateDoc(wdRef, {
      status,
      adminNote: cleanNote,
      updatedAt: serverTimestamp(),
    })
  );

  // Automatically refund EUR balance & log ledger entry if rejected
  if (prevStatus !== 'rejected' && status === 'rejected' && ownerUid && ownerUid !== 'guest' && amountEur > 0) {
    const userRef = doc(db, 'users', ownerUid);
    const userSnap = await (isClientOffline() ? getDoc(userRef) : getDocFromServer(userRef).catch(() => getDoc(userRef))).catch(() => null);
    if (userSnap?.exists()) {
      const curData = userSnap.data() as Record<string, unknown>;
      const curBal = Number(curData.balance || 0);
      await updateDoc(userRef, {
        ...normalizeUserPatchForUpdate(curData, ownerUid),
        balance: Math.min(10000000, Math.max(0, curBal + amountEur)),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
      await addLedgerEntry({
        ownerUid,
        userEmail,
        amount: amountEur,
        label: `Withdrawal Refunded (€${amountEur.toLocaleString('en-IE')})`,
        kind: 'adjustment',
      }).catch(() => {});
    }
  }

  // Notify member in Support Inbox
  if (ownerUid) {
    const msgNum = generateNumericId();
    await setDoc(doc(db, 'messages', `msg_${msgNum}`), {
      numericId: msgNum,
      ownerUid,
      senderEmail: clampString(userEmail || 'management@stephaneicher-circle.com', 200),
      senderName: clampString(userName, 120),
      senderRole: 'admin',
      message: clampString(
        `[Withdrawal ${status.toUpperCase()} · €${amountEur.toLocaleString('en-IE')}] ${cleanNote || 'Updated by Management.'}`,
        2000
      ),
      readByUser: false,
      readByAdmin: true,
      createdAt: serverTimestamp(),
    }).catch(() => {});
  }
}

export async function fsAdminUpdateVolunteerApp(numericId: number, status: VolunteerStatus, adminReply: string) {
  const docId = await resolveCollectionDocId('volunteers', numericId);
  if (!docId) return null;
  const docRef = doc(db, 'volunteers', docId);
  const prevSnap = await wrapFs(OperationType.GET, `volunteers/${docId}`, () => getDoc(docRef));
  const prevData = prevSnap.exists() ? (prevSnap.data() as Record<string, unknown>) : null;
  const wasUnapproved = prevData && prevData.status === 'pending';

  const patch: Record<string, unknown> = {
    status,
    adminReply: clampString(adminReply, 1000),
    readByAdmin: true,
    updatedAt: serverTimestamp(),
  };
  if (status === 'approved' || status === 'completed') {
    patch.accessPassCode = String(prevData?.accessPassCode || `VOL-${String(numericId).slice(-6)}`);
    patch.approvedAt = String(prevData?.approvedAt || new Date().toISOString());
    patch.readByUser = false;
  }
  await wrapFs(OperationType.UPDATE, `volunteers/${docId}`, () => updateDoc(docRef, patch));

  if (wasUnapproved && (status === 'approved' || status === 'completed')) {
    const ownerUid = String(prevData.ownerUid || '');
    const rewardEur = Math.max(0, Number(prevData.rewardEur || 0));
    const rewardPoints = Math.max(0, Number(prevData.rewardPoints || 0));
    const contributionEur = Math.max(0, Number(prevData.contributionEur || 0));
    if (ownerUid && ownerUid !== 'guest') {
      const userRef = doc(db, 'users', ownerUid);
      const userSnap = await (isClientOffline() ? getDoc(userRef) : getDocFromServer(userRef).catch(() => getDoc(userRef))).catch(() => null);
      if (userSnap?.exists()) {
        const u = userSnap.data() as Record<string, unknown>;
        const nextMerch = Array.isArray(u.merchandise) ? [...(u.merchandise as string[])] : [];
        const nextAccess = Array.isArray(u.exclusiveAccess) ? [...(u.exclusiveAccess as string[])] : [];
        const nextPasses = Array.isArray(u.eventPasses) ? [...(u.eventPasses as string[])] : [];
        const merchReward = String(prevData.merchReward || '').trim();
        const accessReward = String(prevData.accessReward || '').trim();
        const passReward = String(prevData.passReward || '').trim();
        if (merchReward && !nextMerch.includes(merchReward)) nextMerch.push(merchReward);
        if (accessReward && !nextAccess.includes(accessReward)) nextAccess.push(accessReward);
        if (passReward && !nextPasses.includes(passReward)) nextPasses.push(passReward);

        const nextBalance = Math.min(10000000, Math.max(0, Number(u.balance || 0) + rewardEur));
        const nextPoints = Math.min(100000000, Math.max(0, Number(u.points || 0) + rewardPoints));
        const nextVolCount = Math.min(10000, Math.max(0, Number(u.volunteerCount || 0) + 1));
        const nextVolEur = Math.min(10000000, Math.max(0, Number(u.volunteerTotalEur || 0) + contributionEur));
        await updateDoc(userRef, {
          ...normalizeUserPatchForUpdate(u, ownerUid),
          balance: nextBalance,
          points: nextPoints,
          volunteerCount: nextVolCount,
          volunteerTotalEur: nextVolEur,
          merchandise: nextMerch.slice(0, 100),
          exclusiveAccess: nextAccess.slice(0, 100),
          eventPasses: nextPasses.slice(0, 100),
          updatedAt: serverTimestamp(),
        }).catch(() => {});

        if (rewardEur > 0) {
          await addLedgerEntry({
            ownerUid,
            userEmail: String(u.email || prevData.memberEmail || ''),
            amount: rewardEur,
            label: `Volunteer Mission Reward: ${String(prevData.planTitle || 'Circle Mission')}`,
            kind: 'volunteer',
          }).catch(() => {});
        }
      }
    }
  }

  const fresh = await wrapFs(OperationType.GET, `volunteers/${docId}`, () => getDoc(docRef));
  return fresh.exists() ? mapVolunteerDoc(docId, fresh.data() as Record<string, unknown>) : null;
}

export async function fsSubmitVolunteerApplication(
  uid: string,
  payload: {
    memberName: string;
    memberEmail: string;
    phone: string;
    city: string;
    planId: string;
    availability: string;
    skills: string;
    notes: string;
    contributionEur?: number;
  },
  plan?: VolunteerPlan
): Promise<VolunteerApplication> {
  const numId = generateNumericId();
  const docId = `vol_${numId}`;
  const email = clampString((payload.memberEmail || '').trim().toLowerCase(), 200);
  const memberName = clampString((payload.memberName || 'Circle Volunteer').trim(), 120);
  const planId = clampString((payload.planId || plan?.id || 'community-shift').trim(), 120);
  const planTitle = clampString((plan?.title || payload.planId || 'Community Mission').trim(), 160);
  const contributionEur = Math.min(1000000, Math.max(0, Number(payload.contributionEur || 0)));
  const rewardEur = Math.min(100000, Math.max(0, Number(plan?.rewardEur ?? 50)));
  const rewardPoints = Math.min(1000000, Math.max(0, Math.round(Number(plan?.rewardPoints ?? 150))));

  const data = {
    numericId: numId,
    ownerUid: uid,
    memberEmail: email,
    memberName,
    phone: clampString(payload.phone || '', 60),
    city: clampString(payload.city || 'Paris', 120),
    planId,
    planTitle,
    charityName: clampString(plan?.charityName || 'Fondation Enfance & Musique Bern', 160),
    availability: clampString(payload.availability || '', 160),
    contributionEur,
    skills: clampString(payload.skills || '', 400),
    notes: clampString(payload.notes || '', 1000),
    status: 'pending' as const,
    adminReply: '',
    rewardEur,
    rewardPoints,
    merchReward: clampString(plan?.merchReward || '', 160),
    accessReward: clampString(plan?.accessReward || '', 160),
    passReward: clampString(plan?.passReward || '', 160),
    accessPassCode: '',
    approvedAt: '',
    readByAdmin: false,
    readByUser: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await commitWrite(OperationType.CREATE, `volunteers/${docId}`, () => setDoc(doc(db, 'volunteers', docId), data));

  const notifNum = generateNumericId();
  void commitWrite(OperationType.CREATE, `notifications/notif_${notifNum}`, () =>
    setDoc(doc(db, 'notifications', `notif_${notifNum}`), {
      numericId: notifNum,
      kind: 'volunteer',
      title: clampString(`New Volunteer Mission: ${memberName}`, 200),
      body: clampString(`${planTitle}${contributionEur > 0 ? ` · €${contributionEur}` : ''}`, 1000),
      senderEmail: email,
      senderName: memberName,
      channels: ['dashboard'],
      readByAdmin: false,
      createdAt: serverTimestamp(),
    })
  ).catch(() => {});

  docIdByNumericId.set(`volunteers:${numId}`, docId);
  return {
    id: numId,
    memberEmail: data.memberEmail,
    memberName: data.memberName,
    phone: data.phone,
    city: data.city,
    planId: data.planId,
    planTitle: data.planTitle,
    charityName: data.charityName,
    availability: data.availability,
    contributionEur: data.contributionEur,
    skills: data.skills,
    notes: data.notes,
    status: 'pending',
    adminReply: '',
    rewardEur: data.rewardEur,
    rewardPoints: data.rewardPoints,
    merchReward: data.merchReward,
    accessReward: data.accessReward,
    passReward: data.passReward,
    accessPassCode: '',
    approvedAt: '',
    readByAdmin: false,
    readByUser: true,
    createdAt: new Date().toISOString(),
  };
}

export async function fsMarkUserMessagesRead(uid: string): Promise<void> {
  const snap = await wrapFs(OperationType.LIST, 'messages', () =>
    getDocs(query(collection(db, 'messages'), where('ownerUid', '==', uid), limit(150)))
  );
  const unread = snap.docs.filter((d) => !d.data().readByUser);
  if (unread.length === 0) return;
  const batch = writeBatch(db);
  unread.forEach((d) => batch.update(d.ref, { readByUser: true }));
  await wrapFs(OperationType.UPDATE, 'messages', () => batch.commit());
}

export async function fsAdminDeleteBooking(numericId: number): Promise<void> {
  const docId = await resolveCollectionDocId('bookings', numericId);
  if (!docId) return;
  await wrapFs(OperationType.DELETE, `bookings/${docId}`, () => deleteDoc(doc(db, 'bookings', docId)));
  docIdByNumericId.delete(`bookings:${numericId}`);
}

export async function fsAdminMarkMessagesRead(): Promise<void> {
  if (!isFirebaseAdminUser()) return;
  await auth.currentUser?.getIdToken(false).catch(() => {});
  const snap = await wrapFs(OperationType.LIST, 'messages', () =>
    getDocs(query(collection(db, 'messages'), where('readByAdmin', '==', false), limit(150)))
  );
  if (snap.empty) return;
  const batch = writeBatch(db);
  snap.docs.forEach((d) => batch.update(d.ref, { readByAdmin: true }));
  try {
    await batch.commit();
  } catch (err) {
    const results = await Promise.allSettled(
      snap.docs.map((d) => updateDoc(d.ref, { readByAdmin: true }))
    );
    const anySucceeded = results.some((r) => r.status === 'fulfilled');
    if (!anySucceeded) {
      handleFirestoreError(err, OperationType.UPDATE, 'messages');
    }
  }
}

export async function fsAdminReplyMessage(
  targetEmail: string,
  targetName: string,
  replyText: string
): Promise<SupportChatMessage> {
  const email = clampString(targetEmail.trim().toLowerCase(), 200);
  let ownerUid = 'admin-desk';
  if (email) {
    const userSnap = await getDocs(
      query(collection(db, 'users'), where('email', '==', email), limit(1))
    ).catch(() => null);
    if (userSnap && !userSnap.empty) {
      ownerUid = userSnap.docs[0].id;
    }
  }
  const numId = generateNumericId();
  const docId = `msg_${numId}`;
  const data = {
    numericId: numId,
    ownerUid,
    senderEmail: email || 'management@stephaneicher-circle.com',
    senderName: clampString(targetName || 'Management Desk', 120),
    senderRole: 'admin' as const,
    message: clampString(replyText.trim(), 2000),
    readByUser: false,
    readByAdmin: true,
    createdAt: serverTimestamp(),
  };
  await wrapFs(OperationType.CREATE, `messages/${docId}`, () => setDoc(doc(db, 'messages', docId), data));
  docIdByNumericId.set(`messages:${numId}`, docId);
  return {
    id: numId,
    senderEmail: data.senderEmail,
    senderName: data.senderName,
    senderRole: 'admin',
    message: data.message,
    readByUser: false,
    readByAdmin: true,
    createdAt: new Date().toISOString(),
  };
}

export async function fsAdminSaveVolunteerPlan(plan: Partial<VolunteerPlan>): Promise<string> {
  const id = sanitizeId(plan.id || plan.title || `plan_${Date.now()}`, 'plan');
  const payload = stripUndefined({
    id,
    title: clampString(plan.title || 'Community Mission', 160),
    badge: clampString(plan.badge || 'Community Shift', 80),
    description: clampString(plan.description || '', 1000),
    charityName: clampString(plan.charityName || 'Fondation Enfance & Musique Bern', 160),
    rewardEur: Math.max(0, Number(plan.rewardEur ?? 50)),
    rewardPoints: Math.max(0, Math.round(Number(plan.rewardPoints ?? 150))),
    merchReward: clampString(plan.merchReward || '', 160),
    accessReward: clampString(plan.accessReward || '', 160),
    passReward: clampString(plan.passReward || '', 160),
    hoursLabel: clampString(plan.hoursLabel || '4 hrs', 80),
    spotsLabel: clampString(plan.spotsLabel || 'Open', 80),
  });
  await wrapFs(OperationType.WRITE, `volunteerPlans/${id}`, () =>
    setDoc(doc(db, 'volunteerPlans', id), { ...payload, updatedAt: serverTimestamp() }, { merge: true })
  );
  return id;
}

export async function fsAdminDeleteVolunteerPlan(id: string): Promise<void> {
  const safeId = sanitizeId(id);
  await wrapFs(OperationType.DELETE, `volunteerPlans/${safeId}`, () => deleteDoc(doc(db, 'volunteerPlans', safeId)));
}

export async function fsAdminSaveCharity(charity: Partial<CharityPartner>): Promise<string> {
  const id = sanitizeId(charity.id || charity.name || `charity_${Date.now()}`, 'ch');
  const payload = stripUndefined({
    id,
    name: clampString(charity.name || 'Partner Charity', 160),
    city: clampString(charity.city || 'Bern', 120),
    cause: clampString(charity.cause || 'Music & Youth', 160),
    impactStat: clampString(charity.impactStat || '', 120),
    description: clampString(charity.description || '', 1000),
    imageUrl: clampString(charity.imageUrl || '', 1000),
  });
  await wrapFs(OperationType.WRITE, `charities/${id}`, () =>
    setDoc(doc(db, 'charities', id), { ...payload, updatedAt: serverTimestamp() }, { merge: true })
  );
  return id;
}

export async function fsAdminDeleteCharity(id: string): Promise<void> {
  const safeId = sanitizeId(id);
  await wrapFs(OperationType.DELETE, `charities/${safeId}`, () => deleteDoc(doc(db, 'charities', safeId)));
}

export async function fsAdminSaveGalleryItem(item: Partial<GalleryItem> & { id?: string }): Promise<string> {
  const id = sanitizeId(item.id || `gal_${Date.now()}`, 'gal');
  const payload = stripUndefined({
    id,
    ...(typeof item.title === 'string' ? { title: clampString(item.title, 160) } : {}),
    ...(typeof item.subtitle === 'string' ? { subtitle: clampString(item.subtitle, 240) } : {}),
    ...(typeof item.year === 'string' ? { year: clampString(item.year, 32) } : {}),
    ...(typeof item.imageUrl === 'string' ? { imageUrl: clampString(item.imageUrl, 2000) } : {}),
    ...(typeof item.category === 'string' ? { category: clampString(item.category, 80) } : {}),
  });
  await wrapFs(OperationType.WRITE, `gallery/${id}`, () =>
    setDoc(doc(db, 'gallery', id), { ...payload, updatedAt: serverTimestamp() }, { merge: true })
  );
  return id;
}

export async function fsAdminDeleteGalleryItem(id: string): Promise<void> {
  const safeId = sanitizeId(id);
  await wrapFs(OperationType.DELETE, `gallery/${safeId}`, () => deleteDoc(doc(db, 'gallery', safeId)));
}

export async function fsAdminBulkDeleteGallery(ids: string[]): Promise<number> {
  const valid = ids.map((id) => sanitizeId(id)).filter(Boolean);
  if (valid.length === 0) return 0;
  const batch = writeBatch(db);
  valid.forEach((safeId) => batch.delete(doc(db, 'gallery', safeId)));
  await wrapFs(OperationType.DELETE, 'gallery', () => batch.commit());
  return valid.length;
}

export async function fsAdminSaveConfig(cfg: PlatformConfig): Promise<void> {
  await commitWrite(OperationType.WRITE, 'platform/config', () =>
    setDoc(doc(db, 'platform', 'config'), { ...stripUndefined(cfg), updatedAt: serverTimestamp() }, { merge: true })
  );
}

export async function fsAdminSaveCms(cms: CmsContent): Promise<void> {
  await commitWrite(OperationType.WRITE, 'platform/cmsContent', () =>
    setDoc(doc(db, 'platform', 'cmsContent'), { ...stripUndefined(cms), updatedAt: serverTimestamp() })
  );
}

export async function fsAdminSaveSiteMedia(slots: Partial<SiteMediaSlots>): Promise<void> {
  await commitWrite(OperationType.WRITE, 'platform/siteMedia', () =>
    setDoc(doc(db, 'platform', 'siteMedia'), { ...stripUndefined(slots), updatedAt: serverTimestamp() }, { merge: true })
  );
}

export async function fsAdminSaveTourDate(tour: Partial<TourDateItem>): Promise<void> {
  const id = sanitizeId(tour.id || `${tour.date}-${tour.city}`, 'tour');
  await commitWrite(OperationType.WRITE, `tourDates/${id}`, () =>
    setDoc(doc(db, 'tourDates', id), { ...stripUndefined(tour), id, updatedAt: serverTimestamp() }, { merge: true })
  );
}

export async function fsAdminDeleteTourDate(id: string): Promise<void> {
  const safeId = sanitizeId(id);
  await commitWrite(OperationType.DELETE, `tourDates/${safeId}`, () => deleteDoc(doc(db, 'tourDates', safeId)));
}

export async function fsAdminMarkNotificationsRead(): Promise<void> {
  if (!isFirebaseAdminUser()) return;
  await auth.currentUser?.getIdToken(false).catch(() => {});
  const snap = await wrapFs(OperationType.LIST, 'notifications', () =>
    getDocs(query(collection(db, 'notifications'), where('readByAdmin', '==', false), limit(100)))
  );
  if (snap.empty) return;
  const batch = writeBatch(db);
  snap.docs.forEach((d) => batch.update(d.ref, { readByAdmin: true }));
  try {
    await batch.commit();
  } catch (err) {
    const results = await Promise.allSettled(
      snap.docs.map((d) => updateDoc(d.ref, { readByAdmin: true }))
    );
    const anySucceeded = results.some((r) => r.status === 'fulfilled');
    if (!anySucceeded) {
      handleFirestoreError(err, OperationType.UPDATE, 'notifications');
    }
  }
}

export async function fsAdminFetchDatabaseStats(): Promise<DatabaseStats> {
  const [users, bookings, volunteers, withdrawals, messages, gallery, charities, plans, tours, ledger] =
    await Promise.all([
      getDocs(query(collection(db, 'users'), limit(500))).catch(() => null),
      getDocs(query(collection(db, 'bookings'), limit(500))).catch(() => null),
      getDocs(query(collection(db, 'volunteers'), limit(500))).catch(() => null),
      getDocs(query(collection(db, 'withdrawals'), limit(500))).catch(() => null),
      getDocs(query(collection(db, 'messages'), limit(500))).catch(() => null),
      getDocs(query(collection(db, 'gallery'), limit(200))).catch(() => null),
      getDocs(query(collection(db, 'charities'), limit(100))).catch(() => null),
      getDocs(query(collection(db, 'volunteerPlans'), limit(100))).catch(() => null),
      getDocs(query(collection(db, 'tourDates'), limit(200))).catch(() => null),
      getDocs(query(collection(db, 'ledger'), limit(30))).catch(() => null),
    ]);

  const recentLedger: BalanceLedgerEntry[] = ledger
    ? ledger.docs
        .map((d) => {
          const x = d.data() as Record<string, unknown>;
          return {
            id: Number(x.numericId) || generateNumericId(),
            userEmail: String(x.userEmail || ''),
            amount: Number(x.amount || 0),
            label: String(x.label || ''),
            kind: (x.kind as BalanceLedgerEntry['kind']) || 'adjustment',
            createdAt: toIsoString(x.createdAt),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 20)
    : [];

  return {
    dbSizeBytes: ((users?.size || 0) * 1400) + ((bookings?.size || 0) * 800) + ((messages?.size || 0) * 500),
    uploadsCount: gallery?.size || 0,
    uploadsSizeBytes: (gallery?.size || 0) * 24000,
    dbMediaCount: gallery?.size || 0,
    dbMediaBytes: (gallery?.size || 0) * 24000,
    journalMode: `Cloud Firestore (${FIREBASE_CONFIG.projectId})`,
    checkedAt: new Date().toISOString(),
    tables: [
      { table: 'users', label: 'Members', count: users?.size || 0 },
      { table: 'bookings', label: 'Bookings', count: bookings?.size || 0 },
      { table: 'volunteers', label: 'Volunteers', count: volunteers?.size || 0 },
      { table: 'withdrawals', label: 'Withdrawals', count: withdrawals?.size || 0 },
      { table: 'messages', label: 'Messages', count: messages?.size || 0 },
      { table: 'gallery', label: 'Gallery Cards', count: gallery?.size || 0 },
      { table: 'charities', label: 'Charities', count: charities?.size || 0 },
      { table: 'volunteerPlans', label: 'Volunteer Plans', count: plans?.size || 0 },
      { table: 'tourDates', label: 'Tour Dates', count: tours?.size || 0 },
      { table: 'ledger', label: 'Ledger Entries', count: ledger?.size || 0 },
    ],
    recentLedger,
  };
}

export async function fsAdminExportJson(): Promise<Record<string, unknown>> {
  const ov = await fsAdminFetchOverview();
  return {
    exportedAt: new Date().toISOString(),
    source: 'cloud-firestore',
    projectId: FIREBASE_CONFIG.projectId,
    databaseId: FIREBASE_CONFIG.firestoreDatabaseId,
    ...ov,
  };
}

export async function fsSyncShowcaseToCloud(data: {
  config: PlatformConfig;
  cmsContent: CmsContent;
  siteMedia: SiteMediaSlots;
  gallery: GalleryItem[];
  charities: CharityPartner[];
  volunteerPlans: VolunteerPlan[];
  tourDates: TourDateItem[];
}): Promise<number> {
  if (!isFirebaseAdminUser()) {
    throw new Error('Sign in with your verified Google Admin account to sync to Cloud Firestore.');
  }
  const batch = writeBatch(db);
  batch.set(doc(db, 'platform', 'config'), { ...stripUndefined(data.config), updatedAt: serverTimestamp() }, { merge: true });
  batch.set(doc(db, 'platform', 'cmsContent'), { ...stripUndefined(data.cmsContent), updatedAt: serverTimestamp() }, { merge: true });
  batch.set(doc(db, 'platform', 'siteMedia'), { ...stripUndefined(data.siteMedia), updatedAt: serverTimestamp() }, { merge: true });
  let count = 3;
  for (const g of data.gallery.slice(0, 50)) {
    const id = sanitizeId(g.id, 'gal');
    batch.set(doc(db, 'gallery', id), { ...stripUndefined(g), id, updatedAt: serverTimestamp() }, { merge: true });
    count++;
  }
  for (const c of data.charities.slice(0, 30)) {
    const id = sanitizeId(c.id, 'ch');
    batch.set(doc(db, 'charities', id), { ...stripUndefined(c), id, updatedAt: serverTimestamp() }, { merge: true });
    count++;
  }
  for (const vp of data.volunteerPlans.slice(0, 30)) {
    const id = sanitizeId(vp.id, 'vp');
    batch.set(doc(db, 'volunteerPlans', id), { ...stripUndefined(vp), id, updatedAt: serverTimestamp() }, { merge: true });
    count++;
  }
  for (const td of data.tourDates.slice(0, 40)) {
    const id = sanitizeId(td.id, 'td');
    batch.set(doc(db, 'tourDates', id), { ...stripUndefined(td), id, updatedAt: serverTimestamp() }, { merge: true });
    count++;
  }
  await wrapFs(OperationType.WRITE, 'platform/showcase-batch', () => batch.commit());
  return count;
}
