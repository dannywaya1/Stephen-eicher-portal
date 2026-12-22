import {
  AdminAccountInfo,
  AdminNotification,
  AdminUserDetails,
  BalanceLedgerEntry,
  BookingStatus,
  BootstrapPublicData,
  CharityPartner,
  ClickerData,
  CmsContent,
  DailyCheckInStatus,
  DatabaseStats,
  GalleryItem,
  NotificationDispatchSummary,
  PayoutMethodKind,
  PlatformConfig,
  SavedPayoutMethod,
  SiteBooking,
  SiteMediaSlots,
  SiteUser,
  SupportChatMessage,
  TourDateItem,
  UploadedMediaAsset,
  VolunteerApplication,
  VolunteerLeaderboardEntry,
  VolunteerPlan,
  VolunteerStatus,
  WebhookLogEntry,
  WithdrawalRequest,
  WithdrawalStatus,
} from '../types';

function readOfflineCache<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeOfflineCache<T>(key: string, data: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // ignore quota errors
  }
}

async function jsonFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timeoutId =
    typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 14000)
      : null;

  try {
    const res = await fetch(url, {
      ...options,
      signal: options.signal || controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    const rawText = await res.text();
    let data = {} as { error?: string } & T;
    if (rawText) {
      try {
        data = JSON.parse(rawText) as { error?: string } & T;
      } catch {
        throw new Error(`API unavailable or returned non-JSON response (HTTP ${res.status}).`);
      }
    }
    if (!res.ok) {
      const apiErr = new Error(data.error || `Request failed (${res.status})`) as Error & {
        status?: number;
      };
      apiErr.status = res.status;
      throw apiErr;
    }
    return data;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out. Saved data remains available.');
    }
    throw err;
  } finally {
    if (timeoutId !== null) window.clearTimeout(timeoutId);
  }
}

export async function fetchBootstrap(): Promise<BootstrapPublicData> {
  try {
    const fresh = await jsonFetch<BootstrapPublicData>('/api/bootstrap');
    writeOfflineCache('se_cache_bootstrap_v1', fresh);
    return fresh;
  } catch (err) {
    const cached = readOfflineCache<BootstrapPublicData>('se_cache_bootstrap_v1');
    if (cached) return cached;
    throw err;
  }
}

export async function registerMember(payload: {
  name: string;
  email: string;
  password: string;
  city: string;
  lang: string;
  currency: string;
}): Promise<{ user: SiteUser; token: string | null }> {
  return jsonFetch('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function loginMember(
  email: string,
  password: string
): Promise<{ user: SiteUser; token: string }> {
  return jsonFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export async function requestPasswordReset(
  email: string
): Promise<{ ok: boolean; message: string }> {
  return jsonFetch('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function confirmPasswordReset(payload: {
  email: string;
  code: string;
  newPassword: string;
}): Promise<{ ok: boolean; message: string }> {
  return jsonFetch('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchMemberState(token: string): Promise<{
  user: SiteUser;
  bookings: SiteBooking[];
  ledger: BalanceLedgerEntry[];
  clicker: ClickerData;
  volunteerApplications: VolunteerApplication[];
  messages: SupportChatMessage[];
  withdrawals: WithdrawalRequest[];
  payoutMethods: SavedPayoutMethod[];
  checkIn: DailyCheckInStatus;
}> {
  const cacheKey = `se_cache_member_${token.slice(0, 12)}`;
  try {
    const fresh = await jsonFetch<{
      user: SiteUser;
      bookings: SiteBooking[];
      ledger: BalanceLedgerEntry[];
      clicker: ClickerData;
      volunteerApplications: VolunteerApplication[];
      messages: SupportChatMessage[];
      withdrawals: WithdrawalRequest[];
      payoutMethods: SavedPayoutMethod[];
      checkIn: DailyCheckInStatus;
    }>('/api/member/state', {
      headers: { Authorization: `Bearer ${token}` },
    });
    writeOfflineCache(cacheKey, fresh);
    return fresh;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    const isAuthFailure = msg.includes('401') || msg.toLowerCase().includes('expired') || msg.toLowerCase().includes('unauthorized');
    if (!isAuthFailure) {
      const cached = readOfflineCache<{
        user: SiteUser;
        bookings: SiteBooking[];
        ledger: BalanceLedgerEntry[];
        clicker: ClickerData;
        volunteerApplications: VolunteerApplication[];
        messages: SupportChatMessage[];
        withdrawals: WithdrawalRequest[];
        payoutMethods: SavedPayoutMethod[];
        checkIn: DailyCheckInStatus;
      }>(cacheKey);
      if (cached) return cached;
    }
    throw err;
  }
}

export async function postDailyCheckIn(token: string): Promise<{
  user: SiteUser;
  checkIn: DailyCheckInStatus;
  earnedEur: number;
  earnedPoints: number;
  milestoneHit: boolean;
  milestoneBonusEur: number;
  unlockedBadge: string | null;
  justUnlockedElite?: boolean;
}> {
  return jsonFetch('/api/member/checkin', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function postClickerTap(
  token: string,
  earnedEur: number,
  pointsEarned: number
): Promise<{
  user: SiteUser;
  clicker: ClickerData;
  newlyUnlocked: { threshold: number; bonusEur: number }[];
  justUnlockedElite?: boolean;
}> {
  return jsonFetch('/api/member/clicker/tap', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ earnedEur, pointsEarned }),
  });
}

export async function postPurchaseBooster(
  token: string,
  costPoints: number,
  kind: 'crate' | 'surge',
  crateEur = 100
): Promise<{ user: SiteUser; clicker: ClickerData; crateGain: number }> {
  return jsonFetch('/api/member/booster', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ costPoints, kind, crateEur }),
  });
}

