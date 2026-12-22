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
  doc,
  getDoc,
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
let activeRegistrationUid: string | null = null;
export function isRegistrationInFlight(uid: string | undefined): boolean {
  return Boolean(uid && activeRegistrationUid === uid);
}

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

export function clearCachedMember(uid: string): void {
  try {
    localStorage.removeItem(`${CACHE_MEMBER_KEY_PREFIX}${uid}`);
  } catch {
    // ignore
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
  }
): Promise<SiteUser> {
  const uid = fbUser.uid;
  const userRef = doc(db, 'users', uid);

  try {
    const existingSnap = await getDoc(userRef);
    if (existingSnap.exists()) {
      return mapUserDoc(uid, existingSnap.data() as Record<string, unknown>);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }

  const numericId = generateNumericId();
  const displayName = clampString(
    overrides?.name || fbUser.displayName || fbUser.email?.split('@')[0] || 'Circle Member',
    120
  );
  const email = clampString((fbUser.email || '').toLowerCase(), 200);
  const city = clampString(overrides?.city || '', 120);
  const preferredLang: Lang = overrides?.lang || 'en';
  const preferredCurrency: DisplayCurrency = overrides?.currency || 'EUR';
  const memberCode = generateMemberCode(displayName, numericId);

  const payload = {
    uid,
    numericId,
    name: displayName || 'Circle Member',
    email: email || 'member@stephaneicher.circle',
    city,
    preferredLang,
    preferredCurrency,
    approved: false,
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
    await setDoc(userRef, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
  }

  // Split-collection private info & clicker state (best-effort atomic follow-ups)
  try {
    await setDoc(doc(db, 'users', uid, 'private', 'info'), {
      uid,
      email: payload.email,
      phone: '',
      provider: clampString(
        overrides?.provider || fbUser.providerData?.[0]?.providerId || 'password',
        40
      ),
      emailVerified: Boolean(fbUser.emailVerified),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Do not fail profile creation if secondary private doc retries later
  }

  try {
    await setDoc(doc(db, 'users', uid, 'clicker', 'state'), {
      uid,
      clicks: 0,
      earnedToday: 0,
      nextReset: 0,
      unlockedMilestones: [],
      updatedAt: serverTimestamp(),
    });
  } catch {
    // ignore
  }

  // Alert Management Desk about the new registration
  try {
    const notifNum = generateNumericId();
    await setDoc(doc(db, 'notifications', `notif_${notifNum}`), {
      numericId: notifNum,
      kind: 'member',
      title: `New Member Registered: ${payload.name}`,
      body: `${payload.email}${city ? ` · ${city}` : ''} is awaiting approval.`,
      senderEmail: payload.email,
      senderName: payload.name,
      channels: ['dashboard'],
      readByAdmin: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // ignore notification failure
  }

  const mapped: SiteUser = {
    id: numericId,
    name: payload.name,
    email: payload.email,
    approved: false,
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
}

// ─── Friendly Firebase Auth Error Formatter ────────────────────────────────
export function formatAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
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
}): Promise<{ user: SiteUser; fbUser: User }> {
  const cred = await createUserWithEmailAndPassword(auth, payload.email.trim(), payload.password);
  activeRegistrationUid = cred.user.uid;
  try {
    await updateProfile(cred.user, { displayName: clampString(payload.name, 120) });
  } catch {
    // non-fatal
  }
  try {
    const user = await fsEnsureUserProfile(cred.user, {
      name: payload.name,
      city: payload.city,
      lang: payload.lang,
      currency: payload.currency,
      provider: 'password',
    });
    // Send verification email quietly (best-effort)
    void sendEmailVerification(cred.user).catch(() => {});
    return { user, fbUser: cred.user };
  } finally {
    activeRegistrationUid = null;
  }
}

export async function fsLoginEmailMember(
  email: string,
  password: string
): Promise<{ user: SiteUser; fbUser: User }> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  const user = await fsEnsureUserProfile(cred.user, { provider: 'password' });
  return { user, fbUser: cred.user };
}

export async function fsSignInWithGoogle(
  lang: Lang = 'en',
  currency: DisplayCurrency = 'EUR'
): Promise<{ user: SiteUser; fbUser: User; isAdmin: boolean }> {
  const cred = await signInWithPopup(auth, googleProvider);
  const user = await fsEnsureUserProfile(cred.user, {
    name: cred.user.displayName || undefined,
    lang,
    currency,
    provider: 'google.com',
  });
  return { user, fbUser: cred.user, isAdmin: isFirebaseAdminUser() };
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
    const userSnap = await getDoc(doc(db, 'users', uid));
    if (userSnap.exists()) {
      user = mapUserDoc(uid, userSnap.data() as Record<string, unknown>);
    } else if (auth.currentUser?.uid === uid) {
      // Auto-provision missing profile ONCE directly without recursing!
      user = await fsEnsureUserProfile(auth.currentUser);
    } else {
      throw new Error('Member profile not found in Cloud Firestore.');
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
  const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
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

  try {
    await updateDoc(userRef, patch);
    if (patch.name && auth.currentUser?.uid === uid) {
      void updateProfile(auth.currentUser, { displayName: String(patch.name) }).catch(() => {});
    }
    const fresh = await getDoc(userRef);
    return mapUserDoc(uid, fresh.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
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
  await setDoc(doc(db, 'ledger', `led_${numId}`), {
    numericId: numId,
    ownerUid: params.ownerUid,
    userEmail: clampString(params.userEmail.toLowerCase(), 200),
    amount: Number(params.amount),
    label: clampString(params.label, 200),
    kind: params.kind,
    createdAt: serverTimestamp(),
  });
}

export async function fsPostDailyCheckIn(uid: string, user: SiteUser, config: PlatformConfig) {
  const today = todayKeyUtc();
  if (user.lastCheckInDate === today) {
    throw new Error('Daily check-in already claimed today.');
  }
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const nextStreak = user.lastCheckInDate === yesterday ? (user.checkInStreak || 0) + 1 : 1;
  const milestoneHit = nextStreak > 0 && nextStreak % 7 === 0;
  const earnedEur = config.dailyCheckInEur ?? 50;
  const milestoneBonusEur = milestoneHit ? (config.streak7BonusEur ?? 250) : 0;
  const earnedPoints = 50 + (milestoneHit ? (config.streak7BonusPoints ?? 500) : 0);
  const nextBalance = user.balance + earnedEur + milestoneBonusEur;
  const nextXp = (user.xp || 0) + 80;
  const nextLevel = Math.max(1, Math.floor(nextXp / 500) + 1);
  const justUnlockedElite = !user.eliteUnlocked && nextBalance >= (config.minWithdrawalEur || 10000);
  const badges = new Set(user.badges || []);
  let unlockedBadge: string | null = null;
  if (nextStreak === 7 && !badges.has('7-Day Streak')) {
    badges.add('7-Day Streak');
    unlockedBadge = '7-Day Streak';
  }
  const userRef = doc(db, 'users', uid);
  await updateDoc(userRef, {
    balance: nextBalance,
    points: user.points + earnedPoints,
    checkInStreak: nextStreak,
    lastCheckInDate: today,
    totalCheckIns: (user.totalCheckIns || 0) + 1,
    xp: nextXp,
    level: nextLevel,
    badges: Array.from(badges),
    ...(justUnlockedElite ? { eliteUnlocked: true, eliteTier: 'Circle Elite' } : {}),
    updatedAt: serverTimestamp(),
  });
  await addLedgerEntry({
    ownerUid: uid,
    userEmail: user.email,
    amount: earnedEur + milestoneBonusEur,
    label: milestoneHit ? `7-Day Streak Check-In Bonus` : `Daily Check-In (Day ${nextStreak})`,
    kind: 'checkin',
  });
  const updatedSnap = await getDoc(userRef);
  const updatedUser = mapUserDoc(uid, updatedSnap.data() as Record<string, unknown>);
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
  const safeEur = Math.max(0, Math.min(earnedEur, 500));
  const safePts = Math.max(0, Math.min(pointsEarned, 500));
  const nextBalance = user.balance + safeEur;
  const justUnlockedElite = !user.eliteUnlocked && nextBalance >= (config.minWithdrawalEur || 10000);
  const nextClicker: ClickerData = {
    clicks: clicker.clicks + 1,
    earnedToday: clicker.earnedToday + safeEur,
    nextReset: clicker.nextReset || Date.now() + 86400000,
    unlockedMilestones: clicker.unlockedMilestones,
  };
  await Promise.all([
    updateDoc(doc(db, 'users', uid), {
      balance: nextBalance,
      points: user.points + safePts,
      xp: (user.xp || 0) + 5,
      level: Math.max(1, Math.floor(((user.xp || 0) + 5) / 500) + 1),
      ...(justUnlockedElite ? { eliteUnlocked: true, eliteTier: 'Circle Elite' } : {}),
      updatedAt: serverTimestamp(),
    }),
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
    ),
  ]);
  const updatedSnap = await getDoc(doc(db, 'users', uid));
  return {
    user: mapUserDoc(uid, updatedSnap.data() as Record<string, unknown>),
    clicker: nextClicker,
    newlyUnlocked: [] as { threshold: number; bonusEur: number }[],
    justUnlockedElite,
  };
}

export async function fsPostConvertPoints(
  uid: string,
  user: SiteUser,
  points: number,
  config: PlatformConfig
) {
  const rate = config.pointsPerEuroRate || 10;
  const ptsToSpend = Math.min(Math.max(0, Math.floor(points)), user.points);
  const eurGain = Math.floor(ptsToSpend / rate);
  if (eurGain <= 0) throw new Error('Not enough points to convert yet.');
  const spent = eurGain * rate;
  const nextBalance = user.balance + eurGain;
  const justUnlockedElite = !user.eliteUnlocked && nextBalance >= (config.minWithdrawalEur || 10000);
  await updateDoc(doc(db, 'users', uid), {
    balance: nextBalance,
    points: Math.max(0, user.points - spent),
    ...(justUnlockedElite ? { eliteUnlocked: true, eliteTier: 'Circle Elite' } : {}),
    updatedAt: serverTimestamp(),
  });
  await addLedgerEntry({
    ownerUid: uid,
    userEmail: user.email,
    amount: eurGain,
    label: `Converted ${spent} PTS`,
    kind: 'conversion',
  });
  const fresh = await getDoc(doc(db, 'users', uid));
  return {
    user: mapUserDoc(uid, fresh.data() as Record<string, unknown>),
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
  const numId = generateNumericId();
  const refStr = clampString(payload.accountRef, 80);
  const maskedRef =
    refStr.length > 4 ? `•••• ${refStr.slice(-4)}` : refStr || '••••';
  await setDoc(doc(db, 'payoutMethods', `pm_${numId}`), {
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
    isDefault: Boolean(payload.isDefault),
    createdAt: serverTimestamp(),
  });
  const snap = await getDocs(query(collection(db, 'payoutMethods'), where('ownerUid', '==', uid), limit(50)));
  return snap.docs
    .map((d) => mapPayoutMethodDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

export async function fsSetDefaultPayoutMethod(uid: string, numericId: number): Promise<SavedPayoutMethod[]> {
  const snap = await getDocs(query(collection(db, 'payoutMethods'), where('ownerUid', '==', uid), limit(50)));
  const batch = writeBatch(db);
  snap.docs.forEach((d) => {
    const isTarget = Number(d.data().numericId) === numericId;
    batch.update(d.ref, { isDefault: isTarget });
  });
  await batch.commit();
  const refreshed = await getDocs(query(collection(db, 'payoutMethods'), where('ownerUid', '==', uid), limit(50)));
  return refreshed.docs
    .map((d) => mapPayoutMethodDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

export async function fsDeletePayoutMethod(uid: string, numericId: number): Promise<SavedPayoutMethod[]> {
  const docId = docIdByNumericId.get(`payoutMethods:${numericId}`);
  if (docId) {
    await deleteDoc(doc(db, 'payoutMethods', docId));
  } else {
    const snap = await getDocs(
      query(collection(db, 'payoutMethods'), where('ownerUid', '==', uid), where('numericId', '==', numericId), limit(1))
    );
    if (!snap.empty) await deleteDoc(snap.docs[0].ref);
  }
  const refreshed = await getDocs(query(collection(db, 'payoutMethods'), where('ownerUid', '==', uid), limit(50)));
  return refreshed.docs
    .map((d) => mapPayoutMethodDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

export async function fsSubmitWithdrawal(
  uid: string,
  user: SiteUser,
  payload: { amountEur: number; method: string; destination: string }
): Promise<{ user: SiteUser }> {
  if (payload.amountEur <= 0 || payload.amountEur > user.balance) {
    throw new Error('Withdrawal amount exceeds your available balance.');
  }
  const numId = generateNumericId();
  await setDoc(doc(db, 'withdrawals', `wd_${numId}`), {
    numericId: numId,
    ownerUid: uid,
    userEmail: user.email.toLowerCase(),
    userName: user.name,
    amountEur: Number(payload.amountEur),
    method: clampString(payload.method, 80),
    destination: clampString(payload.destination, 200),
    status: 'pending',
    adminNote: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await updateDoc(doc(db, 'users', uid), {
    balance: Math.max(0, user.balance - payload.amountEur),
    updatedAt: serverTimestamp(),
  });
  await addLedgerEntry({
    ownerUid: uid,
    userEmail: user.email,
    amount: -payload.amountEur,
    label: `Withdrawal Request (${payload.method})`,
    kind: 'withdrawal',
  });
  const notifNum = generateNumericId();
  await setDoc(doc(db, 'notifications', `notif_${notifNum}`), {
    numericId: notifNum,
    kind: 'withdrawal',
    title: `Withdrawal Request: €${payload.amountEur.toLocaleString('en-US')}`,
    body: `${user.name} (${user.email}) requested payout via ${payload.method}.`,
    senderEmail: user.email,
    senderName: user.name,
    channels: ['dashboard'],
    readByAdmin: false,
    createdAt: serverTimestamp(),
  }).catch(() => {});
  const fresh = await getDoc(doc(db, 'users', uid));
  return { user: mapUserDoc(uid, fresh.data() as Record<string, unknown>) };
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
  await setDoc(doc(db, 'bookings', `bk_${numId}`), {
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
  });
  const notifNum = generateNumericId();
  await setDoc(doc(db, 'notifications', `notif_${notifNum}`), {
    numericId: notifNum,
    kind: 'booking',
    title: `New Booking: ${venue}`,
    body: `${user.name} · ${date} · ${tier}`,
    senderEmail: user.email,
    senderName: user.name,
    channels: ['dashboard'],
    readByAdmin: false,
    createdAt: serverTimestamp(),
  }).catch(() => {});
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
  await setDoc(docRef, data);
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
  const snap = await getDocs(
    query(collection(db, 'users'), where('numericId', '==', numericId), limit(1))
  );
  if (snap.empty) return null;
  const uid = snap.docs[0].id;
  uidByNumericId.set(numericId, uid);
  return uid;
}

async function resolveCollectionDocId(col: string, numericId: number): Promise<string | null> {
  const cached = docIdByNumericId.get(`${col}:${numericId}`);
  if (cached) return cached;
  const snap = await getDocs(query(collection(db, col), where('numericId', '==', numericId), limit(1)));
  if (snap.empty) return null;
  docIdByNumericId.set(`${col}:${numericId}`, snap.docs[0].id);
  return snap.docs[0].id;
}

// ─── Admin Cloud Firestore Operations ──────────────────────────────────────
export async function fsAdminFetchOverview() {
  if (!isFirebaseAdminUser()) {
    throw new Error('Verified Google Admin session required for Cloud Firestore management.');
  }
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
    getDocs(query(collection(db, 'users'), limit(300))),
    getDocs(query(collection(db, 'bookings'), limit(300))),
    getDocs(query(collection(db, 'volunteers'), limit(300))),
    getDocs(query(collection(db, 'withdrawals'), limit(300))),
    getDocs(query(collection(db, 'messages'), limit(300))),
    getDocs(query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(100))).catch(() =>
      getDocs(query(collection(db, 'notifications'), limit(100)))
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

  return {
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
}

export async function fsAdminFetchUserDetails(numericId: number): Promise<AdminUserDetails> {
  const uid = await resolveUserUid(numericId);
  if (!uid) throw new Error('Member not found in Cloud Firestore.');
  const [userSnap, pmSnap, wdSnap, bkSnap, ledSnap, volSnap] = await Promise.all([
    getDoc(doc(db, 'users', uid)),
    getDocs(query(collection(db, 'payoutMethods'), where('ownerUid', '==', uid), limit(50))),
    getDocs(query(collection(db, 'withdrawals'), where('ownerUid', '==', uid), limit(100))),
    getDocs(query(collection(db, 'bookings'), where('ownerUid', '==', uid), limit(100))),
    getDocs(query(collection(db, 'ledger'), where('ownerUid', '==', uid), limit(100))),
    getDocs(query(collection(db, 'volunteers'), where('ownerUid', '==', uid), limit(100))),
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
  const secondary = getSecondaryAuth();
  let newUid = '';
  try {
    const cred = await createUserWithEmailAndPassword(secondary, payload.email.trim(), payload.password);
    newUid = cred.user.uid;
    await updateProfile(cred.user, { displayName: clampString(payload.name, 120) }).catch(() => {});
  } finally {
    await signOut(secondary).catch(() => {});
  }

  const numericId = generateNumericId();
  const memberCode = generateMemberCode(payload.name, numericId);
  const email = clampString(payload.email.trim().toLowerCase(), 200);
  const name = clampString(payload.name, 120);
  const city = clampString(payload.city, 120);
  const bonus = Math.max(0, Number(welcomeBonusAmount || 500));

  await setDoc(doc(db, 'users', newUid), {
    uid: newUid,
    numericId,
    name,
    email,
    city,
    preferredLang: payload.lang || 'en',
    preferredCurrency: payload.currency || 'EUR',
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
  });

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
    preferredLang: payload.lang || 'en',
    preferredCurrency: payload.currency || 'EUR',
    city,
    createdAt: new Date().toISOString(),
    memberCode,
  };
}

export async function fsAdminApproveUser(numericId: number, welcomeBonusAmount: number): Promise<{ user: SiteUser; credited: number }> {
  const uid = await resolveUserUid(numericId);
  if (!uid) throw new Error('Member not found in Cloud Firestore.');
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  if (!snap.exists()) throw new Error('Member profile missing.');
  const data = snap.data() as Record<string, unknown>;
  const alreadyCredited = Boolean(data.bonusCredited);
  const credited = alreadyCredited ? 0 : Math.max(0, Number(welcomeBonusAmount || 500));
  const nextBalance = Number(data.balance || 0) + credited;
  await updateDoc(userRef, {
    approved: true,
    bonusCredited: true,
    balance: nextBalance,
    updatedAt: serverTimestamp(),
  });
  if (credited > 0) {
    await addLedgerEntry({
      ownerUid: uid,
      userEmail: String(data.email || ''),
      amount: credited,
      label: 'Welcome Deposit Upon Approval',
      kind: 'bonus',
    }).catch(() => {});
  }
  const fresh = await getDoc(userRef);
  return { user: mapUserDoc(uid, fresh.data() as Record<string, unknown>), credited };
}

export async function fsAdminUpdateUser(numericId: number, updates: Partial<SiteUser>): Promise<SiteUser> {
  const uid = await resolveUserUid(numericId);
  if (!uid) throw new Error('Member not found in Cloud Firestore.');
  const userRef = doc(db, 'users', uid);
  const allowed: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof updates.name === 'string') allowed.name = clampString(updates.name, 120);
  if (typeof updates.city === 'string') allowed.city = clampString(updates.city, 120);
  if (updates.preferredLang) allowed.preferredLang = updates.preferredLang;
  if (updates.preferredCurrency) allowed.preferredCurrency = updates.preferredCurrency;
  if (typeof updates.approved === 'boolean') allowed.approved = updates.approved;
  if (typeof updates.bonusCredited === 'boolean') allowed.bonusCredited = updates.bonusCredited;
  if (typeof updates.balance === 'number') allowed.balance = Math.max(0, updates.balance);
  if (typeof updates.points === 'number') allowed.points = Math.max(0, updates.points);
  if (Array.isArray(updates.merchandise)) allowed.merchandise = updates.merchandise.slice(0, 100);
  if (Array.isArray(updates.exclusiveAccess)) allowed.exclusiveAccess = updates.exclusiveAccess.slice(0, 100);
  if (Array.isArray(updates.eventPasses)) allowed.eventPasses = updates.eventPasses.slice(0, 100);
  if (Array.isArray(updates.badges)) allowed.badges = updates.badges.slice(0, 60);
  if (typeof updates.eliteUnlocked === 'boolean') allowed.eliteUnlocked = updates.eliteUnlocked;
  if (typeof updates.eliteTier === 'string') allowed.eliteTier = clampString(updates.eliteTier, 64);
  if (typeof updates.earningMultiplier === 'number') allowed.earningMultiplier = Math.max(1, Math.min(20, updates.earningMultiplier));
  if (typeof updates.personalDailyCap === 'number') allowed.personalDailyCap = Math.max(0, updates.personalDailyCap);
  await updateDoc(userRef, allowed);
  const fresh = await getDoc(userRef);
  return mapUserDoc(uid, fresh.data() as Record<string, unknown>);
}

export async function fsAdminAdjustBalance(numericId: number, delta: number): Promise<SiteUser> {
  const uid = await resolveUserUid(numericId);
  if (!uid) throw new Error('Member not found in Cloud Firestore.');
  const userRef = doc(db, 'users', uid);
  const snap = await getDoc(userRef);
  if (!snap.exists()) throw new Error('Member not found.');
  const cur = snap.data() as Record<string, unknown>;
  const nextBal = Math.max(0, Number(cur.balance || 0) + delta);
  await updateDoc(userRef, { balance: nextBal, updatedAt: serverTimestamp() });
  await addLedgerEntry({
    ownerUid: uid,
    userEmail: String(cur.email || ''),
    amount: delta,
    label: delta >= 0 ? 'Management Desk Credit' : 'Management Desk Adjustment',
    kind: 'adjustment',
  }).catch(() => {});
  const fresh = await getDoc(userRef);
  return mapUserDoc(uid, fresh.data() as Record<string, unknown>);
}

export async function fsAdminDeleteUser(numericId: number): Promise<void> {
  const uid = await resolveUserUid(numericId);
  if (!uid) return;
  await deleteDoc(doc(db, 'users', uid));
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
  await updateDoc(doc(db, 'bookings', docId), patch);
  const fresh = await getDoc(doc(db, 'bookings', docId));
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
  await updateDoc(doc(db, 'withdrawals', docId), {
    status,
    adminNote: clampString(adminNote, 500),
    updatedAt: serverTimestamp(),
  });
}

export async function fsAdminUpdateVolunteerApp(numericId: number, status: VolunteerStatus, adminReply: string) {
  const docId = await resolveCollectionDocId('volunteers', numericId);
  if (!docId) return null;
  const patch: Record<string, unknown> = {
    status,
    adminReply: clampString(adminReply, 1000),
    readByAdmin: true,
    updatedAt: serverTimestamp(),
  };
  if (status === 'approved' || status === 'completed') {
    patch.accessPassCode = `VOL-${String(numericId).slice(-6)}`;
    patch.approvedAt = new Date().toISOString();
  }
  await updateDoc(doc(db, 'volunteers', docId), patch);
  const fresh = await getDoc(doc(db, 'volunteers', docId));
  return fresh.exists() ? mapVolunteerDoc(docId, fresh.data() as Record<string, unknown>) : null;
}

export async function fsAdminSaveConfig(cfg: PlatformConfig): Promise<void> {
  await setDoc(doc(db, 'platform', 'config'), { ...cfg, updatedAt: serverTimestamp() }, { merge: true });
}

export async function fsAdminSaveCms(cms: CmsContent): Promise<void> {
  await setDoc(doc(db, 'platform', 'cmsContent'), { ...cms, updatedAt: serverTimestamp() });
}

export async function fsAdminSaveSiteMedia(slots: Partial<SiteMediaSlots>): Promise<void> {
  await setDoc(doc(db, 'platform', 'siteMedia'), { ...slots, updatedAt: serverTimestamp() }, { merge: true });
}

export async function fsAdminSaveTourDate(tour: Partial<TourDateItem>): Promise<void> {
  const id = sanitizeId(tour.id || `${tour.date}-${tour.city}`, 'tour');
  await setDoc(doc(db, 'tourDates', id), { ...tour, id, updatedAt: serverTimestamp() }, { merge: true });
}

export async function fsAdminDeleteTourDate(id: string): Promise<void> {
  await deleteDoc(doc(db, 'tourDates', sanitizeId(id)));
}

export async function fsAdminMarkNotificationsRead(): Promise<void> {
  const snap = await getDocs(query(collection(db, 'notifications'), where('readByAdmin', '==', false), limit(100)));
  if (snap.empty) return;
  const batch = writeBatch(db);
  snap.docs.forEach((d) => batch.update(d.ref, { readByAdmin: true }));
  await batch.commit();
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
  batch.set(doc(db, 'platform', 'config'), { ...data.config, updatedAt: serverTimestamp() }, { merge: true });
  batch.set(doc(db, 'platform', 'cmsContent'), { ...data.cmsContent, updatedAt: serverTimestamp() }, { merge: true });
  batch.set(doc(db, 'platform', 'siteMedia'), { ...data.siteMedia, updatedAt: serverTimestamp() }, { merge: true });
  let count = 3;
  for (const g of data.gallery.slice(0, 50)) {
    const id = sanitizeId(g.id, 'gal');
    batch.set(doc(db, 'gallery', id), { ...g, id, updatedAt: serverTimestamp() }, { merge: true });
    count++;
  }
  for (const c of data.charities.slice(0, 30)) {
    const id = sanitizeId(c.id, 'ch');
    batch.set(doc(db, 'charities', id), { ...c, id, updatedAt: serverTimestamp() }, { merge: true });
    count++;
  }
  for (const vp of data.volunteerPlans.slice(0, 30)) {
    const id = sanitizeId(vp.id, 'vp');
    batch.set(doc(db, 'volunteerPlans', id), { ...vp, id, updatedAt: serverTimestamp() }, { merge: true });
    count++;
  }
  for (const td of data.tourDates.slice(0, 40)) {
    const id = sanitizeId(td.id, 'td');
    batch.set(doc(db, 'tourDates', id), { ...td, id, updatedAt: serverTimestamp() }, { merge: true });
    count++;
  }
  await batch.commit();
  return count;
}
