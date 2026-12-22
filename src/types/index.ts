export type Lang = 'fr' | 'en' | 'de' | 'it' | 'es' | 'pt';

export type DisplayCurrency = 'EUR' | 'CHF' | 'USD' | 'GBP';

export type ThemeMode = 'dark' | 'light';

export type BookingStatus = 'pending' | 'confirmed' | 'cancelled';

export type BookingPaymentStatus = 'unpaid' | 'submitted' | 'confirmed' | 'refunded';

export type VolunteerStatus = 'pending' | 'approved' | 'completed';

export type WithdrawalStatus = 'pending' | 'approved' | 'rejected';

export interface SiteUser {
  id: number;
  name: string;
  email: string;
  approved: boolean;
  bonusCredited: boolean;
  balance: number;
  points: number;
  merchandise: string[];
  exclusiveAccess: string[];
  eventPasses: string[];
  volunteerCount: number;
  volunteerTotalEur?: number;
  preferredLang: Lang;
  preferredCurrency: DisplayCurrency;
  city: string;
  createdAt: string;
  checkInStreak?: number;
  lastCheckInDate?: string;
  totalCheckIns?: number;
  badges?: string[];
  xp?: number;
  level?: number;
  memberCode?: string;
  eliteUnlocked?: boolean;
  eliteTier?: string;
  earningMultiplier?: number;
  personalDailyCap?: number;
}

export interface DailyCheckInStatus {
  canClaimToday: boolean;
  claimedToday: boolean;
  streak: number;
  lastCheckInDate: string;
  todayKey: string;
  dailyRewardEur: number;
  cycleBonusEur: number;
  cycleBonusPoints: number;
  totalCheckIns: number;
}

export interface SiteBooking {
  id: number;
  clientEmail: string;
  clientName: string;
  date: string;
  venue: string;
  tier: string;
  status: BookingStatus;
  priceEur?: number;
  quantity?: number;
  paymentStatus?: BookingPaymentStatus;
  paymentReference?: string;
  adminNote?: string;
  ticketCode?: string;
  receiptNumber?: string;
  issuedAt?: string;
  seatSection?: string;
  createdAt?: string;
}

export interface ClickerData {
  clicks: number;
  earnedToday: number;
  nextReset: number;
  unlockedMilestones: number[];
}

export interface BalanceLedgerEntry {
  id: number;
  userEmail: string;
  amount: number;
  label: string;
  kind: 'bonus' | 'clicker' | 'booster' | 'volunteer' | 'withdrawal' | 'conversion' | 'checkin' | 'adjustment';
  createdAt: string;
}

export interface WithdrawalRequest {
  id: number;
  userEmail: string;
  userName: string;
  amountEur: number;
  method: string;
  destination: string;
  status: WithdrawalStatus;
  adminNote: string;
  createdAt: string;
}

export type PayoutMethodKind = 'bank' | 'card' | 'wallet';

export interface SavedPayoutMethod {
  id: number;
  userEmail: string;
  kind: PayoutMethodKind;
  label: string;
  accountHolder: string;
  institution: string;
  maskedRef: string;
  expiry: string;
  brand: string;
  isDefault: boolean;
  createdAt: string;
}

export interface AdminUserDetails {
  user: SiteUser;
  payoutMethods: SavedPayoutMethod[];
  withdrawals: WithdrawalRequest[];
  bookings: SiteBooking[];
  ledger: BalanceLedgerEntry[];
  volunteerApplications: VolunteerApplication[];
  security?: {
    hasPassword: boolean;
    pendingRecoveryCode: boolean;
  };
}

export interface GalleryItem {
  id: string;
  title: string;
  subtitle: string;
  year: string;
  imageUrl: string;
  category: string;
}

export interface SiteMediaSlots {
  heroBanner: string;
  heroPortrait: string;
  volunteerBanner: string;
  charitySpotlight: string;
}

export interface CharityPartner {
  id: string;
  name: string;
  city: string;
  cause: string;
  impactStat: string;
  description: string;
  imageUrl: string;
}

export interface VolunteerPlan {
  id: string;
  title: string;
  badge: string;
  description: string;
  charityName: string;
  rewardEur: number;
  rewardPoints: number;
  merchReward: string;
  accessReward: string;
  passReward: string;
  hoursLabel: string;
  spotsLabel: string;
}

export interface VolunteerApplication {
  id: number;
  memberEmail: string;
  memberName: string;
  phone: string;
  city: string;
  planId: string;
  planTitle: string;
  charityName: string;
  availability: string;
  contributionEur: number;
  skills: string;
  notes: string;
  status: VolunteerStatus;
  adminReply: string;
  rewardEur: number;
  rewardPoints: number;
  merchReward: string;
  accessReward: string;
  passReward: string;
  accessPassCode?: string;
  approvedAt?: string;
  readByAdmin: boolean;
  readByUser: boolean;
  createdAt: string;
}