export async function postArcadePoints(
  token: string,
  pointsEarned: number,
  clicks = 1
): Promise<{ user: SiteUser; clicker: ClickerData }> {
  return jsonFetch('/api/member/clicker/points', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ pointsEarned, clicks }),
  });
}

export async function postConvertPoints(
  token: string,
  points: number
): Promise<{
  user: SiteUser;
  convertedPoints: number;
  eurGain: number;
  justUnlockedElite?: boolean;
}> {
  return jsonFetch('/api/member/points/convert', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({ points }),
  });
}

export async function submitWithdrawalRequest(
  token: string,
  payload: { amountEur: number; method: string; destination: string }
): Promise<{ withdrawal: WithdrawalRequest; user: SiteUser }> {
  return jsonFetch('/api/member/withdrawals', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
}

export async function savePayoutMethod(
  token: string,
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
): Promise<{ payoutMethod: SavedPayoutMethod; payoutMethods: SavedPayoutMethod[] }> {
  return jsonFetch('/api/member/payout-methods', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
}

export async function setDefaultPayoutMethod(
  token: string,
  id: number
): Promise<{ payoutMethods: SavedPayoutMethod[] }> {
  return jsonFetch(`/api/member/payout-methods/${id}/default`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function deletePayoutMethod(
  token: string,
  id: number
): Promise<{ payoutMethods: SavedPayoutMethod[] }> {
  return jsonFetch(`/api/member/payout-methods/${id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function createMemberBooking(
  token: string,
  date: string,
  venue: string,
  tier: string,
  extras?: { quantity?: number; priceEur?: number; paymentReference?: string }
): Promise<{ booking: SiteBooking }> {
  return jsonFetch('/api/member/bookings', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      date,
      venue,
      tier,
      quantity: extras?.quantity ?? 1,
      priceEur: extras?.priceEur ?? 0,
      paymentReference: extras?.paymentReference ?? '',
    }),
  });
}

export async function submitVolunteerApplication(
  token: string | null,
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
  }
): Promise<{
  application: VolunteerApplication;
  updatedUser: SiteUser | null;
  notificationChannels?: NotificationDispatchSummary;
}> {
  return jsonFetch('/api/volunteers/apply', {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: JSON.stringify(payload),
  });
}

export async function fetchVolunteerLeaderboard(): Promise<{
  volunteerLeaderboard: VolunteerLeaderboardEntry[];
  communityImpact: BootstrapPublicData['communityImpact'];
}> {
  return jsonFetch('/api/volunteers/leaderboard');
}

export async function fetchMessageThread(email: string): Promise<{ messages: SupportChatMessage[] }> {
  return jsonFetch(`/api/messages/thread?email=${encodeURIComponent(email)}`);
}

export async function sendSupportMessage(payload: {
  senderName: string;
  senderEmail: string;
  senderRole: 'user' | 'assistant';
  message: string;
  readByUser?: boolean;
}): Promise<{ message: SupportChatMessage; notificationChannels?: NotificationDispatchSummary }> {
  return jsonFetch('/api/messages/send', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function markUserThreadRead(email: string): Promise<void> {
  await jsonFetch('/api/messages/mark-user-read', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

// Admin API calls
export async function fetchAdminOverview(adminToken: string): Promise<{
  users: SiteUser[];
  bookings: SiteBooking[];
  volunteers: VolunteerApplication[];
  messages: SupportChatMessage[];
  charities: CharityPartner[];
  volunteerPlans: VolunteerPlan[];
  gallery: GalleryItem[];
  siteMedia: SiteMediaSlots;
  withdrawals: WithdrawalRequest[];
  uploadedMedia: UploadedMediaAsset[];
  notifications: AdminNotification[];
  cmsContent: CmsContent;
  tourDates: TourDateItem[];
  config: PlatformConfig;
  adminAccount?: AdminAccountInfo;
}> {
  return jsonFetch('/api/admin/overview', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminUpdateCredentials(
  adminToken: string,
  payload: {
    email: string;
    username: string;
    currentPassword?: string;
    newPassword?: string;
  }
): Promise<{ adminAccount: AdminAccountInfo }> {
  return jsonFetch('/api/admin/credentials', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(payload),
  });
}

export async function adminMarkNotificationsRead(adminToken: string): Promise<void> {
  await jsonFetch('/api/admin/notifications/mark-read', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminTestNotification(
  adminToken: string
): Promise<{ dispatch: NotificationDispatchSummary }> {
  return jsonFetch('/api/admin/notifications/test', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminCreateUser(
  adminToken: string,
  payload: { name: string; email: string; password: string; city: string }
): Promise<{ user: SiteUser }> {
  return jsonFetch('/api/admin/users', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(payload),
  });
}

export async function adminApproveUser(
  adminToken: string,
  userId: number
): Promise<{ user: SiteUser; credited: number }> {
  return jsonFetch(`/api/admin/users/${userId}/approve`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminFetchUserDetails(
  adminToken: string,
  userId: number
): Promise<AdminUserDetails> {
  return jsonFetch(`/api/admin/users/${userId}/details`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminUpdateUser(
  adminToken: string,
  userId: number,
  updates: Partial<SiteUser> & { newPassword?: string }
): Promise<{ user: SiteUser }> {
  return jsonFetch(`/api/admin/users/${userId}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(updates),
  });
}

export async function adminAdjustUserBalance(
  adminToken: string,
  userId: number,
  delta: number
): Promise<{ user: SiteUser }> {
  return jsonFetch(`/api/admin/users/${userId}/adjust`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ delta }),
  });
}

export async function adminDeleteUser(adminToken: string, userId: number): Promise<void> {
  await jsonFetch(`/api/admin/users/${userId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminUpdateBookingStatus(
  adminToken: string,
  bookingId: number,
  status: BookingStatus,
  extras?: { paymentStatus?: 'unpaid' | 'submitted' | 'confirmed' | 'refunded'; adminNote?: string }
): Promise<{ booking: SiteBooking | null }> {
  return jsonFetch(`/api/admin/bookings/${bookingId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ status, ...extras }),
  });
}

export async function adminDeleteBooking(adminToken: string, bookingId: number): Promise<void> {
  await jsonFetch(`/api/admin/bookings/${bookingId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminAddGalleryItem(
  adminToken: string,
  item: Omit<GalleryItem, 'id'>
): Promise<{ item: GalleryItem }> {
  return jsonFetch('/api/admin/gallery', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(item),
  });
}

export async function adminUpdateGalleryItem(
  adminToken: string,
  id: string,
  updates: Partial<Omit<GalleryItem, 'id'>>
): Promise<{ item: GalleryItem }> {
  return jsonFetch(`/api/admin/gallery/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(updates),
  });
}

export async function adminDeleteGalleryItem(adminToken: string, id: string): Promise<void> {
  await jsonFetch(`/api/admin/gallery/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminBulkDeleteGallery(
  adminToken: string,
  ids: string[]
): Promise<{ deleted: number }> {
  return jsonFetch('/api/admin/gallery/bulk-delete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ ids }),
  });
}

export interface MediaUploadItem {
  filename: string;
  dataUrl: string;
  title?: string;
  subtitle?: string;
  category?: string;
  year?: string;
  addToGallery?: boolean;
  assignSlot?: keyof SiteMediaSlots;
}

export async function adminUploadMedia(
  adminToken: string,
  items: MediaUploadItem[]
): Promise<{
  uploaded: UploadedMediaAsset[];
  addedGalleryItems: GalleryItem[];
  siteMedia: SiteMediaSlots;
  uploadedMedia: UploadedMediaAsset[];
}> {
  return jsonFetch('/api/admin/media/upload', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ items }),
  });
}

export async function adminDeleteMedia(
  adminToken: string,
  filename: string
): Promise<{ siteMedia: SiteMediaSlots; uploadedMedia: UploadedMediaAsset[] }> {
  return jsonFetch(`/api/admin/media/${encodeURIComponent(filename)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminBulkDeleteMedia(
  adminToken: string,
  filenames: string[]
): Promise<{ deleted: number; siteMedia: SiteMediaSlots; uploadedMedia: UploadedMediaAsset[] }> {
  return jsonFetch('/api/admin/media/bulk-delete', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ filenames }),
  });
}