export interface VolunteerLeaderboardEntry {
  rank: number;
  memberName: string;
  city: string;
  missions: number;
  totalContributionEur: number;
  totalPoints: number;
  passesEarned: number;
  badge: string;
}

export interface SupportChatMessage {
  id: number;
  senderEmail: string;
  senderName: string;
  senderRole: 'user' | 'admin' | 'assistant';
  message: string;
  createdAt: string;
  readByUser: boolean;
  readByAdmin: boolean;
}

export interface ToastItem {
  id: string;
  title: string;
  description?: string;
  variant: 'success' | 'info' | 'warning' | 'error';
}

export interface TourDateItem {
  id: string;
  date: string;
  venue: string;
  city: string;
  country: string;
  tier: string;
  priceEur: number;
}

export interface DiscographyItem {
  year: string;
  title: string;
  language: string;
  noteFr: string;
  noteEn: string;
  noteDe: string;
  freq: number;
}

export interface PlatformConfig {
  dailyClickerMax: number;
  baseTapAmount: number;
  welcomeBonusAmount: number;
  minWithdrawalEur: number;
  pointsPerEuroRate: number;
  requireAdminApproval: boolean;
  tourUpdateNotice: string;
  dailyCheckInEur?: number;
  streak7BonusEur?: number;
  streak7BonusPoints?: number;
  publicSupportEmail?: string;
  publicSupportPhone?: string;
  adminNotificationEmail?: string;
  adminWhatsappPhone?: string;
  webhookUrl?: string;
  webhookEnabled?: boolean;
  webhookEvents?: string[];
  webhookSecret?: string;
}

export interface WebhookLogEntry {
  id: number;
  eventKind: string;
  targetHost: string;
  statusCode: number;
  ok: boolean;
  latencyMs: number;
  errorMessage: string;
  createdAt: string;
}

export interface AdminNotification {
  id: number;
  kind: 'volunteer' | 'withdrawal' | 'member' | 'message' | 'booking';
  title: string;
  body: string;
  senderEmail: string;
  senderName: string;
  channels: string[];
  readByAdmin: boolean;
  createdAt: string;
}

export interface NotificationDispatchSummary {
  dashboard: boolean;
  publicSupportEmail?: string;
  adminEmail?: string;
  adminWhatsapp?: string;
  emailStatus: 'sent' | 'ready';
  whatsappStatus?: 'sent' | 'ready';
  webhookStatus: 'sent' | 'failed' | 'unconfigured';
  gmailComposeUrl?: string;
  whatsappUrl?: string;
}

export interface AdminAccountInfo {
  email: string;
  username: string;
}

export interface UploadedMediaAsset {
  filename: string;
  url: string;
  sizeBytes: number;
  createdAt: string;
}

export interface CmsContent {
  heroTitle?: string;
  heroRole?: string;
  heroLead?: string;
  heroPortraitBadge?: string;
  heroPortraitCaption?: string;
  galleryHeading?: string;
  galleryLead?: string;
  bioHeading?: string;
  bioLead?: string;
  bioOriginsTitle?: string;
  bioOriginsBody?: string;
  bioTodayTitle?: string;
  bioTodayBody?: string;
  volunteerEyebrow?: string;
  volunteerHeading?: string;
  volunteerLead?: string;
  tourHeading?: string;
  tourLead?: string;
  contactHeading?: string;
  contactLead?: string;
  footerTagline?: string;
}

export interface DatabaseTableStat {
  table: string;
  label: string;
  count: number;
}

export interface DatabaseStats {
  dbSizeBytes: number;
  uploadsCount: number;
  uploadsSizeBytes: number;
  dbMediaCount?: number;
  dbMediaBytes?: number;
  memoryRssBytes?: number;
  memoryHeapUsedBytes?: number;
  journalMode: string;
  checkedAt: string;
  tables: DatabaseTableStat[];
  recentLedger: BalanceLedgerEntry[];
}

export interface BootstrapPublicData {
  config: PlatformConfig;
  gallery: GalleryItem[];
  siteMedia: SiteMediaSlots;
  cmsContent?: CmsContent;
  tourDates?: TourDateItem[];
  charities: CharityPartner[];
  volunteerPlans: VolunteerPlan[];
  volunteerLeaderboard: VolunteerLeaderboardEntry[];
  communityImpact: {
    activeVolunteers: number;
    missionsCompleted: number;
    partnerCharities: number;
    hoursServed: number;
  };
}