export async function adminReplaceMedia(
  adminToken: string,
  payload: { oldFilename: string; filename: string; dataUrl: string }
): Promise<{
  replaced: boolean;
  asset: UploadedMediaAsset;
  siteMedia: SiteMediaSlots;
  gallery: GalleryItem[];
  charities: CharityPartner[];
  uploadedMedia: UploadedMediaAsset[];
}> {
  return jsonFetch('/api/admin/media/replace', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(payload),
  });
}

export async function adminUpdateSiteMedia(
  adminToken: string,
  slots: Partial<SiteMediaSlots>
): Promise<{ siteMedia: SiteMediaSlots }> {
  return jsonFetch('/api/admin/site-media', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(slots),
  });
}

export async function adminReviewWithdrawal(
  adminToken: string,
  id: number,
  status: WithdrawalStatus,
  adminNote: string
): Promise<{ withdrawal: WithdrawalRequest }> {
  return jsonFetch(`/api/admin/withdrawals/${id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ status, adminNote }),
  });
}

export async function adminSaveVolunteerPlan(
  adminToken: string,
  plan: Partial<VolunteerPlan>
): Promise<{ plan: VolunteerPlan }> {
  return jsonFetch('/api/admin/volunteer-plans', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(plan),
  });
}

export async function adminDeleteVolunteerPlan(adminToken: string, id: string): Promise<void> {
  await jsonFetch(`/api/admin/volunteer-plans/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminSaveCharity(
  adminToken: string,
  charity: Partial<CharityPartner>
): Promise<{ charity: CharityPartner }> {
  return jsonFetch('/api/admin/charities', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(charity),
  });
}

export async function adminDeleteCharity(adminToken: string, id: string): Promise<void> {
  await jsonFetch(`/api/admin/charities/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminUpdateVolunteerApp(
  adminToken: string,
  id: number,
  status: VolunteerStatus,
  adminReply: string
): Promise<{ application: VolunteerApplication }> {
  return jsonFetch(`/api/admin/volunteers/${id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ status, adminReply }),
  });
}

export async function adminMarkMessagesRead(adminToken: string): Promise<void> {
  await jsonFetch('/api/admin/messages/mark-read', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminReplySupportMessage(
  adminToken: string,
  targetEmail: string,
  targetName: string,
  replyText: string
): Promise<{ message: SupportChatMessage }> {
  return jsonFetch('/api/admin/messages/reply', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ targetEmail, targetName, replyText }),
  });
}

export async function adminSaveConfig(
  adminToken: string,
  cfg: PlatformConfig
): Promise<{ config: PlatformConfig }> {
  return jsonFetch('/api/admin/config', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(cfg),
  });
}

export async function adminUpdateCmsContent(
  adminToken: string,
  cmsContent: CmsContent
): Promise<{ cmsContent: CmsContent }> {
  return jsonFetch('/api/admin/cms', {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(cmsContent),
  });
}

export async function adminResetCmsContent(
  adminToken: string
): Promise<{ cmsContent: CmsContent }> {
  return jsonFetch('/api/admin/cms/reset', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminSaveTourDate(
  adminToken: string,
  tour: Partial<TourDateItem> & { sortOrder?: number }
): Promise<{ tourDate: TourDateItem; tourDates: TourDateItem[] }> {
  return jsonFetch('/api/admin/tour-dates', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(tour),
  });
}

export async function adminDeleteTourDate(
  adminToken: string,
  id: string
): Promise<{ tourDates: TourDateItem[] }> {
  return jsonFetch(`/api/admin/tour-dates/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminResetDefaultGallery(
  adminToken: string
): Promise<{ gallery: GalleryItem[] }> {
  return jsonFetch('/api/admin/gallery/reset-defaults', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminFetchDatabaseStats(
  adminToken: string
): Promise<DatabaseStats> {
  return jsonFetch('/api/admin/database/stats', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminExportDatabaseJson(
  adminToken: string
): Promise<Record<string, unknown>> {
  return jsonFetch('/api/admin/database/export', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminFetchWebhookLogs(
  adminToken: string
): Promise<{ logs: WebhookLogEntry[] }> {
  return jsonFetch('/api/admin/webhook/logs', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
}

export async function adminTestWebhook(
  adminToken: string,
  payload?: { url?: string; secret?: string }
): Promise<{
  ok: boolean;
  statusCode: number;
  latencyMs: number;
  errorMessage: string;
  log: WebhookLogEntry;
}> {
  return jsonFetch('/api/admin/webhook/test', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify(payload || {}),
  });
}
