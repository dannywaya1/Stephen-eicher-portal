import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Bell,
  Calendar,
  CheckCircle2,
  CheckSquare,
  CreditCard,
  Database,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  HeartHandshake,
  History,
  ImagePlus,
  KeyRound,
  Menu,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Ticket,
  Trash2,
  TrendingUp,
  Upload,
  Users,
  Wallet,
  Webhook,
  X,
} from 'lucide-react';
import {
  DEFAULT_SITE_MEDIA,
  formatMoney,
  resolveMediaUrl,
} from '../services/refData';
import { PWAInstallButton, PushAlertToggle } from './PWAControls';
import { AdminDataSkeleton } from './Skeletons';
import { useAccessibleModal } from '../hooks/useAccessibleModal';
import {
  MediaUploadItem,
  adminFetchUserDetails,
  adminFetchWebhookLogs,
  adminTestWebhook,
  adminUploadMedia,
} from '../services/api';
import { isFirebaseAdminUser } from '../firebase';
import { fsAdminFetchUserDetails } from '../services/firestoreSync';
import {
  AdminAccountInfo,
  AdminNotification,
  AdminUserDetails,
  BookingPaymentStatus,
  BookingStatus,
  CharityPartner,
  CmsContent,
  DatabaseStats,
  DisplayCurrency,
  GalleryItem,
  Lang,
  PlatformConfig,
  SiteBooking,
  SiteMediaSlots,
  SiteUser,
  SupportChatMessage,
  TourDateItem,
  UploadedMediaAsset,
  VolunteerApplication,
  VolunteerPlan,
  VolunteerStatus,
  WebhookLogEntry,
  WithdrawalRequest,
  WithdrawalStatus,
} from '../types';
import { AnimatedNumber } from './AnimatedNumber';
import { AdminCmsPanel, AdminDatabasePanel } from './AdminCmsAndDbPanels';
import { AdminWebhookPanel } from './AdminWebhookPanel';
import {
  BookingPassModal,
  VolunteerPass3DModal,
  downloadTicketPng,
  downloadVolunteerPassPng,
} from './DigitalPasses';

interface AdminPortalProps {
  lang: Lang;
  currency: DisplayCurrency;
  adminToken: string | null;
  bookings: SiteBooking[];
  users: SiteUser[];
  volunteers: VolunteerApplication[];
  charities: CharityPartner[];
  volunteerPlans: VolunteerPlan[];
  gallery: GalleryItem[];
  siteMedia?: SiteMediaSlots;
  uploadedMedia?: UploadedMediaAsset[];
  withdrawals?: WithdrawalRequest[];
  notifications?: AdminNotification[];
  messages: SupportChatMessage[];
  config: PlatformConfig;
  adminAccount?: AdminAccountInfo;
  onAdminAuthenticated: (token: string) => void;
  onAdminLogout: () => void;
  onBackToSite: () => void;
  onUpdateAdminCredentials?: (payload: {
    email: string;
    username: string;
    currentPassword?: string;
    newPassword?: string;
  }) => Promise<void>;
  onApproveUser: (userId: number) => Promise<void>;
  onCreateUser: (name: string, email: string, password: string, city: string) => Promise<boolean>;
  onUpdateUser: (
    userId: number,
    updates: Partial<SiteUser> & { newPassword?: string }
  ) => Promise<boolean | void>;
  onAdjustUserBalance: (userId: number, delta: number) => Promise<void>;
  onDeleteUser: (userId: number) => Promise<void>;
  onUpdateBookingStatus: (
    id: number,
    status: BookingStatus,
    extras?: { paymentStatus?: BookingPaymentStatus; adminNote?: string }
  ) => Promise<void>;
  onDeleteBooking: (id: number) => Promise<void>;
  onAddGalleryItem: (item: Omit<GalleryItem, 'id'>) => Promise<void>;
  onUpdateGalleryItem?: (id: string, updates: Partial<Omit<GalleryItem, 'id'>>) => Promise<void>;
  onDeleteGalleryItem: (id: string) => Promise<void>;
  onBulkDeleteGallery?: (ids: string[]) => Promise<void>;
  onUploadMedia?: (items: MediaUploadItem[]) => Promise<void>;
  onReplaceMedia?: (oldFilename: string, dataUrl: string, newFilename: string) => Promise<void>;
  onDeleteMedia?: (filename: string) => Promise<void>;
  onBulkDeleteMedia?: (filenames: string[]) => Promise<void>;
  onUpdateSiteMedia?: (slots: Partial<SiteMediaSlots>) => Promise<void>;
  onReviewWithdrawal?: (id: number, status: WithdrawalStatus, adminNote: string) => Promise<void>;
  onSaveVolunteerPlan: (plan: Partial<VolunteerPlan>) => Promise<void>;
  onDeleteVolunteerPlan: (id: string) => Promise<void>;
  onSaveCharity: (charity: Partial<CharityPartner>) => Promise<void>;
  onDeleteCharity: (id: string) => Promise<void>;
  onUpdateVolunteerApp: (id: number, status: VolunteerStatus, adminReply: string) => Promise<void>;
  onUpdateConfig: (cfg: PlatformConfig) => Promise<void>;
  onMarkMessagesReadByAdmin: () => Promise<void>;
  onAdminReplyMessage: (targetEmail: string, targetName: string, replyText: string) => Promise<void>;
  onMarkNotificationsRead?: () => Promise<void>;
  onTestNotification?: () => Promise<void>;
  cmsContent?: CmsContent;
  tourDates?: TourDateItem[];
  dbStats?: DatabaseStats | null;
  dbStatsLoading?: boolean;
  onSaveCms?: (updates: CmsContent) => Promise<void>;
  onResetCms?: () => Promise<void>;
  onSaveTourDate?: (tour: Partial<TourDateItem> & { sortOrder?: number }) => Promise<void>;
  onDeleteTourDate?: (id: string) => Promise<void>;
  onResetDefaultGallery?: () => Promise<void>;
  onRefreshDbStats?: () => Promise<void>;
  onExportDbJson?: () => Promise<void>;
  pushSubscribed?: boolean;
  pushBusy?: boolean;
  onTogglePush?: () => void;
  overviewLoading?: boolean;
  cloudAdminConnected?: boolean;
  cloudAdminPaused?: boolean;
  cloudStatus?: {
    state: string;
    projectId: string;
    databaseId: string;
    message: string;
  };
  onConnectCloudAdmin?: () => Promise<void>;
  onSyncCloudShowcase?: () => Promise<void>;
}

type AdminTab =
  | 'users'
  | 'volunteers'
  | 'alerts'
  | 'withdrawals'
  | 'bookings'
  | 'gallery'
  | 'cms'
  | 'database'
  | 'webhooks'
  | 'messages'
  | 'settings';

export const AdminPortal: React.FC<AdminPortalProps> = ({
  lang,
  currency,
  adminToken,
  bookings,
  users,
  volunteers,
  charities,
  volunteerPlans,
  gallery,
  siteMedia = DEFAULT_SITE_MEDIA,
  uploadedMedia = [],
  withdrawals = [],
  notifications = [],
  messages,
  config,
  adminAccount,
  onAdminAuthenticated,
  onAdminLogout,
  onBackToSite,
  onUpdateAdminCredentials,
  onApproveUser,
  onCreateUser,
  onUpdateUser,
  onAdjustUserBalance,
  onDeleteUser,
  onUpdateBookingStatus,
  onDeleteBooking,
  onAddGalleryItem,
  onUpdateGalleryItem,
  onDeleteGalleryItem,
  onBulkDeleteGallery,
  onUploadMedia,
  onReplaceMedia,
  onDeleteMedia,
  onBulkDeleteMedia,
  onUpdateSiteMedia,
  onReviewWithdrawal,
  onSaveVolunteerPlan,
  onDeleteVolunteerPlan,
  onSaveCharity,
  onDeleteCharity,
  onUpdateVolunteerApp,
  onUpdateConfig,
  onMarkMessagesReadByAdmin,
  onAdminReplyMessage,
  onMarkNotificationsRead,
  onTestNotification,
  cmsContent = {},
  tourDates = [],
  dbStats = null,
  dbStatsLoading = false,
  onSaveCms,
  onResetCms,
  onSaveTourDate,
  onDeleteTourDate,
  onResetDefaultGallery,
  onRefreshDbStats,
  onExportDbJson,
  pushSubscribed = false,
  pushBusy = false,
  onTogglePush,
  overviewLoading = false,
  cloudAdminConnected = false,
  cloudAdminPaused = false,
  cloudStatus,
  onConnectCloudAdmin,
  onSyncCloudShowcase,
}) => {
  const fr = lang === 'fr';
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [tab, setTab] = useState<AdminTab>('users');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [slotUploading, setSlotUploading] = useState<keyof SiteMediaSlots | null>(null);
  const [galleryEditUploading, setGalleryEditUploading] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [confirmDeleteBookingId, setConfirmDeleteBookingId] = useState<number | null>(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<number | null>(null);

  // Edit existing member inspector & full editor state
  const [editingUser, setEditingUser] = useState<SiteUser | null>(null);
  const [editTab, setEditTab] = useState<'profile' | 'rewards' | 'activity'>('profile');
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editBalance, setEditBalance] = useState(0);
  const [editPoints, setEditPoints] = useState(0);
  const [editXp, setEditXp] = useState(0);
  const [editVolunteerCount, setEditVolunteerCount] = useState(0);
  const [editCheckInStreak, setEditCheckInStreak] = useState(0);
  const [editTotalCheckIns, setEditTotalCheckIns] = useState(0);
  const [editEliteUnlocked, setEditEliteUnlocked] = useState(false);
  const [editEliteTier, setEditEliteTier] = useState('');
  const [editBadges, setEditBadges] = useState<string[]>([]);
  const [editMerchandise, setEditMerchandise] = useState<string[]>([]);
  const [editExclusiveAccess, setEditExclusiveAccess] = useState<string[]>([]);
  const [editEventPasses, setEditEventPasses] = useState<string[]>([]);
  const [badgeInput, setBadgeInput] = useState('');
  const [merchInput, setMerchInput] = useState('');
  const [accessInput, setAccessInput] = useState('');
  const [passInput, setPassInput] = useState('');
  const [editLang, setEditLang] = useState<Lang>('fr');
  const [editCurrency, setEditCurrency] = useState<DisplayCurrency>('EUR');
  const [editApproved, setEditApproved] = useState(true);
  const [editNewPassword, setEditNewPassword] = useState('');
  const [showEditUserPassword, setShowEditUserPassword] = useState(false);
  const [userDetails, setUserDetails] = useState<AdminUserDetails | null>(null);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [savingEditUser, setSavingEditUser] = useState(false);

  // Create Member CRUD form
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newCity, setNewCity] = useState('Berne');
  const [newPass, setNewPass] = useState('');
  const [userFormFeedback, setUserFormFeedback] = useState('');

  // Gallery CRUD form & media library state
  const [galTitle, setGalTitle] = useState('');
  const [galSubtitle, setGalSubtitle] = useState('');
  const [galYear, setGalYear] = useState('2026');
  const [galCategory, setGalCategory] = useState('Scène');
  const [galImageKey, setGalImageKey] = useState('concertHero');
  const [selectedGalleryIds, setSelectedGalleryIds] = useState<string[]>([]);
  const [selectedMediaNames, setSelectedMediaNames] = useState<string[]>([]);
  const [editingGallery, setEditingGallery] = useState<GalleryItem | null>(null);
  useAccessibleModal(mobileDrawerOpen, () => setMobileDrawerOpen(false));
  useAccessibleModal(Boolean(editingUser), () => setEditingUser(null));
  useAccessibleModal(Boolean(editingGallery), () => setEditingGallery(null));
  const [uploadAddToGallery, setUploadAddToGallery] = useState(true);
  const [uploadAssignSlot, setUploadAssignSlot] = useState<'' | keyof SiteMediaSlots>('');
  const [uploadingBusy, setUploadingBusy] = useState(false);
  const [uploadFeedback, setUploadFeedback] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [withdrawNotes, setWithdrawNotes] = useState<Record<number, string>>({});
  const [bookingNotes, setBookingNotes] = useState<Record<number, string>>({});

  // Volunteer Applications reply drafts & status overrides
  const [volReplyDrafts, setVolReplyDrafts] = useState<Record<number, string>>({});
  const [volStatusDrafts, setVolStatusDrafts] = useState<Record<number, VolunteerStatus>>({});

  // Volunteer Plan CRUD form
  const [planDraft, setPlanDraft] = useState<Partial<VolunteerPlan>>({
    title: '',
    badge: 'Tour Role',
    description: '',
    charityName: charities[0]?.name || 'Fondation Musik Helvetia',
    rewardEur: 120,
    rewardPoints: 180,
    merchReward: 'Signed Tour Poster',
    accessReward: 'Soundcheck Access',
    passReward: 'Priority Concert Pass',
    hoursLabel: '4 hours / event',
    spotsLabel: 'Limited slots',
  });

  // Partner Charity CRUD form
  const [charityDraft, setCharityDraft] = useState<Partial<CharityPartner>>({
    name: '',
    city: 'Paris',
    cause: '',
    impactStat: '',
    description: '',
    imageUrl: 'volunteerGala',
  });

  // Message reply drafts keyed by thread email
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  // Config draft & Admin Credentials state
  const [cfgDraft, setCfgDraft] = useState<PlatformConfig>(config);
  const [cfgSavedNote, setCfgSavedNote] = useState('');
  const [credEmail, setCredEmail] = useState(adminAccount?.email || '');
  const [credUsername, setCredUsername] = useState(adminAccount?.username || 'admin');
  const [credCurrentPass, setCredCurrentPass] = useState('');
  const [credNewPass, setCredNewPass] = useState('');
  const [credConfirmPass, setCredConfirmPass] = useState('');
  const [credBusy, setCredBusy] = useState(false);
  const [credNote, setCredNote] = useState('');
  const [credError, setCredError] = useState('');

  // Digital Passes preview modals & Webhook logs state
  const [previewBookingPass, setPreviewBookingPass] = useState<SiteBooking | null>(null);
  const [previewVolPass, setPreviewVolPass] = useState<VolunteerApplication | null>(null);
  const [webhookLogs, setWebhookLogs] = useState<WebhookLogEntry[]>([]);
  const [webhookLogsLoading, setWebhookLogsLoading] = useState(false);

  const unreadMessagesCount = useMemo(
    () => messages.filter((m) => m.senderRole === 'user' && !m.readByAdmin).length,
    [messages]
  );

  const pendingVolunteersCount = useMemo(
    () => volunteers.filter((v) => v.status === 'pending').length,
    [volunteers]
  );

  const pendingWithdrawalsCount = useMemo(
    () => withdrawals.filter((w) => w.status === 'pending').length,
    [withdrawals]
  );

  const unreadAlertsCount = useMemo(
    () => notifications.filter((n) => !n.readByAdmin).length,
    [notifications]
  );

  const autoMarkedMsgsTabRef = React.useRef<boolean>(false);
  const autoMarkedAlertsTabRef = React.useRef<boolean>(false);
  const autoLoadedDbTabRef = React.useRef<boolean>(false);
  const onMarkMessagesReadByAdminRef = React.useRef(onMarkMessagesReadByAdmin);
  onMarkMessagesReadByAdminRef.current = onMarkMessagesReadByAdmin;
  const onMarkNotificationsReadRef = React.useRef(onMarkNotificationsRead);
  onMarkNotificationsReadRef.current = onMarkNotificationsRead;
  const onRefreshDbStatsRef = React.useRef(onRefreshDbStats);
  onRefreshDbStatsRef.current = onRefreshDbStats;

  useEffect(() => {
    if (tab !== 'messages') {
      autoMarkedMsgsTabRef.current = false;
      return;
    }
    if (adminToken && unreadMessagesCount > 0 && !autoMarkedMsgsTabRef.current) {
      autoMarkedMsgsTabRef.current = true;
      void onMarkMessagesReadByAdminRef.current().catch(() => {});
    }
  }, [adminToken, tab, unreadMessagesCount]);

  useEffect(() => {
    if (tab !== 'alerts') {
      autoMarkedAlertsTabRef.current = false;
      return;
    }
    if (adminToken && unreadAlertsCount > 0 && onMarkNotificationsReadRef.current && !autoMarkedAlertsTabRef.current) {
      autoMarkedAlertsTabRef.current = true;
      void onMarkNotificationsReadRef.current().catch(() => {});
    }
  }, [adminToken, tab, unreadAlertsCount]);

  const loadWebhookLogs = async () => {
    if (!adminToken) return;
    if (adminToken === 'firebase-admin') {
      setWebhookLogs([]);
      return;
    }
    setWebhookLogsLoading(true);
    try {
      const res = await adminFetchWebhookLogs(adminToken);
      setWebhookLogs(res.logs || []);
    } catch {
      setWebhookLogs([]);
    } finally {
      setWebhookLogsLoading(false);
    }
  };
  const loadWebhookLogsRef = React.useRef(loadWebhookLogs);
  loadWebhookLogsRef.current = loadWebhookLogs;

  useEffect(() => {
    if (tab !== 'database') {
      autoLoadedDbTabRef.current = false;
      return;
    }
    if (adminToken && onRefreshDbStatsRef.current && !autoLoadedDbTabRef.current) {
      autoLoadedDbTabRef.current = true;
      void onRefreshDbStatsRef.current();
    }
  }, [adminToken, tab]);

  useEffect(() => {
    if (adminToken && tab === 'webhooks') {
      void loadWebhookLogsRef.current();
    }
  }, [adminToken, tab]);

  useEffect(() => {
    setCfgDraft(config);
  }, [config]);

  useEffect(() => {
    if (adminAccount) {
      setCredEmail(adminAccount.email || '');
      setCredUsername(adminAccount.username || 'admin');
    }
  }, [adminAccount]);

  const openEditUserModal = (u: SiteUser) => {
    setEditingUser(u);
    setEditTab('profile');
    setEditName(u.name);
    setEditEmail(u.email);
    setEditCity(u.city);
    setEditBalance(u.balance);
    setEditPoints(u.points);
    setEditXp(u.xp || 0);
    setEditVolunteerCount(u.volunteerCount || 0);
    setEditCheckInStreak(u.checkInStreak || 0);
    setEditTotalCheckIns(u.totalCheckIns || 0);
    setEditEliteUnlocked(Boolean(u.eliteUnlocked));
    setEditEliteTier(u.eliteTier || 'Member');
    setEditBadges(u.badges || []);
    setEditMerchandise(u.merchandise || []);
    setEditExclusiveAccess(u.exclusiveAccess || []);
    setEditEventPasses(u.eventPasses || []);
    setBadgeInput('');
    setMerchInput('');
    setAccessInput('');
    setPassInput('');
    setEditLang(u.preferredLang);
    setEditCurrency(u.preferredCurrency);
    setEditApproved(u.approved);
    setEditNewPassword('');
    setShowEditUserPassword(false);
    setUserDetails(null);

    if (adminToken) {
      setLoadingDetails(true);
      const targetId = u.id;
      const detailsPromise = isFirebaseAdminUser()
        ? fsAdminFetchUserDetails(targetId)
        : adminFetchUserDetails(adminToken, targetId);
      void detailsPromise
        .then((details) => {
          setUserDetails(details);
        })
        .catch(() => {
          setUserDetails(null);
        })
        .finally(() => {
          setLoadingDetails(false);
        });
    }
  };

  const handleSaveEditedUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser || savingEditUser) return;
    setSavingEditUser(true);
    try {
      const ok = await onUpdateUser(editingUser.id, {
        name: editName.trim(),
        email: editEmail.trim(),
        city: editCity.trim(),
        balance: Number(editBalance),
        points: Number(editPoints),
        xp: Number(editXp),
        volunteerCount: Number(editVolunteerCount),
        checkInStreak: Number(editCheckInStreak),
        totalCheckIns: Number(editTotalCheckIns),
        eliteUnlocked: editEliteUnlocked,
        eliteTier: editEliteTier.trim() || (editEliteUnlocked ? 'Elite Patron' : 'Member'),
        badges: editBadges,
        merchandise: editMerchandise,
        exclusiveAccess: editExclusiveAccess,
        eventPasses: editEventPasses,
        preferredLang: editLang,
        preferredCurrency: editCurrency,
        approved: editApproved,
        ...(editNewPassword.trim().length >= 6 ? { newPassword: editNewPassword.trim() } : {}),
      });
      if (ok !== false) {
        setEditingUser(null);
      }
    } finally {
      setSavingEditUser(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!adminEmailInput.trim() || !passcodeInput.trim()) {
      setAuthError(
        fr ? 'Veuillez saisir votre e-mail et mot de passe.' : 'Please enter your admin email and password.'
      );
      return;
    }
    setAuthBusy(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: adminEmailInput.trim(),
          passcode: passcodeInput.trim(),
        }),
      });
      const rawText = await res.text();
      let data: { token?: string; error?: string } = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText) as { token?: string; error?: string };
        } catch {
          throw new Error(
            fr
              ? `Le serveur backend est indisponible (HTTP ${res.status}). Vérifiez le déploiement de l'API.`
              : `Backend API returned an invalid response (HTTP ${res.status}). Verify that /api routes are deployed.`
          );
        }
      }
      if (!res.ok || !data.token) {
        throw new Error(data.error || (fr ? 'Identifiants invalides.' : 'Invalid email or password.'));
      }
      setPasscodeInput('');
      onAdminAuthenticated(data.token);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Authentication error');
    } finally {
      setAuthBusy(false);
    }
  };

  const pendingUsers = useMemo(() => users.filter((u) => !u.approved), [users]);
  const pendingBookingsCount = useMemo(
    () => bookings.filter((b) => b.status === 'pending').length,
    [bookings]
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.city.toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  if (!adminToken) {
    return (
      <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex items-center justify-center p-6">
        <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl p-8 sm:p-10 w-full max-w-[440px] shadow-2xl">
          <div className="flex items-center justify-between mb-6">
            <div>
              <div className="font-serif-display text-2xl text-[var(--text)]">
                Client <span className="text-[var(--gold)]">Access</span>
              </div>
              <p className="text-xs text-[var(--muted)] mt-1">
                Stephan Eicher · {fr ? 'Bureau Management' : 'Management Desk'}
              </p>
            </div>
            <button
              type="button"
              onClick={onBackToSite}
              className="text-xs text-[var(--muted)] hover:text-[var(--gold)] bg-transparent border border-[var(--line)] px-3 py-1.5 rounded-full cursor-pointer"
            >
              {fr ? 'Retour' : 'Back'}
            </button>
          </div>

          {authError && (
            <div className="mb-4 px-3.5 py-2.5 rounded-xl text-xs border bg-red-500/15 border-red-500/45 text-red-400">
              {authError}
            </div>
          )}

          {onConnectCloudAdmin && (
            <div className="mb-5 pb-5 border-b border-[var(--line)] space-y-2.5">
              <button
                type="button"
                disabled={authBusy}
                onClick={async () => {
                  setAuthError('');
                  setAuthBusy(true);
                  try {
                    await onConnectCloudAdmin();
                  } catch (err: unknown) {
                    setAuthError(
                      err instanceof Error
                        ? err.message
                        : fr
                          ? 'Connexion Google Admin impossible.'
                          : 'Could not complete Google Admin sign-in.'
                    );
                  } finally {
                    setAuthBusy(false);
                  }
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--gold)] text-[#0a0a0c] text-xs font-semibold inline-flex items-center justify-center gap-2.5 border-0 cursor-pointer hover:opacity-95 disabled:opacity-50"
              >
                <span className="w-4 h-4 rounded-full bg-white text-[#111] font-bold text-[10px] inline-flex items-center justify-center">
                  G
                </span>
                <span>
                  {fr ? 'Connexion Cloud Admin (Google)' : 'Sign In with Google (Cloud Admin)'}
                </span>
              </button>
              <p className="text-[11px] text-center text-[var(--muted)] leading-relaxed">
                {fr
                  ? 'Recommandé pour créer, approuver et synchroniser les membres sur tous les appareils.'
                  : 'Recommended to create, approve, and sync Cloud Firestore members across all devices.'}
              </p>
            </div>
          )}

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div>
              <label className="block text-[11px] uppercase tracking-[0.06em] text-[var(--muted)] mb-1">
                {fr ? 'Identifiant ou E-mail (Accès local)' : 'Local Admin Username or Email'}
              </label>
              <input
                type="text"
                autoComplete="username"
                value={adminEmailInput}
                onChange={(e) => setAdminEmailInput(e.target.value)}
                placeholder={fr ? 'Identifiant ou e-mail' : 'Username or email'}
                required
                className="w-full min-h-[44px] px-3.5 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
              />
              <p className="mt-1 text-[11px] text-[var(--muted)]">
                {fr
                  ? 'Utilisez votre e-mail ou identifiant du Bureau Management.'
                  : 'Use your Management Desk passcode for local server mode.'}
              </p>
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-[0.06em] text-[var(--muted)] mb-1">
                {fr ? 'Mot de passe' : 'Password'}
              </label>
              <div className="relative">
                <input
                  type={showAdminPass ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={passcodeInput}
                  onChange={(e) => setPasscodeInput(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                />
                <button
                  type="button"
                  onClick={() => setShowAdminPass((prev) => !prev)}
                  aria-label={showAdminPass ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)] bg-transparent border-0 p-1 cursor-pointer"
                >
                  {showAdminPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={authBusy}
              className="w-full min-h-[44px] py-3 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] hover:border-[var(--gold)]/60 text-[var(--text)] font-semibold text-sm cursor-pointer disabled:opacity-50"
            >
              {authBusy
                ? fr
                  ? 'Connexion…'
                  : 'Signing in…'
                : fr
                  ? 'Déverrouiller par mot de passe'
                  : 'Sign In with Passcode'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const handleAddUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserFormFeedback('');
    if (!newName.trim() || !newEmail.trim() || newPass.trim().length < 6) {
      setUserFormFeedback(
        fr
          ? 'Veuillez saisir le nom, un email valide et un mot de passe (6+ caractères).'
          : 'Please enter name, email, and a password with at least 6 characters.'
      );
      return;
    }
    const ok = await onCreateUser(
      newName.trim(),
      newEmail.trim(),
      newPass.trim(),
      newCity.trim() || 'Paris'
    );
    if (!ok) {
      setUserFormFeedback(
        fr
          ? 'Impossible de créer ce membre (email déjà utilisé ou format invalide).'
          : 'Could not create member — the email may already be registered.'
      );
      return;
    }
    setNewName('');
    setNewEmail('');
    setNewPass('');
  };

  const handleAddGallerySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!galTitle.trim() || !galImageKey.trim()) return;
    await onAddGalleryItem({
      title: galTitle.trim(),
      subtitle: galSubtitle.trim() || 'Stephan Eicher Archive',
      year: galYear.trim() || '2026',
      category: galCategory.trim() || 'Scène',
      imageUrl: galImageKey.trim(),
    });
    setGalTitle('');
    setGalSubtitle('');
  };

  const processUploadFiles = async (fileList: FileList | File[]) => {
    if (!onUploadMedia) return;
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/')).slice(0, 20);
    if (files.length === 0) {
      setUploadFeedback('Select PNG, JPEG, WebP, or GIF image files.');
      return;
    }
    setUploadingBusy(true);
    setUploadFeedback('');
    try {
      const items: MediaUploadItem[] = await Promise.all(
        files.map(
          (file, idx) =>
            new Promise<MediaUploadItem>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () =>
                resolve({
                  filename: file.name,
                  dataUrl: String(reader.result || ''),
                  title: file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
                  category: galCategory || 'Scène',
                  year: galYear || '2026',
                  addToGallery: uploadAddToGallery,
                  assignSlot: idx === 0 && uploadAssignSlot ? uploadAssignSlot : undefined,
                });
              reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
              reader.readAsDataURL(file);
            })
        )
      );
      await onUploadMedia(items);
      setUploadFeedback(`Uploaded ${items.length} image(s) and updated live site!`);
      setUploadAssignSlot('');
    } catch (err) {
      setUploadFeedback(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingBusy(false);
    }
  };

  const readImageAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
      reader.readAsDataURL(file);
    });

  const uploadSingleForSlot = async (slot: keyof SiteMediaSlots, file: File) => {
    if (!onUploadMedia || !file.type.startsWith('image/')) return;
    setSlotUploading(slot);
    try {
      const dataUrl = await readImageAsDataUrl(file);
      await onUploadMedia([
        {
          filename: file.name,
          dataUrl,
          title: file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
          category: 'Banner',
          year: '2026',
          addToGallery: false,
          assignSlot: slot,
        },
      ]);
      setUploadFeedback(`Replaced ${slot} with ${file.name}`);
    } catch (err) {
      setUploadFeedback(err instanceof Error ? err.message : 'Banner upload failed.');
    } finally {
      setSlotUploading(null);
    }
  };

  const uploadSingleForGalleryEdit = async (file: File) => {
    if (!adminToken || !editingGallery || !file.type.startsWith('image/')) return;
    if (adminToken === 'firebase-admin') {
      setUploadFeedback(
        fr
          ? 'En mode Cloud Admin, collez une URL d’image directe.'
          : 'In Cloud Admin mode, paste a direct image URL or sign in with the Management passcode to upload files.'
      );
      return;
    }
    setGalleryEditUploading(true);
    try {
      const dataUrl = await readImageAsDataUrl(file);
      const res = await adminUploadMedia(adminToken, [
        {
          filename: file.name,
          dataUrl,
          title: editingGallery.title,
          category: editingGallery.category,
          year: editingGallery.year,
          addToGallery: false,
        },
      ]);
      const uploadedUrl = res.uploaded?.[0]?.url;
      if (uploadedUrl) {
        setEditingGallery((prev) => (prev ? { ...prev, imageUrl: uploadedUrl } : null));
      }
      if (onRefreshDbStats && tab === 'database') {
        void onRefreshDbStats();
      }
    } catch (err) {
      setUploadFeedback(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setGalleryEditUploading(false);
    }
  };

  const quickReplaceGalleryCard = async (card: GalleryItem, file: File) => {
    if (!adminToken || !onUpdateGalleryItem || !file.type.startsWith('image/')) return;
    if (adminToken === 'firebase-admin') {
      setUploadFeedback(
        fr
          ? 'En mode Cloud Admin, ouvrez la carte pour coller une URL d’image directe.'
          : 'In Cloud Admin mode, edit the card to paste a direct image URL or sign in with the Management passcode.'
      );
      return;
    }
    setUploadingBusy(true);
    try {
      const dataUrl = await readImageAsDataUrl(file);
      const res = await adminUploadMedia(adminToken, [
        {
          filename: file.name,
          dataUrl,
          title: card.title,
          category: card.category,
          year: card.year,
          addToGallery: false,
        },
      ]);
      const uploadedUrl = res.uploaded?.[0]?.url;
      if (uploadedUrl) {
        await onUpdateGalleryItem(card.id, { imageUrl: uploadedUrl });
        setUploadFeedback(`Replaced image for "${card.title}"`);
      }
    } catch (err) {
      setUploadFeedback(err instanceof Error ? err.message : 'Card image replacement failed.');
    } finally {
      setUploadingBusy(false);
    }
  };

  const handleReplaceAssetFile = async (oldFilename: string, file: File) => {
    if (!onReplaceMedia || !file.type.startsWith('image/')) return;
    setUploadingBusy(true);
    try {
      const dataUrl = await readImageAsDataUrl(file);
      await onReplaceMedia(oldFilename, dataUrl, file.name);
      setUploadFeedback(`Replaced ${oldFilename} across all live slots & gallery!`);
    } catch (err) {
      setUploadFeedback(err instanceof Error ? err.message : 'Media replacement failed.');
    } finally {
      setUploadingBusy(false);
    }
  };

  const toggleGallerySelect = (id: string) => {
    setSelectedGalleryIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleMediaSelect = (name: string) => {
    setSelectedMediaNames((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
  };

  const handleSavePlanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planDraft.title?.trim()) return;
    await onSaveVolunteerPlan(planDraft);
    setPlanDraft({
      title: '',
      badge: 'Tour Role',
      description: '',
      charityName: charities[0]?.name || 'Fondation Musik Helvetia',
      rewardEur: 120,
      rewardPoints: 180,
      merchReward: 'Signed Tour Poster',
      accessReward: 'Soundcheck Access',
      passReward: 'Priority Concert Pass',
      hoursLabel: '4 hours / event',
      spotsLabel: 'Limited slots',
    });
  };

  const handleSaveCharitySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!charityDraft.name?.trim()) return;
    await onSaveCharity(charityDraft);
    setCharityDraft({
      name: '',
      city: 'Paris',
      cause: '',
      impactStat: '',
      description: '',
      imageUrl: 'volunteerGala',
    });
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdateConfig(cfgDraft);
    setCfgSavedNote(fr ? 'Paramètres synchronisés en direct ✓' : 'Platform settings synced live ✓');
    window.setTimeout(() => setCfgSavedNote(''), 2500);
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateAdminCredentials) return;
    setCredError('');
    setCredNote('');
    if (!credEmail.trim() || !credUsername.trim()) {
      setCredError('Admin email and username are required.');
      return;
    }
    if (!credCurrentPass.trim()) {
      setCredError('Enter your current admin password to authorize changes.');
      return;
    }
    if (credNewPass.trim() && credNewPass.trim().length < 6) {
      setCredError('New admin password must be at least 6 characters.');
      return;
    }
    if (credNewPass.trim() && credNewPass !== credConfirmPass) {
      setCredError('New passwords do not match.');
      return;
    }
    setCredBusy(true);
    try {
      await onUpdateAdminCredentials({
        email: credEmail.trim(),
        username: credUsername.trim(),
        currentPassword: credCurrentPass,
        ...(credNewPass.trim() ? { newPassword: credNewPass.trim() } : {}),
      });
      setCredCurrentPass('');
      setCredNewPass('');
      setCredConfirmPass('');
      setCredNote('Admin login credentials updated ✓');
      window.setTimeout(() => setCredNote(''), 3500);
    } catch (err: unknown) {
      setCredError(err instanceof Error ? err.message : 'Unable to update admin credentials.');
    } finally {
      setCredBusy(false);
    }
  };

  const sendReplyForThread = async (senderEmail: string, senderName: string) => {
    const draft = (replyDrafts[senderEmail] || '').trim();
    if (!draft) return;
    await onAdminReplyMessage(senderEmail, senderName, draft);
    setReplyDrafts((prev) => ({ ...prev, [senderEmail]: '' }));
  };

  const navGroups: {
    heading: string;
    items: {
      id: AdminTab;
      label: string;
      icon: React.FC<{ className?: string }>;
      badge?: number;
      badgeTone?: 'green' | 'gold' | 'red';
    }[];
  }[] = [
    {
      heading: fr ? 'Opérations' : 'Operations',
      items: [
        {
          id: 'users',
          label: fr ? 'Membres' : 'Users & Approvals',
          icon: Users,
          badge: pendingUsers.length,
          badgeTone: 'gold',
        },
        {
          id: 'volunteers',
          label: fr ? 'Bénévolat & Causes' : 'Volunteers & Charities',
          icon: HeartHandshake,
          badge: pendingVolunteersCount,
          badgeTone: 'green',
        },
        {
          id: 'alerts',
          label: fr ? 'Alertes Live' : 'Alerts Center',
          icon: Bell,
          badge: unreadAlertsCount,
          badgeTone: 'red',
        },
        {
          id: 'withdrawals',
          label: fr ? 'Retraits' : 'Withdrawals',
          icon: Wallet,
          badge: pendingWithdrawalsCount,
          badgeTone: 'gold',
        },
        {
          id: 'bookings',
          label: fr ? 'Réservations' : 'Bookings',
          icon: Calendar,
          badge: pendingBookingsCount,
          badgeTone: 'gold',
        },
        {
          id: 'messages',
          label: fr ? 'Support' : 'Support Chat',
          icon: MessageSquare,
          badge: unreadMessagesCount,
          badgeTone: 'red',
        },
      ],
    },
    {
      heading: fr ? 'Contenu & Médias' : 'Content & Media',
      items: [
        {
          id: 'gallery',
          label: fr ? 'Médias & Bannières' : 'Media & Banners',
          icon: ImagePlus,
        },
        {
          id: 'cms',
          label: fr ? 'Contenu & Tournée' : 'Content & Tour Dates',
          icon: FileText,
        },
      ],
    },
    {
      heading: fr ? 'Système' : 'System',
      items: [
        {
          id: 'webhooks',
          label: fr ? 'Automatisations' : 'Automations',
          icon: Webhook,
        },
        {
          id: 'database',
          label: fr ? 'Stockage & Sauvegardes' : 'Storage & Backups',
          icon: Database,
        },
        {
          id: 'settings',
          label: fr ? 'Configuration' : 'Platform Settings',
          icon: Settings,
        },
      ],
    },
  ];

  const activeNavMeta = navGroups
    .flatMap((g) => g.items)
    .find((item) => item.id === tab);

  const selectTab = (next: AdminTab) => {
    setTab(next);
    setMobileDrawerOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderBadgeClass = (tone?: 'green' | 'gold' | 'red') => {
    if (tone === 'green') return 'bg-[var(--accent-green)] text-[#0a0a0c]';
    if (tone === 'red') return 'bg-[#ff2e63] text-white';
    return 'bg-[var(--gold)] text-[#0a0a0c]';
  };

  const renderNavLinks = () => (
    <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Admin Navigation">
      {navGroups.map((group) => (
        <div key={group.heading} className="space-y-1">
          <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">
            {group.heading}
          </div>
          {group.items.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs sm:text-[13px] cursor-pointer border transition-all ${
                  active
                    ? 'bg-[#6b4c8a] border-[#6b4c8a] text-white font-semibold shadow-sm'
                    : 'bg-transparent border-transparent text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--bg-card)]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`min-w-[20px] h-[20px] px-1.5 rounded-full font-mono-num text-[10px] font-bold inline-flex items-center justify-center shrink-0 ${
                      active ? 'bg-white text-[#23192f]' : renderBadgeClass(item.badgeTone)
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex flex-col lg:flex-row">
      {/* Desktop Sticky Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-[260px] shrink-0 sticky top-0 h-screen border-r border-[var(--line)] bg-[var(--bg-alt)]">
        <div className="px-5 py-5 border-b border-[var(--line)]">
          <div className="font-serif-display text-xl text-[var(--text)]">
            STEPHAN <span className="text-[var(--gold)]">EICHER</span>
          </div>
          <div className="text-[11px] text-[var(--muted)] mt-0.5">
            {fr ? 'Bureau Management' : 'Management Desk'}
          </div>
        </div>

        {renderNavLinks()}

        <div className="p-3 border-t border-[var(--line)] space-y-2">
          <button
            type="button"
            onClick={onBackToSite}
            className="w-full px-3.5 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg-card)] text-xs text-[var(--text)] hover:border-[var(--gold)] cursor-pointer transition-colors"
          >
            {fr ? '← Voir le site public' : '← Back to Public Site'}
          </button>
          <button
            type="button"
            onClick={onAdminLogout}
            className="w-full px-3.5 py-2 rounded-xl border border-[#8a3a3a]/60 bg-[#8a3a3a]/15 text-xs text-red-400 cursor-pointer hover:bg-[#8a3a3a]/25 transition-colors"
          >
            {fr ? 'Déconnexion Admin' : 'Sign Out'}
          </button>
        </div>
      </aside>

      {/* Mobile Sticky Top Header */}
      <header className="lg:hidden sticky top-0 z-[260] border-b border-[var(--line)] bg-[var(--bg-alt)]/95 backdrop-blur-md px-3.5 py-2.5 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            aria-label="Open admin menu"
            onClick={() => setMobileDrawerOpen(true)}
            className="w-9 h-9 rounded-xl border border-[var(--line)] bg-[var(--bg-card)] flex items-center justify-center text-[var(--text)] cursor-pointer shrink-0"
          >
            <Menu className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <div className="font-serif-display text-sm sm:text-base leading-tight text-[var(--text)] truncate">
              STEPHAN <span className="text-[var(--gold)]">EICHER</span>
            </div>
            <div className="text-[11px] text-[var(--muted)] truncate">
              {activeNavMeta?.label || 'Admin'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            aria-label="Open alerts"
            onClick={() => selectTab('alerts')}
            className="relative w-9 h-9 rounded-xl border border-[var(--line)] bg-[var(--bg-card)] flex items-center justify-center text-[var(--gold)] cursor-pointer shrink-0"
          >
            <Bell className="w-4 h-4" />
            {unreadAlertsCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#ff2e63] text-white font-mono-num text-[10px] font-bold inline-flex items-center justify-center">
                {unreadAlertsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onBackToSite}
            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-[var(--line)] bg-[var(--bg-card)] text-xs font-medium text-[var(--text)] cursor-pointer whitespace-nowrap shrink-0"
          >
            {fr ? 'Site' : 'Site'}
          </button>
        </div>
      </header>

      {/* Mobile Slide-Over Drawer */}
      {mobileDrawerOpen && (
        <div
          className="lg:hidden fixed inset-0 z-[320] bg-black/70 backdrop-blur-sm flex"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileDrawerOpen(false);
          }}
        >
          <div className="w-[280px] max-w-[85vw] h-full bg-[var(--bg-alt)] border-r border-[var(--line)] flex flex-col shadow-2xl">
            <div className="px-4 py-4 border-b border-[var(--line)] flex items-center justify-between">
              <div>
                <div className="font-serif-display text-lg text-[var(--text)]">
                  STEPHAN <span className="text-[var(--gold)]">EICHER</span>
                </div>
                <div className="text-[11px] text-[var(--muted)]">
                  {fr ? 'Navigation Admin' : 'Admin Navigation'}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close admin menu"
                onClick={() => setMobileDrawerOpen(false)}
                className="w-8 h-8 rounded-full border border-[var(--line)] bg-transparent text-[var(--muted)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {renderNavLinks()}

            <div className="p-3 border-t border-[var(--line)] space-y-2">
              <div className="flex flex-wrap items-center gap-2 pb-1">
                <PWAInstallButton lang={lang} />
                {onTogglePush && (
                  <PushAlertToggle
                    isSubscribed={pushSubscribed}
                    busy={pushBusy}
                    onToggle={onTogglePush}
                    lang={lang}
                  />
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  onBackToSite();
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--line)] bg-[var(--bg-card)] text-xs text-[var(--text)] cursor-pointer"
              >
                {fr ? '← Voir le site public' : '← Back to Public Site'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileDrawerOpen(false);
                  onAdminLogout();
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#8a3a3a]/60 bg-[#8a3a3a]/15 text-xs text-red-400 cursor-pointer"
              >
                {fr ? 'Déconnexion' : 'Sign Out'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Desktop Top Action Bar */}
        <div className="hidden lg:flex items-center justify-between gap-4 border-b border-[var(--line)] bg-[var(--bg-alt)]/80 backdrop-blur-md px-8 py-4 sticky top-0 z-[240]">
          <div>
            <h1 className="font-serif-display text-2xl text-[var(--text)] leading-tight">
              {activeNavMeta?.label || 'Management Desk'}
            </h1>
            <p className="text-xs text-[var(--muted)]">
              {fr
                ? 'Chaque mise à jour est sauvegardée automatiquement et synchronisée en direct sur toute la plateforme.'
                : 'Every update is saved automatically and reflected across the entire platform in real time.'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton lang={lang} />
            {onTogglePush && (
              <PushAlertToggle
                isSubscribed={pushSubscribed}
                busy={pushBusy}
                onToggle={onTogglePush}
                lang={lang}
              />
            )}
            <button
              type="button"
              onClick={() => selectTab('cms')}
              className="px-3.5 py-2 rounded-full border border-[var(--line)] bg-[var(--bg-card)] text-xs text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer hover:border-[var(--gold)] whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5 text-[var(--gold)]" />
              <span>{fr ? 'Textes & Tournée' : 'Content & Tour'}</span>
            </button>
            <button
              type="button"
              onClick={() => selectTab('database')}
              className="px-3.5 py-2 rounded-full border border-[var(--line)] bg-[var(--bg-card)] text-xs text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer hover:border-[#06B6D4] whitespace-nowrap"
            >
              <Database className="w-3.5 h-3.5 text-[#06B6D4]" />
              <span>{fr ? 'Stockage' : 'Storage'}</span>
            </button>
            <button
              type="button"
              onClick={() => selectTab('alerts')}
              className="relative px-3.5 py-2 rounded-full border border-[var(--line)] bg-[var(--bg-card)] text-xs text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer hover:border-[var(--gold)]"
            >
              <Bell className="w-3.5 h-3.5 text-[var(--gold)]" />
              <span>{fr ? 'Alertes' : 'Alerts'}</span>
              {unreadAlertsCount > 0 && (
                <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#ff2e63] text-white font-mono-num text-[10px] font-bold inline-flex items-center justify-center">
                  {unreadAlertsCount}
                </span>
              )}
            </button>
          </div>
        </div>

        <main className="w-full max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8 pb-24 lg:pb-12 space-y-6 lg:space-y-8">
          {(cloudAdminPaused || adminToken === 'firebase-admin' && !cloudAdminConnected) ? (
            <div className="bg-[var(--bg-card)] border border-[var(--gold)]/60 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-lg">
              <div className="space-y-1">
                <div className="text-sm font-semibold text-[var(--text)] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[var(--gold)]" />
                  <span>
                    {fr
                      ? 'Session Cloud Admin en pause'
                      : 'Cloud Firestore Admin Session Reconnect Needed'}
                  </span>
                </div>
                <p className="text-xs text-[var(--muted)] leading-relaxed">
                  {fr
                    ? 'Une session membre a remplacé votre session Google Admin dans ce navigateur. Reconnectez votre compte Google Admin en un clic (vos données sont intactes).'
                    : 'Another member account was used on this browser. Reconnect with your verified Google Admin account in one click—all members and account data remain safely saved.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onConnectCloudAdmin && (
                  <button
                    type="button"
                    onClick={() => void onConnectCloudAdmin()}
                    className="px-4 py-2 rounded-xl bg-[var(--gold)] text-[#0a0a0c] text-xs font-semibold border-0 cursor-pointer hover:opacity-95"
                  >
                    {fr ? 'Reconnecter Cloud Admin' : 'Reconnect Google Cloud Admin'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onAdminLogout}
                  className="px-3.5 py-2 rounded-xl border border-[var(--line)] bg-transparent text-xs text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                >
                  {fr ? 'Utiliser mot de passe' : 'Switch to Passcode'}
                </button>
              </div>
            </div>
          ) : !cloudAdminConnected ? (
            <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[var(--muted)]">
                <strong className="text-[var(--text)]">
                  {fr ? 'Mode Serveur Local :' : 'Local Server Mode:'}
                </strong>{' '}
                {fr
                  ? 'Connectez Google Cloud Admin pour gérer les membres inscrits sur Cloud Firestore.'
                  : 'Connect Google Cloud Admin to view and edit cross-device Cloud Firestore members & withdrawals.'}
              </div>
              {onConnectCloudAdmin && (
                <button
                  type="button"
                  onClick={() => void onConnectCloudAdmin()}
                  className="px-3.5 py-1.5 rounded-xl bg-[var(--gold)]/15 border border-[var(--gold)]/45 text-[var(--gold)] text-xs font-semibold cursor-pointer hover:bg-[var(--gold)]/25 whitespace-nowrap"
                >
                  {fr ? 'Connecter Cloud Admin' : 'Connect Google Cloud Admin'}
                </button>
              )}
            </div>
          ) : (
            <div className="bg-[var(--bg-card)] border border-[var(--accent-green)]/35 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[var(--accent-green)] font-medium flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>
                  {fr
                    ? 'Cloud Firestore Connecté · Membres, retraits et contenu synchronisés sur tous les appareils'
                    : 'Cloud Firestore Connected · Members, withdrawals, and platform content synced across all devices'}
                </span>
              </div>
              {onSyncCloudShowcase && (
                <button
                  type="button"
                  onClick={() => void onSyncCloudShowcase()}
                  className="px-3 py-1 rounded-lg border border-[var(--line)] bg-[var(--bg-alt)] text-[11px] text-[var(--text)] hover:border-[var(--gold)] cursor-pointer"
                >
                  {fr ? 'Publier vers le Cloud' : 'Sync Showcase to Cloud'}
                </button>
              )}
            </div>
          )}

          {overviewLoading && users.length === 0 && bookings.length === 0 ? (
            <AdminDataSkeleton />
          ) : (
            <>
          {/* Animated KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
            <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-4 sm:p-5">
              <div className="text-[11px] sm:text-xs text-[var(--muted)] mb-1">
                {fr ? 'Approbations' : 'Pending Sign-Ups'}
              </div>
              <div className="text-2xl sm:text-3xl font-mono-num text-[var(--warning)]">
                <AnimatedNumber value={pendingUsers.length} />
              </div>
            </div>
            <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-4 sm:p-5">
              <div className="text-[11px] sm:text-xs text-[var(--muted)] mb-1">
                {fr ? 'Membres Totaux' : 'Total Members'}
              </div>
              <div className="text-2xl sm:text-3xl font-mono-num text-[var(--accent-green)]">
                <AnimatedNumber value={users.length} />
              </div>
            </div>
            <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-4 sm:p-5">
              <div className="text-[11px] sm:text-xs text-[var(--muted)] mb-1">
                {fr ? 'Bénévoles' : 'Volunteer Apps'}
              </div>
              <div className="text-2xl sm:text-3xl font-mono-num text-[#06B6D4]">
                <AnimatedNumber value={volunteers.length} />
              </div>
            </div>
            <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-4 sm:p-5">
              <div className="text-[11px] sm:text-xs text-[var(--muted)] mb-1">
                {fr ? 'Réservations' : 'Bookings'}
              </div>
              <div className="text-2xl sm:text-3xl font-mono-num text-[var(--text)]">
                <AnimatedNumber value={bookings.length} />{' '}
                <span className="text-[11px] text-[var(--warning)]">({pendingBookingsCount})</span>
              </div>
            </div>
            <div className="col-span-2 lg:col-span-1 bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-4 sm:p-5">
              <div className="text-[11px] sm:text-xs text-[var(--muted)] mb-1">
                {fr ? 'Messages non lus' : 'Unread Requests'}
              </div>
              <div className="text-2xl sm:text-3xl font-mono-num text-[var(--gold)]">
                <AnimatedNumber value={unreadMessagesCount} />
              </div>
            </div>
          </div>

          {/* Quick Operations Control Bar */}
          <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--gold)] px-1">
              {fr ? 'Contrôles Rapides' : 'Quick Controls'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => selectTab('bookings')}
                className="px-3 py-1.5 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] hover:border-[var(--gold)] text-xs text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Ticket className="w-3.5 h-3.5 text-[var(--gold)]" />
                <span>
                  {fr ? 'Billets & Reçus' : 'Issue Tickets'} ({pendingBookingsCount})
                </span>
              </button>
              <button
                type="button"
                onClick={() => selectTab('volunteers')}
                className="px-3 py-1.5 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] hover:border-[var(--accent-green)] text-xs text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <HeartHandshake className="w-3.5 h-3.5 text-[var(--accent-green)]" />
                <span>
                  {fr ? 'Cartes 3D Bénévoles' : '3D Volunteer Passes'} ({pendingVolunteersCount})
                </span>
              </button>
              <button
                type="button"
                onClick={() => selectTab('webhooks')}
                className="px-3 py-1.5 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] hover:border-[#06B6D4] text-xs text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Webhook className="w-3.5 h-3.5 text-[#06B6D4]" />
                <span>
                  {fr ? 'Automatisations' : 'Automations'} {config.webhookUrl ? 'Active' : 'Setup'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => selectTab('gallery')}
                className="px-3 py-1.5 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] hover:border-[var(--gold)] text-xs text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5 text-[var(--gold)]" />
                <span>{fr ? 'Images & Bannières' : 'Upload Banners'}</span>
              </button>
              <button
                type="button"
                onClick={() => selectTab('cms')}
                className="px-3 py-1.5 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] hover:border-[var(--gold)] text-xs text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[var(--gold)]" />
                <span>{fr ? 'Textes & Tournée' : 'Edit Site Copy'}</span>
              </button>
            </div>
          </div>

          {/* WEBHOOKS AUTOMATION HUB TAB */}
          {tab === 'webhooks' && adminToken && (
            <AdminWebhookPanel
              lang={lang}
              config={config}
              logs={webhookLogs}
              loadingLogs={webhookLogsLoading}
              onSaveConfig={onUpdateConfig}
              onRefreshLogs={loadWebhookLogs}
              onTestWebhook={async (payload) => {
                if (adminToken === 'firebase-admin') {
                  return {
                    ok: false,
                    statusCode: 0,
                    latencyMs: 0,
                    errorMessage: fr
                      ? 'Connectez-vous avec le mot de passe Management pour tester les webhooks serveur.'
                      : 'Sign in with the Management passcode to run server-side webhook tests.',
                  };
                }
                return adminTestWebhook(adminToken, payload);
              }}
            />
          )}

          {/* CMS & TOUR DATES MANAGER TAB */}
          {tab === 'cms' && onSaveCms && onResetCms && onSaveTourDate && onDeleteTourDate && (
            <AdminCmsPanel
              lang={lang}
              cmsContent={cmsContent}
              tourDates={tourDates}
              onSaveCms={onSaveCms}
              onResetCms={onResetCms}
              onSaveTourDate={onSaveTourDate}
              onDeleteTourDate={onDeleteTourDate}
            />
          )}

          {/* DATABASE & STORAGE BACKEND TAB */}
          {tab === 'database' && onRefreshDbStats && onExportDbJson && (
            <AdminDatabasePanel
              lang={lang}
              stats={dbStats}
              loading={dbStatsLoading}
              cloudAdminConnected={cloudAdminConnected}
              cloudStatus={cloudStatus}
              onConnectCloudAdmin={onConnectCloudAdmin}
              onSyncCloudShowcase={onSyncCloudShowcase}
              onRefresh={onRefreshDbStats}
              onExportJson={onExportDbJson}
            />
          )}

        {/* ALERTS TAB: Live Multi-Channel Admin Notification Center */}
        {tab === 'alerts' && (
          <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-serif-display text-2xl text-[var(--text)] flex items-center gap-2">
                  <Bell className="w-5 h-5 text-[var(--gold)]" />
                  <span>{fr ? 'Centre d’Alertes en Temps Réel' : 'Live Notification Center'}</span>
                </h3>
                <p className="text-xs text-[var(--muted)] mt-1">
                  {fr
                    ? 'Alertes instantanées dans votre bureau Management, notifications push et relais silencieux.'
                    : 'Instant alerts across Management Desk, push notifications, and quiet background forwarding.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {onTestNotification && (
                  <button
                    type="button"
                    onClick={() => void onTestNotification()}
                    className="px-4 py-2 rounded-xl border border-[var(--gold)]/55 text-[var(--gold)] bg-transparent text-xs font-semibold cursor-pointer hover:bg-[var(--gold)]/10"
                  >
                    Send Test Alert
                  </button>
                )}
                {onMarkNotificationsRead && unreadAlertsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void onMarkNotificationsRead()}
                    className="px-4 py-2 rounded-xl bg-[var(--accent-green)] text-[#0a0a0c] text-xs font-semibold border-0 cursor-pointer"
                  >
                    Mark All Read
                  </button>
                )}
              </div>
            </div>

            {notifications.length === 0 ? (
              <div className="text-sm text-[var(--muted)] py-8 text-center">
                No notifications recorded yet. Volunteer submissions, member sign-ups, support messages, and withdrawal requests will appear here immediately.
              </div>
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {notifications.map((n) => (
                  <div key={n.id} className="py-4 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-[var(--text)]">{n.title}</div>
                        <div className="text-xs text-[var(--muted)]">
                          {n.senderName} · {n.senderEmail} · {n.createdAt.slice(0, 16).replace('T', ' ')}
                        </div>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full border border-[var(--line)] bg-[var(--bg-alt)] text-[10px] font-mono-num uppercase text-[var(--gold)]">
                        {n.kind}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text)]/90 whitespace-pre-line leading-relaxed">
                      {n.body}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--accent-green)]">
                      <span>Channels:</span>
                      {n.channels.map((ch) => (
                        <span key={ch} className="text-[var(--muted)]">{ch}</span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 1: USERS & FULL MEMBER CRUD */}
        {tab === 'users' && (
          <div className="space-y-6">
            {pendingUsers.length > 0 && (
              <div className="bg-[var(--bg-card)] border border-[var(--warning)]/60 rounded-2xl p-6 space-y-4">
                <div className="font-serif-display text-xl text-[var(--text)]">
                  {fr
                    ? `Demandes en attente — Dépôt automatique €${config.welcomeBonusAmount}`
                    : `Pending Sign-Up Approvals — Auto-Deposit €${config.welcomeBonusAmount}`}
                </div>
                <div className="divide-y divide-[var(--line)]">
                  {pendingUsers.map((u) => (
                    <div
                      key={u.id}
                      onClick={() => openEditUserModal(u)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openEditUserModal(u);
                        }
                      }}
                      className="py-3.5 px-2 -mx-2 rounded-xl flex flex-wrap items-center justify-between gap-4 hover:bg-[var(--bg-alt)]/60 cursor-pointer transition-colors"
                    >
                      <div>
                        <strong className="text-sm text-[var(--text)] hover:text-[var(--gold)] transition-colors">
                          {u.name}
                        </strong>
                        <div className="text-xs text-[var(--muted)]">
                          {u.email} · {u.city || 'Europe'} · {u.preferredLang.toUpperCase()} /{' '}
                          {u.preferredCurrency}
                        </div>
                      </div>
                      <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => void onApproveUser(u.id)}
                          className="px-4 py-2 rounded-xl bg-[var(--accent-green)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer hover:opacity-90"
                        >
                          {fr
                            ? `Approuver & Créditer €${config.welcomeBonusAmount}`
                            : `Approve & Credit €${config.welcomeBonusAmount}`}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteUser(u.id)}
                          className="px-3 py-2 rounded-xl border border-[var(--line)] text-xs text-[var(--muted)] hover:text-red-400 bg-transparent cursor-pointer"
                        >
                          {fr ? 'Refuser' : 'Decline'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Add Member Form */}
            <form
              onSubmit={handleAddUserSubmit}
              className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-6 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
            >
              <div>
                <label className="block text-xs text-[var(--muted)] mb-1">
                  {fr ? 'Nom complet' : 'Full Name'}
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Claire Moreau"
                  className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--muted)] mb-1">Email</label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="claire@bern-kultur.ch"
                  className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--muted)] mb-1">
                  {fr ? 'Ville' : 'City'}
                </label>
                <input
                  type="text"
                  value={newCity}
                  onChange={(e) => setNewCity(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--muted)] mb-1">
                  {fr ? 'Mot de passe' : 'Password'}
                </label>
                <input
                  type="password"
                  value={newPass}
                  onChange={(e) => setNewPass(e.target.value)}
                  placeholder="••••••"
                  className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                />
              </div>
              <button
                type="submit"
                className="py-2.5 px-4 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer"
              >
                + {fr ? `Créer (+€${config.welcomeBonusAmount})` : `Create (+€${config.welcomeBonusAmount})`}
              </button>
              {userFormFeedback && (
                <div className="sm:col-span-5 text-xs text-red-400">{userFormFeedback}</div>
              )}
            </form>

            {/* Search & Full User Directory Table */}
            <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-6 space-y-4 overflow-x-auto">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-serif-display text-lg text-[var(--text)]">
                    {fr ? 'Annuaire & Édition des Membres' : 'Member Directory & Full Editor'}
                  </h3>
                  <p className="text-[11px] text-[var(--muted)]">
                    {fr
                      ? 'Cliquez sur n’importe quel membre pour consulter son profil complet, ses transactions et modifier son mot de passe.'
                      : 'Click any member row to view full profile, activity, balances & password controls.'}
                  </p>
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder={fr ? 'Filtrer par nom, email…' : 'Search name, email, city…'}
                    className="w-full pl-8 pr-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
                  />
                </div>
              </div>

              <table className="w-full min-w-[780px] border-collapse">
                <thead>
                  <tr className="border-b border-[var(--line)] text-left text-xs text-[var(--muted)]">
                    <th className="py-3 font-medium">ID</th>
                    <th className="py-3 font-medium">{fr ? 'Membre' : 'Member'}</th>
                    <th className="py-3 font-medium">{fr ? 'Locale' : 'Locale'}</th>
                    <th className="py-3 font-medium">{fr ? 'Statut' : 'Status'}</th>
                    <th className="py-3 font-medium">{fr ? 'Solde / PTS' : 'Balance / PTS'}</th>
                    <th className="py-3 font-medium">{fr ? 'Bénévolat' : 'Volunteers'}</th>
                    <th className="py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)] text-sm">
                  {filteredUsers.map((u) => (
                    <tr
                      key={u.id}
                      onClick={() => openEditUserModal(u)}
                      className="cursor-pointer hover:bg-[var(--bg-alt)]/65 transition-colors"
                    >
                      <td className="py-3.5 font-mono-num text-[var(--muted)]">
                        #{String(u.id).padStart(4, '0')}
                      </td>
                      <td className="py-3.5">
                        <div className="font-medium text-[var(--text)] hover:text-[var(--gold)] transition-colors">
                          {u.name}
                        </div>
                        <div className="text-xs text-[var(--muted)]">
                          {u.email} · {u.city}
                        </div>
                      </td>
                      <td className="py-3.5 font-mono-num text-xs text-[var(--muted)]">
                        {u.preferredLang.toUpperCase()} · {u.preferredCurrency}
                      </td>
                      <td className="py-3.5 text-xs">
                        {u.approved ? (
                          <span className="text-[var(--accent-green)] font-semibold">
                            ✓ {fr ? 'Approuvé' : 'Approved'}
                          </span>
                        ) : (
                          <span className="text-[var(--warning)] font-semibold">
                            {fr ? 'En attente' : 'Pending'}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 font-mono-num">
                        <div>{formatMoney(u.balance, currency, false)}</div>
                        <div className="text-[11px] text-[var(--gold)]">{u.points} PTS</div>
                      </td>
                      <td className="py-3.5 text-xs font-mono-num text-[#06B6D4]">
                        <div>{u.volunteerCount || 0} {fr ? 'missions' : 'runs'}</div>
                        <div className="text-[11px] text-[var(--muted)]">
                          {u.checkInStreak || 0}d streak · Lv.{u.level || 1} · {u.memberCode || `SE-${u.id}`}
                        </div>
                        {u.badges && u.badges.length > 0 && (
                          <div className="text-[10px] text-[var(--gold)] truncate max-w-[180px]">
                            {u.badges.join(' · ')}
                          </div>
                        )}
                      </td>
                      <td
                        className="py-3.5 text-right space-x-1.5 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {!u.approved && (
                          <button
                            type="button"
                            onClick={() => void onApproveUser(u.id)}
                            className="px-2.5 py-1 rounded-lg bg-[var(--accent-green)] text-[#0a0a0c] text-xs font-semibold border-0 cursor-pointer"
                          >
                            +€{config.welcomeBonusAmount}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditUserModal(u)}
                          className="px-2.5 py-1 rounded-lg border border-[var(--gold)]/50 text-xs text-[var(--gold)] bg-transparent hover:bg-[var(--gold)]/10 cursor-pointer inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>{fr ? 'Modifier' : 'Edit'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onAdjustUserBalance(u.id, 100)}
                          className="px-2 py-1 rounded-lg border border-[var(--line)] text-xs text-[var(--text)] bg-transparent cursor-pointer"
                        >
                          +100
                        </button>
                        <button
                          type="button"
                          onClick={() => void onAdjustUserBalance(u.id, -100)}
                          className="px-2 py-1 rounded-lg border border-[var(--line)] text-xs text-[var(--text)] bg-transparent cursor-pointer"
                        >
                          -100
                        </button>
                        {confirmDeleteUserId === u.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              void onDeleteUser(u.id);
                              setConfirmDeleteUserId(null);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#8a3a3a] text-white text-xs border-0 cursor-pointer"
                          >
                            {fr ? 'Confirmer' : 'Confirm'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUserId(u.id)}
                            className="px-2 py-1 rounded-lg border border-[var(--line)] text-xs text-[var(--muted)] hover:text-red-400 bg-transparent cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5 inline" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: VOLUNTEERS, PLANS & CHARITIES CRUD + GMAIL REPLY */}
        {tab === 'volunteers' && (
          <div className="space-y-8">
            {/* Incoming Volunteer Applications */}
            <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-serif-display text-xl text-[var(--text)]">
                  {fr ? 'Candidatures Bénévoles Reçues' : 'Incoming Volunteer Submissions'}
                </h3>
                <span className="text-xs font-mono-num text-[var(--accent-green)]">
                  {volunteers.length} {fr ? 'dossiers' : 'submissions'}
                </span>
              </div>

              {volunteers.length === 0 ? (
                <p className="text-sm text-[var(--muted)] py-6 text-center">
                  {fr ? 'Aucune candidature bénévole pour l’instant.' : 'No volunteer applications yet.'}
                </p>
              ) : (
                <div className="space-y-4">
                  {volunteers.map((app) => {
                    const statusVal = volStatusDrafts[app.id] ?? app.status;
                    const replyVal = volReplyDrafts[app.id] ?? app.adminReply;

                    return (
                      <div
                        key={app.id}
                        className="p-5 rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="flex items-center gap-2">
                              <strong className="text-sm text-[var(--text)]">
                                {app.memberName}
                              </strong>
                              <span className="text-xs font-mono-num text-[var(--gold)]">
                                #{app.id}
                              </span>
                            </div>
                            <div className="text-xs text-[var(--muted)]">
                              {app.memberEmail} · {app.phone || '—'} · {app.city}
                            </div>
                            <div className="text-xs text-[var(--accent-green)] mt-1">
                              {app.planTitle} · {app.charityName} · {app.availability}
                              {app.contributionEur > 0 && (
                                <span className="ml-2 font-mono-num text-[var(--gold)]">
                                  · Pledge €{app.contributionEur.toLocaleString('en-US')}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              aria-label={`Volunteer ${app.id} status`}
                              value={statusVal}
                              onChange={(e) =>
                                setVolStatusDrafts((prev) => ({
                                  ...prev,
                                  [app.id]: e.target.value as VolunteerStatus,
                                }))
                              }
                              className="bg-[var(--bg-card)] border border-[var(--line)] rounded-xl px-3 py-1.5 text-xs text-[var(--text)]"
                            >
                              <option value="pending">Pending</option>
                              <option value="approved">Approved</option>
                              <option value="completed">Completed</option>
                            </select>
                          </div>
                        </div>

                        <div className="text-xs text-[var(--muted)]">
                          <strong>Skills:</strong> {app.skills || '—'} · <strong>Notes:</strong>{' '}
                          {app.notes || '—'}
                          {app.accessPassCode && (
                            <span className="ml-2 inline-flex items-center gap-1 font-mono-num text-[var(--accent-green)] font-semibold">
                              · 3D Pass: {app.accessPassCode}
                            </span>
                          )}
                        </div>

                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void onUpdateVolunteerApp(app.id, statusVal, replyVal);
                          }}
                          className="flex flex-wrap items-center gap-2 pt-1"
                        >
                          <input
                            type="text"
                            value={replyVal}
                            onChange={(e) =>
                              setVolReplyDrafts((prev) => ({ ...prev, [app.id]: e.target.value }))
                            }
                            placeholder={
                              fr
                                ? 'Réponse visible dans le tableau de bord du membre…'
                                : 'In-app reply shown inside member dashboard…'
                            }
                            className="flex-1 min-w-[220px] px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
                          />
                          {app.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => {
                                setVolStatusDrafts((prev) => ({ ...prev, [app.id]: 'approved' }));
                                void onUpdateVolunteerApp(
                                  app.id,
                                  'approved',
                                  replyVal || 'Accreditation approved — 3D Volunteer Pass unlocked.'
                                );
                              }}
                              className="px-3.5 py-2 rounded-xl bg-[var(--accent-green)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer inline-flex items-center gap-1.5"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{fr ? 'Approuver & Carte 3D' : 'Approve & Issue 3D Pass'}</span>
                            </button>
                          )}
                          {(app.status === 'approved' || app.status === 'completed' || app.accessPassCode) && (
                            <>
                              <button
                                type="button"
                                onClick={() => setPreviewVolPass(app)}
                                className="px-3.5 py-2 rounded-xl border border-[var(--gold)]/55 text-[var(--gold)] bg-transparent text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 hover:bg-[var(--gold)]/10"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                <span>{fr ? 'Carte 3D' : 'View 3D Pass'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => downloadVolunteerPassPng(app)}
                                className="px-3 py-2 rounded-xl border border-[var(--line)] text-[var(--text)] bg-transparent text-xs cursor-pointer inline-flex items-center gap-1.5 hover:border-[var(--accent-green)]"
                              >
                                <Download className="w-3.5 h-3.5 text-[var(--accent-green)]" />
                                <span>PNG</span>
                              </button>
                            </>
                          )}
                          <button
                            type="submit"
                            className="px-4 py-2 rounded-xl bg-[#6b4c8a] text-white font-semibold text-xs border-0 cursor-pointer"
                          >
                            {fr ? 'Enregistrer & Notifier' : 'Save & Reply'}
                          </button>
                        </form>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Volunteer Plans CRUD */}
            <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-6 space-y-5">
              <h3 className="font-serif-display text-xl text-[var(--text)]">
                {fr ? 'Plans Bénévoles (CRUD)' : 'Volunteer Plans Manager'}
              </h3>

              <form
                onSubmit={handleSavePlanSubmit}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-[var(--bg-alt)] p-4 rounded-2xl border border-[var(--line)]"
              >
                <input
                  type="text"
                  required
                  value={planDraft.title || ''}
                  onChange={(e) => setPlanDraft({ ...planDraft, title: e.target.value })}
                  placeholder="Plan Title (e.g. Backstage Steward)"
                  className="px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
                />
                <input
                  type="text"
                  value={planDraft.charityName || ''}
                  onChange={(e) => setPlanDraft({ ...planDraft, charityName: e.target.value })}
                  placeholder="Charity Partner"
                  className="px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
                />
                <input
                  type="number"
                  value={planDraft.rewardEur ?? 120}
                  onChange={(e) =>
                    setPlanDraft({ ...planDraft, rewardEur: Number(e.target.value) || 0 })
                  }
                  placeholder="Reward EUR"
                  className="px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
                />
                <input
                  type="number"
                  value={planDraft.rewardPoints ?? 180}
                  onChange={(e) =>
                    setPlanDraft({ ...planDraft, rewardPoints: Number(e.target.value) || 0 })
                  }
                  placeholder="Stage PTS"
                  className="px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
                />
                <input
                  type="text"
                  value={planDraft.merchReward || ''}
                  onChange={(e) => setPlanDraft({ ...planDraft, merchReward: e.target.value })}
                  placeholder="Merchandise Reward"
                  className="px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
                />
                <input
                  type="text"
                  value={planDraft.accessReward || ''}
                  onChange={(e) => setPlanDraft({ ...planDraft, accessReward: e.target.value })}
                  placeholder="Exclusive Access Perk"
                  className="px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
                />
                <input
                  type="text"
                  value={planDraft.passReward || ''}
                  onChange={(e) => setPlanDraft({ ...planDraft, passReward: e.target.value })}
                  placeholder="Event Pass Reward"
                  className="px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer inline-flex items-center justify-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{planDraft.id ? 'Update Plan' : 'Add Volunteer Plan'}</span>
                </button>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {volunteerPlans.map((p) => (
                  <div
                    key={p.id}
                    className="p-4 rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex justify-between text-xs text-[var(--gold)]">
                        <span>{p.badge}</span>
                        <span className="font-mono-num">
                          +{p.rewardEur}€ / +{p.rewardPoints} PTS
                        </span>
                      </div>
                      <strong className="block text-base text-[var(--text)] mt-1">{p.title}</strong>
                      <div className="text-xs text-[var(--muted)] mt-1">
                        {p.charityName} · {p.merchReward}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setPlanDraft(p)}
                        className="px-3 py-1 rounded-lg border border-[var(--line)] text-xs text-[var(--text)] bg-transparent cursor-pointer"
                      >
                        {fr ? 'Éditer' : 'Edit'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteVolunteerPlan(p.id)}
                        className="px-3 py-1 rounded-lg border border-[var(--line)] text-xs text-red-400 bg-transparent cursor-pointer"
                      >
                        {fr ? 'Supprimer' : 'Delete'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Partner Charities CRUD */}
            <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-6 space-y-5">
              <h3 className="font-serif-display text-xl text-[var(--text)]">
                {fr ? 'Associations Partenaires (CRUD)' : 'Partner Charities Manager'}
              </h3>

              <form
                onSubmit={handleSaveCharitySubmit}
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 bg-[var(--bg-alt)] p-4 rounded-2xl border border-[var(--line)]"
              >
                <input
                  type="text"
                  required
                  value={charityDraft.name || ''}
                  onChange={(e) => setCharityDraft({ ...charityDraft, name: e.target.value })}
                  placeholder="Charity Name"
                  className="px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
                />
                <input
                  type="text"
                  value={charityDraft.city || ''}
                  onChange={(e) => setCharityDraft({ ...charityDraft, city: e.target.value })}
                  placeholder="City"
                  className="px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
                />
                <input
                  type="text"
                  value={charityDraft.cause || ''}
                  onChange={(e) => setCharityDraft({ ...charityDraft, cause: e.target.value })}
                  placeholder="Cause Focus"
                  className="px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
                />
                <input
                  type="text"
                  value={charityDraft.impactStat || ''}
                  onChange={(e) => setCharityDraft({ ...charityDraft, impactStat: e.target.value })}
                  placeholder="Impact Stat (e.g. 240+ Youth)"
                  className="px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
                />
                <select
                  value={charityDraft.imageUrl || 'volunteerGala'}
                  onChange={(e) => setCharityDraft({ ...charityDraft, imageUrl: e.target.value })}
                  className="px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
                >
                  <option value="volunteerGala">Charity Gala Stage</option>
                  <option value="volunteerCrew">Backstage Crew</option>
                  <option value="volunteerMerch">VIP Merch & Vinyls</option>
                  <option value="alpineStudio">Alpine Studio</option>
                </select>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[var(--accent-green)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer"
                >
                  {charityDraft.id ? 'Update Charity' : '+ Save Partner Charity'}
                </button>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {charities.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] overflow-hidden flex flex-col justify-between"
                  >
                    <img
                      src={resolveMediaUrl(c.imageUrl)}
                      alt={c.name}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-32 object-cover"
                    />
                    <div className="p-4 space-y-2">
                      <div className="text-xs text-[var(--gold)]">
                        {c.city} · {c.impactStat}
                      </div>
                      <strong className="block text-sm text-[var(--text)]">{c.name}</strong>
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setCharityDraft(c)}
                          className="px-2.5 py-1 rounded-lg border border-[var(--line)] text-xs text-[var(--text)] bg-transparent cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteCharity(c.id)}
                          className="px-2.5 py-1 rounded-lg border border-[var(--line)] text-xs text-red-400 bg-transparent cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2B: WITHDRAWALS DESK */}
        {tab === 'withdrawals' && (
          <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wallet className="w-5 h-5 text-[var(--gold)]" />
                <h3 className="font-serif-display text-xl">
                  {fr ? 'Demandes de Retrait (Min €10 000)' : `Member Withdrawal Requests (Min €${config.minWithdrawalEur.toLocaleString('en-US')})`}
                </h3>
              </div>
              <span className="text-xs font-mono-num text-[var(--muted)]">
                {withdrawals.length} total · {pendingWithdrawalsCount} pending
              </span>
            </div>

            {withdrawals.length === 0 ? (
              <p className="text-sm text-[var(--muted)] py-8 text-center">
                No withdrawal requests submitted yet.
              </p>
            ) : (
              <div className="space-y-3">
                {withdrawals.map((w) => (
                  <div
                    key={w.id}
                    className="p-4 rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] flex flex-col gap-3"
                  >
                    <div className="flex flex-wrap justify-between items-start gap-3">
                      <div>
                        <strong className="text-sm">
                          {w.userName} ({w.userEmail})
                        </strong>
                        <div className="text-xs text-[var(--muted)] font-mono-num mt-0.5">
                          {w.method} · {w.destination}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-mono-num text-lg font-semibold text-[var(--accent-green)]">
                          €{w.amountEur.toLocaleString('en-US')}
                        </div>
                        <span
                          className={`text-[10px] font-mono-num uppercase font-semibold ${
                            w.status === 'approved'
                              ? 'text-[var(--accent-green)]'
                              : w.status === 'rejected'
                                ? 'text-red-400'
                                : 'text-[var(--gold)]'
                          }`}
                        >
                          {w.status}
                        </span>
                      </div>
                    </div>

                    {onReviewWithdrawal && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={withdrawNotes[w.id] ?? w.adminNote}
                          onChange={(e) =>
                            setWithdrawNotes((prev) => ({ ...prev, [w.id]: e.target.value }))
                          }
                          placeholder="Optional payout reference or note…"
                          className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--line)] text-xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void onReviewWithdrawal(w.id, 'approved', withdrawNotes[w.id] ?? w.adminNote)
                          }
                          className="px-3.5 py-1.5 rounded-xl bg-[var(--accent-green)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onReviewWithdrawal(w.id, 'rejected', withdrawNotes[w.id] ?? w.adminNote)
                          }
                          className="px-3.5 py-1.5 rounded-xl border border-red-500/40 text-red-400 bg-transparent text-xs cursor-pointer"
                        >
                          Reject &amp; Refund
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: BOOKINGS & PAYMENT CONFIRMATIONS */}
        {tab === 'bookings' && (
          <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-serif-display text-xl">
                {fr ? 'Réservations & Paiements' : 'Ticket Bookings & Payment Confirmations'}
              </h3>
              <span className="text-xs font-mono-num text-[var(--muted)]">
                {bookings.length} total · {bookings.filter((b) => b.status === 'pending').length} pending
              </span>
            </div>

            {bookings.length === 0 ? (
              <p className="py-8 text-center text-sm text-[var(--muted)]">
                {fr ? 'Aucune réservation.' : 'No bookings found.'}
              </p>
            ) : (
              <div className="space-y-3">
                {bookings.map((b) => {
                  const noteVal = bookingNotes[b.id] ?? b.adminNote ?? '';
                  return (
                    <div
                      key={b.id}
                      className="p-4 rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] flex flex-col gap-3"
                    >
                      <div className="flex flex-wrap justify-between items-start gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-num text-xs text-[var(--muted)]">
                              #{String(b.id).padStart(4, '0')}
                            </span>
                            <strong className="text-sm text-[var(--text)]">{b.venue}</strong>
                            <span className="text-xs font-mono-num text-[var(--gold)]">
                              · {b.quantity || 1} tkt
                            </span>
                            {(b.priceEur || 0) > 0 && (
                              <span className="font-mono-num text-xs font-semibold text-[var(--accent-green)]">
                                €{(b.priceEur || 0).toLocaleString('en-US')}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[var(--muted)] mt-0.5">
                            {b.clientName} ({b.clientEmail}) · {b.date} · {b.tier}
                          </div>
                          {b.paymentReference && (
                            <div className="text-[11px] font-mono-num text-[var(--gold)] mt-1">
                              Payment Ref: {b.paymentReference}
                            </div>
                          )}
                          {b.ticketCode && (
                            <div className="text-[11px] font-mono-num text-[var(--accent-green)] mt-1 flex flex-wrap gap-x-3">
                              <span>Ticket: {b.ticketCode}</span>
                              {b.receiptNumber && <span>Receipt: {b.receiptNumber}</span>}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Booking ${b.id} status`}
                            value={b.status}
                            onChange={(e) =>
                              void onUpdateBookingStatus(b.id, e.target.value as BookingStatus, {
                                paymentStatus: b.paymentStatus || 'unpaid',
                                adminNote: noteVal,
                              })
                            }
                            className="bg-[var(--bg-card)] border border-[var(--line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
                          >
                            <option value="pending">{fr ? 'En attente' : 'Pending'}</option>
                            <option value="confirmed">{fr ? 'Confirmé' : 'Confirmed'}</option>
                            <option value="cancelled">{fr ? 'Annulé' : 'Cancelled'}</option>
                          </select>

                          <select
                            aria-label={`Booking ${b.id} payment`}
                            value={b.paymentStatus || 'unpaid'}
                            onChange={(e) =>
                              void onUpdateBookingStatus(b.id, b.status, {
                                paymentStatus: e.target.value as BookingPaymentStatus,
                                adminNote: noteVal,
                              })
                            }
                            className="bg-[var(--bg-card)] border border-[var(--line)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
                          >
                            <option value="unpaid">Pay: Unpaid</option>
                            <option value="submitted">Pay: Submitted</option>
                            <option value="confirmed">Pay: Confirmed</option>
                            <option value="refunded">Pay: Refunded</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={noteVal}
                          onChange={(e) =>
                            setBookingNotes((prev) => ({ ...prev, [b.id]: e.target.value }))
                          }
                          placeholder="Attach confirmation note or seat assignment…"
                          className="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--line)] text-xs text-[var(--text)]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateBookingStatus(b.id, 'confirmed', {
                              paymentStatus: 'confirmed',
                              adminNote: noteVal,
                            })
                          }
                          className="px-3.5 py-1.5 rounded-xl bg-[var(--accent-green)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer"
                        >
                          {fr ? 'Confirmer & Émettre Billet' : 'Confirm & Issue Ticket'}
                        </button>
                        {(b.status === 'confirmed' || b.paymentStatus === 'confirmed' || b.ticketCode) && (
                          <>
                            <button
                              type="button"
                              onClick={() => setPreviewBookingPass(b)}
                              className="px-3 py-1.5 rounded-xl border border-[var(--gold)]/55 text-[var(--gold)] bg-transparent text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 hover:bg-[var(--gold)]/10"
                            >
                              <Ticket className="w-3.5 h-3.5" />
                              <span>{fr ? 'Billet & Reçu' : 'Ticket & Receipt'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadTicketPng(b)}
                              className="px-3 py-1.5 rounded-xl border border-[var(--line)] text-[var(--text)] bg-transparent text-xs cursor-pointer inline-flex items-center gap-1 hover:border-[var(--accent-green)]"
                            >
                              <Download className="w-3.5 h-3.5 text-[var(--accent-green)]" />
                              <span>PNG</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void onUpdateBookingStatus(b.id, 'cancelled', {
                              paymentStatus: b.paymentStatus === 'confirmed' ? 'refunded' : 'unpaid',
                              adminNote: noteVal,
                            })
                          }
                          className="px-3 py-1.5 rounded-xl border border-amber-500/40 text-amber-400 bg-transparent text-xs cursor-pointer"
                        >
                          {fr ? 'Annuler' : 'Cancel'}
                        </button>
                        {confirmDeleteBookingId === b.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              void onDeleteBooking(b.id);
                              setConfirmDeleteBookingId(null);
                            }}
                            className="px-3 py-1.5 rounded-xl bg-[#8a3a3a] text-white text-xs border-0 cursor-pointer"
                          >
                            {fr ? 'Confirmer' : 'Confirm Delete'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteBookingId(b.id)}
                            className="px-3 py-1.5 rounded-xl border border-[var(--line)] text-xs text-[var(--muted)] hover:text-red-400 bg-transparent cursor-pointer"
                          >
                            {fr ? 'Supprimer' : 'Delete'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: DYNAMIC MEDIA, SINGLE/BATCH UPLOADS, BULK DELETE & LIVE BANNERS */}
        {tab === 'gallery' && (
          <div className="space-y-6">
            {/* Live Site Banner Slots Manager */}
            <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-serif-display text-xl text-[var(--text)]">
                    Live Site Banner &amp; Visual Slots
                  </h3>
                  <p className="text-xs text-[var(--muted)]">
                    Every change instantly updates the public landing page and volunteer banner across all visitors.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {(
                  [
                    { key: 'heroBanner', label: 'Hero Background Banner' },
                    { key: 'heroPortrait', label: 'Hero Artist Portrait' },
                    { key: 'volunteerBanner', label: 'Volunteer Page Hero' },
                    { key: 'charitySpotlight', label: 'Charity Spotlight Visual' },
                  ] as const
                ).map((slot) => (
                  <div
                    key={slot.key}
                    className="rounded-2xl border border-[var(--line)] bg-[var(--bg-alt)] overflow-hidden"
                  >
                    <img
                      src={resolveMediaUrl(siteMedia[slot.key])}
                      alt={slot.label}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-28 object-cover"
                    />
                    <div className="p-3 space-y-2">
                      <div className="text-xs font-semibold text-[var(--text)]">{slot.label}</div>
                      <select
                        value={siteMedia[slot.key]}
                        onChange={(e) => {
                          if (onUpdateSiteMedia) {
                            void onUpdateSiteMedia({ [slot.key]: e.target.value });
                          }
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-card)] border border-[var(--line)] text-xs"
                      >
                        <option value="concertHero">Concert Stage</option>
                        <option value="portrait">Studio Portrait</option>
                        <option value="alpineStudio">Alpine Studio</option>
                        <option value="guitarStage">Acoustic Guitar</option>
                        <option value="parisGala">Paris Salon Gala</option>
                        <option value="vinylTurntable">Vinyl Edition</option>
                        <option value="volunteerGala">Volunteer Gala</option>
                        <option value="volunteerCrew">Backstage Crew</option>
                        <option value="volunteerMerch">VIP Merch</option>
                        {uploadedMedia.map((m) => (
                          <option key={m.filename} value={m.url}>
                            Uploaded: {m.filename.slice(0, 22)}
                          </option>
                        ))}
                      </select>
                      <label className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--gold)]/55 text-[var(--gold)] bg-[var(--gold)]/8 text-[11px] font-semibold cursor-pointer hover:bg-[var(--gold)]/15 transition-colors">
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {slotUploading === slot.key ? 'Uploading…' : 'Upload & Replace'}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/gif"
                          className="hidden"
                          disabled={slotUploading === slot.key || !onUploadMedia}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              void uploadSingleForSlot(slot.key, f);
                              e.target.value = '';
                            }
                          }}
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Single & Batch Upload Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                if (e.dataTransfer.files?.length) {
                  void processUploadFiles(e.dataTransfer.files);
                }
              }}
              className={`rounded-2xl border-2 border-dashed p-6 transition-colors space-y-4 ${
                dragActive
                  ? 'border-[var(--gold)] bg-[var(--gold)]/10'
                  : 'border-[var(--line)] bg-[var(--bg-card)]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-[var(--gold)]/15 text-[var(--gold)] flex items-center justify-center shrink-0">
                    <ImagePlus className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-serif-display text-xl text-[var(--text)]">
                      Upload Individual or Batch Images
                    </h3>
                    <p className="text-xs text-[var(--muted)]">
                      Drop up to 20 PNG, JPEG, WebP, or GIF images (max 6 MB each). Files update the live 3D gallery and banner selectors instantly.
                    </p>
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[var(--gold)] text-[#0a0a0c] text-xs font-semibold cursor-pointer hover:opacity-90">
                  <Upload className="w-4 h-4" />
                  <span>{uploadingBusy ? 'Uploading…' : 'Select Images'}</span>
                  <input
                    type="file"
                    multiple
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    disabled={uploadingBusy || !onUploadMedia}
                    onChange={(e) => {
                      if (e.target.files?.length) {
                        void processUploadFiles(e.target.files);
                        e.target.value = '';
                      }
                    }}
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={uploadAddToGallery}
                    onChange={(e) => setUploadAddToGallery(e.target.checked)}
                  />
                  <span>Also add uploaded images to the Gallery Carousel</span>
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-[var(--muted)]">Assign first image to banner:</span>
                  <select
                    value={uploadAssignSlot}
                    onChange={(e) =>
                      setUploadAssignSlot(e.target.value as '' | keyof SiteMediaSlots)
                    }
                    className="px-2.5 py-1 rounded-lg bg-[var(--bg-alt)] border border-[var(--line)] text-xs"
                  >
                    <option value="">Don&apos;t assign banner</option>
                    <option value="heroBanner">Hero Background Banner</option>
                    <option value="heroPortrait">Hero Artist Portrait</option>
                    <option value="volunteerBanner">Volunteer Page Hero</option>
                    <option value="charitySpotlight">Charity Spotlight Visual</option>
                  </select>
                </div>
                {uploadFeedback && (
                  <span className="text-[var(--accent-green)] font-medium">{uploadFeedback}</span>
                )}
              </div>
            </div>

            {/* Uploaded Media Library with Multi-Select Bulk Delete */}
            {uploadedMedia.length > 0 && (
              <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h4 className="font-serif-display text-lg">
                    Uploaded Media Library ({uploadedMedia.length})
                  </h4>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedMediaNames(
                          selectedMediaNames.length === uploadedMedia.length
                            ? []
                            : uploadedMedia.map((m) => m.filename)
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--line)] text-xs bg-transparent cursor-pointer"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      <span>
                        {selectedMediaNames.length === uploadedMedia.length
                          ? 'Clear Selection'
                          : 'Select All'}
                      </span>
                    </button>
                    {selectedMediaNames.length > 0 && onBulkDeleteMedia && (
                      <button
                        type="button"
                        onClick={async () => {
                          await onBulkDeleteMedia(selectedMediaNames);
                          setSelectedMediaNames([]);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#8a3a3a] text-white text-xs font-semibold border-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Selected ({selectedMediaNames.length})</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  {uploadedMedia.map((asset) => {
                    const checked = selectedMediaNames.includes(asset.filename);
                    const usedIn: string[] = [];
                    if (siteMedia.heroBanner === asset.url) usedIn.push('Hero');
                    if (siteMedia.heroPortrait === asset.url) usedIn.push('Portrait');
                    if (siteMedia.volunteerBanner === asset.url) usedIn.push('Volunteer');
                    if (siteMedia.charitySpotlight === asset.url) usedIn.push('Charity');
                    const galRefs = gallery.filter((g) => g.imageUrl === asset.url).length;
                    if (galRefs > 0) usedIn.push(`Gallery (${galRefs})`);
                    return (
                      <div
                        key={asset.filename}
                        className={`relative rounded-xl overflow-hidden border bg-[var(--bg-alt)] flex flex-col ${
                          checked ? 'border-[var(--gold)] ring-2 ring-[var(--gold)]/40' : 'border-[var(--line)]'
                        }`}
                      >
                        <label className="absolute top-2 left-2 z-10 bg-black/65 rounded p-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMediaSelect(asset.filename)}
                          />
                        </label>
                        <img
                          src={asset.url}
                          alt={asset.filename}
                          loading="lazy"
                          decoding="async"
                          className="w-full h-24 object-cover"
                        />
                        <div className="p-2 space-y-1.5 flex-1 flex flex-col justify-between">
                          <div className="flex items-center justify-between gap-1 text-[10px] text-[var(--muted)]">
                            <span className="truncate font-mono-num">
                              {Math.max(1, Math.round(asset.sizeBytes / 1024))} KB
                            </span>
                            {usedIn.length > 0 && (
                              <span className="text-[var(--accent-green)] font-semibold truncate">
                                {usedIn[0]}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-1.5">
                            {onReplaceMedia && (
                              <label className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[var(--gold)]/45 text-[var(--gold)] text-[10px] font-semibold cursor-pointer hover:bg-[var(--gold)]/15">
                                <Upload className="w-3 h-3" />
                                <span>Replace</span>
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp,image/gif"
                                  className="hidden"
                                  disabled={uploadingBusy}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0];
                                    if (f) {
                                      void handleReplaceAssetFile(asset.filename, f);
                                      e.target.value = '';
                                    }
                                  }}
                                />
                              </label>
                            )}
                            {onDeleteMedia && (
                              <button
                                type="button"
                                aria-label={`Delete ${asset.filename}`}
                                onClick={() => void onDeleteMedia(asset.filename)}
                                className="px-1.5 py-1 rounded-md text-red-400 hover:bg-red-500/10 bg-transparent border-0 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Add Gallery Card Form */}
            <form
              onSubmit={handleAddGallerySubmit}
              className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
            >
              <div>
                <label className="block text-xs text-[var(--muted)] mb-1">Title</label>
                <input
                  type="text"
                  value={galTitle}
                  onChange={(e) => setGalTitle(e.target.value)}
                  placeholder="Olympia Encore"
                  required
                  className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--muted)] mb-1">Subtitle</label>
                <input
                  type="text"
                  value={galSubtitle}
                  onChange={(e) => setGalSubtitle(e.target.value)}
                  placeholder="Acoustic lighting"
                  className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                />
              </div>
              <div>
                <label className="block text-xs text-[var(--muted)] mb-1">Category · Year</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={galCategory}
                    onChange={(e) => setGalCategory(e.target.value)}
                    className="w-1/2 px-2.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                  />
                  <input
                    type="text"
                    value={galYear}
                    onChange={(e) => setGalYear(e.target.value)}
                    className="w-1/2 px-2.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-[var(--muted)] mb-1">Stage Image</label>
                <select
                  value={galImageKey}
                  onChange={(e) => setGalImageKey(e.target.value)}
                  className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                >
                  <option value="concertHero">Concert Stage</option>
                  <option value="portrait">Studio Portrait</option>
                  <option value="alpineStudio">Alpine Studio</option>
                  <option value="guitarStage">Acoustic Guitar</option>
                  <option value="parisGala">Paris Salon Gala</option>
                  <option value="vinylTurntable">Vinyl Edition</option>
                  <option value="volunteerGala">Charity Gala</option>
                  {uploadedMedia.map((m) => (
                    <option key={m.filename} value={m.url}>
                      Uploaded: {m.filename.slice(0, 20)}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="py-2.5 px-4 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer"
              >
                + Add to 3D Gallery
              </button>
            </form>

            {/* Gallery Bulk Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-semibold">
                3D Carousel Gallery Items ({gallery.length})
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onResetDefaultGallery && (
                  <button
                    type="button"
                    onClick={() => void onResetDefaultGallery()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--line)] text-xs text-[var(--muted)] hover:text-[var(--gold)] hover:border-[var(--gold)]/50 bg-transparent cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{fr ? 'Réinitialiser' : 'Reset Defaults'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setSelectedGalleryIds(
                      selectedGalleryIds.length === gallery.length ? [] : gallery.map((g) => g.id)
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--line)] text-xs bg-transparent cursor-pointer"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>
                    {selectedGalleryIds.length === gallery.length ? 'Clear Selection' : 'Select All'}
                  </span>
                </button>
                {selectedGalleryIds.length > 0 && onBulkDeleteGallery && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onBulkDeleteGallery(selectedGalleryIds);
                      setSelectedGalleryIds([]);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#8a3a3a] text-white text-xs font-semibold border-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Bulk Delete ({selectedGalleryIds.length})</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {gallery.map((g) => {
                const checked = selectedGalleryIds.includes(g.id);
                return (
                  <div
                    key={g.id}
                    className={`relative bg-[var(--bg-card)] border rounded-2xl overflow-hidden flex flex-col ${
                      checked ? 'border-[var(--gold)] ring-2 ring-[var(--gold)]/35' : 'border-[var(--line)]'
                    }`}
                  >
                    <label className="absolute top-3 left-3 z-10 bg-black/65 rounded p-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleGallerySelect(g.id)}
                      />
                    </label>
                    <img
                      src={resolveMediaUrl(g.imageUrl)}
                      alt={g.title}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-40 object-cover"
                      referrerPolicy="no-referrer"
                    />
                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div>
                        <div className="text-xs text-[var(--gold)] font-mono-num">
                          {g.category} · {g.year}
                        </div>
                        <div className="font-serif-display text-lg text-[var(--text)]">{g.title}</div>
                        <p className="text-xs text-[var(--muted)] mt-1">{g.subtitle}</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {onUpdateGalleryItem && (
                          <>
                            <button
                              type="button"
                              onClick={() => setEditingGallery(g)}
                              className="px-3 py-1 rounded-lg border border-[var(--gold)]/50 text-xs text-[var(--gold)] bg-transparent cursor-pointer inline-flex items-center gap-1"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <label className="px-2.5 py-1 rounded-lg border border-[var(--accent-green)]/45 text-xs text-[var(--accent-green)] bg-transparent cursor-pointer inline-flex items-center gap-1 hover:bg-[var(--accent-green)]/10">
                              <Upload className="w-3 h-3" />
                              <span>Replace</span>
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp,image/gif"
                                className="hidden"
                                disabled={uploadingBusy}
                                onChange={(e) => {
                                  const f = e.target.files?.[0];
                                  if (f) {
                                    void quickReplaceGalleryCard(g, f);
                                    e.target.value = '';
                                  }
                                }}
                              />
                            </label>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void onDeleteGalleryItem(g.id)}
                          className="px-3 py-1 rounded-lg border border-[var(--line)] text-xs text-[var(--muted)] hover:text-red-400 bg-transparent cursor-pointer"
                        >
                          {fr ? 'Retirer' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {editingGallery && onUpdateGalleryItem && (
              <div
                className="fixed inset-0 z-[360] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
                onClick={(e) => {
                  if (e.target === e.currentTarget) setEditingGallery(null);
                }}
              >
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await onUpdateGalleryItem(editingGallery.id, {
                      title: editingGallery.title,
                      subtitle: editingGallery.subtitle,
                      category: editingGallery.category,
                      year: editingGallery.year,
                      imageUrl: editingGallery.imageUrl,
                    });
                    setEditingGallery(null);
                  }}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="edit-gallery-modal-title"
                  className="w-full max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-3xl bg-[var(--bg-card)] border border-[var(--line)] p-6 space-y-3"
                >
                  <h4 id="edit-gallery-modal-title" className="font-serif-display text-xl">Edit Gallery Card</h4>
                  <img
                    src={resolveMediaUrl(editingGallery.imageUrl)}
                    alt={editingGallery.title}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-36 object-cover rounded-xl border border-[var(--line)]"
                  />
                  <div className="flex items-center gap-2">
                    <select
                      value={editingGallery.imageUrl}
                      onChange={(e) =>
                        setEditingGallery({ ...editingGallery, imageUrl: e.target.value })
                      }
                      className="flex-1 min-w-0 px-2.5 py-2 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] text-xs"
                    >
                      <option value="concertHero">Concert Stage</option>
                      <option value="portrait">Studio Portrait</option>
                      <option value="alpineStudio">Alpine Studio</option>
                      <option value="guitarStage">Acoustic Guitar</option>
                      <option value="parisGala">Paris Salon Gala</option>
                      <option value="vinylTurntable">Vinyl Edition</option>
                      <option value="volunteerGala">Volunteer Gala</option>
                      <option value="volunteerCrew">Backstage Crew</option>
                      <option value="volunteerMerch">VIP Merch</option>
                      {uploadedMedia.map((m) => (
                        <option key={m.filename} value={m.url}>
                          Uploaded: {m.filename.slice(0, 22)}
                        </option>
                      ))}
                    </select>
                    <label className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--gold)]/55 text-[var(--gold)] bg-[var(--gold)]/10 text-xs font-semibold cursor-pointer hover:bg-[var(--gold)]/20">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{galleryEditUploading ? '…' : 'Upload'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        disabled={galleryEditUploading}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) {
                            void uploadSingleForGalleryEdit(f);
                            e.target.value = '';
                          }
                        }}
                      />
                    </label>
                  </div>
                  <input
                    type="text"
                    required
                    value={editingGallery.title}
                    onChange={(e) => setEditingGallery({ ...editingGallery, title: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] text-sm"
                  />
                  <input
                    type="text"
                    value={editingGallery.subtitle}
                    onChange={(e) => setEditingGallery({ ...editingGallery, subtitle: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] text-sm"
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={editingGallery.category}
                      onChange={(e) => setEditingGallery({ ...editingGallery, category: e.target.value })}
                      className="px-3 py-2 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] text-sm"
                    />
                    <input
                      type="text"
                      value={editingGallery.year}
                      onChange={(e) => setEditingGallery({ ...editingGallery, year: e.target.value })}
                      className="px-3 py-2 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] text-sm"
                    />
                  </div>
                  <div className="flex gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditingGallery(null)}
                      className="flex-1 py-2 rounded-xl border border-[var(--line)] bg-transparent text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="flex-1 py-2 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer"
                    >
                      Save Changes
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        )}

        {/* TAB 5: CONVERSATIONAL SUPPORT INBOX */}
        {tab === 'messages' && (
          <div className="space-y-4">
            <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-serif-display text-xl sm:text-2xl text-[var(--text)] flex items-center gap-2">
                  <MessageSquare className="w-5 h-5 text-[var(--gold)]" />
                  <span>{fr ? 'Messagerie Conciergerie' : 'Member Conversations'}</span>
                </h3>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  {fr
                    ? 'Répondez directement aux membres dans un fil de discussion fluide.'
                    : 'Reply directly to members and tour inquiries inside clean conversation threads.'}
                </p>
              </div>
              <span className="px-3 py-1 rounded-full border border-[var(--line)] bg-[var(--bg-alt)] text-xs font-mono-num text-[var(--gold)]">
                {messages.length} {fr ? 'messages' : 'messages'}
              </span>
            </div>

            {messages.length === 0 ? (
              <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-10 text-center">
                <p className="text-sm text-[var(--muted)]">
                  {fr ? 'Aucun message pour le moment.' : 'No support conversations yet.'}
                </p>
              </div>
            ) : (
              (() => {
                const threadMap = new Map<
                  string,
                  {
                    email: string;
                    name: string;
                    unread: number;
                    items: SupportChatMessage[];
                  }
                >();
                const sorted = [...messages].sort(
                  (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
                );
                for (const m of sorted) {
                  const key = (m.senderEmail || 'guest').toLowerCase();
                  const existing = threadMap.get(key);
                  if (existing) {
                    existing.items.push(m);
                    if (m.senderRole === 'user') {
                      if (m.senderName) existing.name = m.senderName;
                      if (!m.readByAdmin) existing.unread += 1;
                    }
                  } else {
                    threadMap.set(key, {
                      email: m.senderEmail,
                      name: m.senderName || m.senderEmail,
                      unread: m.senderRole === 'user' && !m.readByAdmin ? 1 : 0,
                      items: [m],
                    });
                  }
                }
                const threads = Array.from(threadMap.values()).sort((a, b) => {
                  const aLast = new Date(a.items[a.items.length - 1].createdAt).getTime();
                  const bLast = new Date(b.items[b.items.length - 1].createdAt).getTime();
                  return bLast - aLast;
                });

                return (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {threads.map((thread) => (
                      <div
                        key={thread.email}
                        className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl overflow-hidden flex flex-col shadow-lg"
                      >
                        <div className="px-4 py-3 border-b border-[var(--line)] bg-[var(--bg-alt)]/75 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-full bg-[var(--gold)]/15 border border-[var(--gold)]/35 flex items-center justify-center text-xs font-semibold text-[var(--gold)] shrink-0">
                              {(thread.name || 'M').slice(0, 1).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[var(--text)] truncate">
                                {thread.name}
                              </div>
                              <div className="text-[11px] text-[var(--muted)] truncate">
                                {thread.email}
                              </div>
                            </div>
                          </div>
                          {thread.unread > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-[#ff2e63] text-white text-[10px] font-mono-num font-bold shrink-0">
                              {thread.unread} {fr ? 'nouveau' : 'new'}
                            </span>
                          )}
                        </div>

                        <div className="p-4 space-y-2.5 max-h-[290px] overflow-y-auto flex-1 bg-[var(--bg)]/35">
                          {thread.items.map((m) => {
                            const isAdmin = m.senderRole === 'admin';
                            const timeLabel = new Date(m.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            });
                            return (
                              <div
                                key={m.id}
                                className={`flex flex-col ${isAdmin ? 'items-end' : 'items-start'}`}
                              >
                                <div
                                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                                    isAdmin
                                      ? 'bg-[#6b4c8a]/30 border border-[#6b4c8a]/50 text-[var(--text)] rounded-br-sm'
                                      : 'bg-[var(--bg-alt)] border border-[var(--line)] text-[var(--text)] rounded-bl-sm'
                                  }`}
                                >
                                  {isAdmin && (
                                    <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#c4b5fd] mb-0.5">
                                      <ShieldCheck className="w-3 h-3" />
                                      <span>Concierge Desk</span>
                                    </div>
                                  )}
                                  <p className="m-0 whitespace-pre-wrap break-words">{m.message}</p>
                                </div>
                                <span className="text-[10px] font-mono-num text-[var(--muted)] mt-1 px-1">
                                  {timeLabel}
                                </span>
                              </div>
                            );
                          })}
                        </div>

                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void sendReplyForThread(thread.email, thread.name);
                          }}
                          className="p-3 border-t border-[var(--line)] bg-[var(--bg-alt)]/60 flex items-center gap-2"
                        >
                          <input
                            type="text"
                            value={replyDrafts[thread.email] || ''}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({
                                ...prev,
                                [thread.email]: e.target.value,
                              }))
                            }
                            placeholder={
                              fr
                                ? `Répondre à ${thread.name}…`
                                : `Reply to ${thread.name}…`
                            }
                            className="flex-1 min-w-0 min-h-[38px] px-3.5 py-1.5 bg-[var(--bg-card)] border border-[var(--line)] rounded-full text-xs text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                          />
                          <button
                            type="submit"
                            className="px-3.5 py-2 rounded-full bg-[var(--gold)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer inline-flex items-center gap-1.5 shrink-0 hover:opacity-90"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>{fr ? 'Envoyer' : 'Send'}</span>
                          </button>
                        </form>
                      </div>
                    ))}
                  </div>
                );
              })()
            )}
          </div>
        )}

        {/* TAB 6: LIVE SETTINGS & ADMIN CREDENTIALS */}
        {tab === 'settings' && (
          <div className="space-y-6 max-w-[760px]">
            <form
              onSubmit={handleSaveConfig}
              className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-7 space-y-5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs text-[var(--muted)] mb-1">
                    Daily Clicker Max (€)
                  </label>
                  <input
                    type="number"
                    min={100}
                    max={50000}
                    value={cfgDraft.dailyClickerMax}
                    onChange={(e) =>
                      setCfgDraft({ ...cfgDraft, dailyClickerMax: Number(e.target.value) || 2000 })
                    }
                    className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm font-mono-num text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--muted)] mb-1">Base Tap Rate (€)</label>
                  <input
                    type="number"
                    min={5}
                    max={500}
                    value={cfgDraft.baseTapAmount}
                    onChange={(e) =>
                      setCfgDraft({ ...cfgDraft, baseTapAmount: Number(e.target.value) || 25 })
                    }
                    className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm font-mono-num text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--muted)] mb-1">
                    Welcome Deposit (€)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    value={cfgDraft.welcomeBonusAmount}
                    onChange={(e) =>
                      setCfgDraft({
                        ...cfgDraft,
                        welcomeBonusAmount: Number(e.target.value) || 200,
                      })
                    }
                    className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm font-mono-num text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--muted)] mb-1">
                    Min Withdrawal (€)
                  </label>
                  <input
                    type="number"
                    min={100}
                    max={100000}
                    value={cfgDraft.minWithdrawalEur}
                    onChange={(e) =>
                      setCfgDraft({
                        ...cfgDraft,
                        minWithdrawalEur: Number(e.target.value) || 10000,
                      })
                    }
                    className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm font-mono-num text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--muted)] mb-1">
                    Points per €1
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={cfgDraft.pointsPerEuroRate}
                    onChange={(e) =>
                      setCfgDraft({
                        ...cfgDraft,
                        pointsPerEuroRate: Math.max(1, Number(e.target.value) || 4),
                      })
                    }
                    className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm font-mono-num text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--muted)] mb-1">
                    Daily Check-In (€)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={cfgDraft.dailyCheckInEur ?? 20}
                    onChange={(e) =>
                      setCfgDraft({
                        ...cfgDraft,
                        dailyCheckInEur: Math.max(1, Number(e.target.value) || 20),
                      })
                    }
                    className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm font-mono-num text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--muted)] mb-1">
                    7-Day Bonus (€)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={2000}
                    value={cfgDraft.streak7BonusEur ?? 50}
                    onChange={(e) =>
                      setCfgDraft({
                        ...cfgDraft,
                        streak7BonusEur: Math.max(0, Number(e.target.value) || 50),
                      })
                    }
                    className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm font-mono-num text-[var(--text)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--muted)] mb-1">
                    7-Day Bonus (PTS)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    value={cfgDraft.streak7BonusPoints ?? 150}
                    onChange={(e) =>
                      setCfgDraft({
                        ...cfgDraft,
                        streak7BonusPoints: Math.max(0, Number(e.target.value) || 150),
                      })
                    }
                    className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm font-mono-num text-[var(--text)]"
                  />
                </div>
              </div>

              <div className="space-y-4 pt-3 border-t border-[var(--line)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-[var(--text)]">
                      Public Contact Details (Displayed on Website)
                    </h4>
                    <p className="text-xs text-[var(--muted)]">
                      Update your visitor-facing support email and phone number anytime. Changes apply live across Contact and Footer sections.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-[var(--muted)] mb-1">
                      Public Support Email
                    </label>
                    <input
                      type="email"
                      placeholder="martinantoinede@gmail.com"
                      value={cfgDraft.publicSupportEmail || ''}
                      onChange={(e) =>
                        setCfgDraft({ ...cfgDraft, publicSupportEmail: e.target.value })
                      }
                      className="w-full px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--muted)] mb-1">
                      Public Support Phone
                    </label>
                    <input
                      type="tel"
                      placeholder="+1 803 346 8175"
                      value={cfgDraft.publicSupportPhone || ''}
                      onChange={(e) =>
                        setCfgDraft({ ...cfgDraft, publicSupportPhone: e.target.value })
                      }
                      className="w-full px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-4 pt-3 border-t border-[var(--line)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-[var(--text)]">
                      Silent Alert Forwarding &amp; Automations
                    </h4>
                    <p className="text-xs text-[var(--muted)]">
                      All member requests, messages, bookings, volunteer applications, and withdrawals route silently in the background to your configured destinations.
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-mono-num uppercase tracking-wider px-2.5 py-1 rounded-full border ${
                      cfgDraft.webhookUrl && cfgDraft.webhookUrl.startsWith('https://')
                        ? 'border-[var(--accent-green)]/50 text-[var(--accent-green)] bg-[var(--accent-green)]/10'
                        : 'border-[var(--line)] text-[var(--muted)]'
                    }`}
                  >
                    {cfgDraft.webhookUrl && cfgDraft.webhookUrl.startsWith('https://')
                      ? 'Automation Active'
                      : 'Automation Not Set'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-[var(--muted)] mb-1">
                      Forwarding Inbox Email
                    </label>
                    <input
                      type="email"
                      placeholder="martinantoinede@gmail.com"
                      value={cfgDraft.adminNotificationEmail || ''}
                      onChange={(e) =>
                        setCfgDraft({ ...cfgDraft, adminNotificationEmail: e.target.value })
                      }
                      className="w-full px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--muted)] mb-1">
                      Forwarding Mobile Number
                    </label>
                    <input
                      type="tel"
                      placeholder="+1 803 346 8175"
                      value={cfgDraft.adminWhatsappPhone || ''}
                      onChange={(e) =>
                        setCfgDraft({ ...cfgDraft, adminWhatsappPhone: e.target.value })
                      }
                      className="w-full px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-[var(--muted)] mb-1">
                      Automation Destination URL (HTTPS)
                    </label>
                    <input
                      type="url"
                      placeholder="https://hooks.slack.com/services/... or Zapier / Make URL"
                      value={cfgDraft.webhookUrl || ''}
                      onChange={(e) =>
                        setCfgDraft({ ...cfgDraft, webhookUrl: e.target.value })
                      }
                      className="w-full px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] px-4 py-3 text-xs text-[var(--muted)]">
                  <span>
                    Saves trigger automatic background alerts on volunteer submissions, support messages, registrations, and withdrawal requests. Save first, then send a test delivery.
                  </span>
                  {onTestNotification && (
                    <button
                      type="button"
                      onClick={() => void onTestNotification()}
                      className="px-3.5 py-1.5 rounded-lg border border-[var(--gold)]/55 text-[var(--gold)] hover:bg-[var(--gold)]/10 bg-transparent text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Test Alert Delivery
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="flex items-center gap-2.5 text-sm text-[var(--text)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfgDraft.requireAdminApproval}
                    onChange={(e) =>
                      setCfgDraft({ ...cfgDraft, requireAdminApproval: e.target.checked })
                    }
                  />
                  <span>
                    {fr
                      ? `Exiger approbation Admin avant activation et dépôt du bonus €${cfgDraft.welcomeBonusAmount}`
                      : `Require Admin approval before activating new sign-ups & crediting €${cfgDraft.welcomeBonusAmount} welcome deposit`}
                  </span>
                </label>
              </div>

              <div>
                <label className="block text-xs text-[var(--muted)] mb-1">
                  Live Tour Update Notice (updates across the entire website)
                </label>
                <textarea
                  rows={2}
                  value={cfgDraft.tourUpdateNotice}
                  onChange={(e) => setCfgDraft({ ...cfgDraft, tourUpdateNotice: e.target.value })}
                  className="w-full px-3.5 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] resize-none"
                />
              </div>

              <div className="flex items-center gap-4">
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold text-sm border-0 cursor-pointer"
                >
                  {fr ? 'Enregistrer & Synchroniser' : 'Save & Sync Platform'}
                </button>
                {cfgSavedNote && (
                  <span className="text-xs text-[var(--accent-green)] font-medium">
                    {cfgSavedNote}
                  </span>
                )}
              </div>
            </form>

            {onUpdateAdminCredentials && (
              <form
                onSubmit={handleSaveCredentials}
                className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-7 space-y-4"
              >
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[var(--gold)]" />
                  <h4 className="text-base font-serif-display text-[var(--text)]">
                    Admin Login Credentials
                  </h4>
                </div>
                <p className="text-xs text-[var(--muted)]">
                  Update the Management Desk email, username, or sign-in password used after triple-clicking the logo.
                </p>

                {credError && (
                  <div className="px-3.5 py-2 rounded-xl text-xs bg-red-500/15 border border-red-500/40 text-red-400">
                    {credError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-[var(--muted)] mb-1">Admin Email</label>
                    <input
                      type="email"
                      required
                      value={credEmail}
                      onChange={(e) => setCredEmail(e.target.value)}
                      placeholder="martinantoinede@gmail.com"
                      className="w-full px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--muted)] mb-1">Admin Username</label>
                    <input
                      type="text"
                      required
                      value={credUsername}
                      onChange={(e) => setCredUsername(e.target.value)}
                      placeholder="admin"
                      className="w-full px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-[var(--muted)] mb-1">
                      Current Admin Password (Required to Verify)
                    </label>
                    <input
                      type="password"
                      required
                      value={credCurrentPass}
                      onChange={(e) => setCredCurrentPass(e.target.value)}
                      placeholder="Enter current password"
                      className="w-full px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--muted)] mb-1">
                      New Admin Password (Optional)
                    </label>
                    <input
                      type="password"
                      value={credNewPass}
                      onChange={(e) => setCredNewPass(e.target.value)}
                      placeholder="Leave blank to keep current"
                      className="w-full px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[var(--muted)] mb-1">
                      Confirm New Password
                    </label>
                    <input
                      type="password"
                      value={credConfirmPass}
                      onChange={(e) => setCredConfirmPass(e.target.value)}
                      placeholder="Repeat new password"
                      className="w-full px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-4 pt-1">
                  <button
                    type="submit"
                    disabled={credBusy}
                    className="px-6 py-2.5 rounded-xl bg-[#6b4c8a] hover:opacity-95 text-white font-semibold text-sm border-0 cursor-pointer disabled:opacity-50"
                  >
                    {credBusy ? 'Updating Credentials…' : 'Update Admin Credentials'}
                  </button>
                  {credNote && (
                    <span className="text-xs text-[var(--accent-green)] font-medium">{credNote}</span>
                  )}
                </div>
              </form>
            )}
          </div>
        )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Quick-Nav Bar */}
      <nav
        aria-label="Quick Admin Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-[260] border-t border-[var(--line)] bg-[var(--bg-alt)]/95 backdrop-blur-md grid grid-cols-5 px-1 pt-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))]"
      >
        {(
          [
            { id: 'users' as const, label: fr ? 'Membres' : 'Users', icon: Users, badge: pendingUsers.length },
            { id: 'gallery' as const, label: fr ? 'Médias' : 'Media', icon: ImagePlus, badge: 0 },
            { id: 'cms' as const, label: fr ? 'Contenu' : 'Content', icon: FileText, badge: 0 },
            { id: 'alerts' as const, label: fr ? 'Alertes' : 'Alerts', icon: Bell, badge: unreadAlertsCount },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl bg-transparent border-0 cursor-pointer ${
                active ? 'text-[var(--gold)]' : 'text-[var(--muted)]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="text-[10px] font-medium">{item.label}</span>
              {item.badge > 0 && (
                <span className="absolute top-0.5 right-3 min-w-[15px] h-[15px] px-1 rounded-full bg-[#ff2e63] text-white font-mono-num text-[9px] font-bold inline-flex items-center justify-center">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileDrawerOpen(true)}
          className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl bg-transparent border-0 cursor-pointer ${
            mobileDrawerOpen ? 'text-[var(--gold)]' : 'text-[var(--muted)]'
          }`}
        >
          <Menu className="w-4 h-4" />
          <span className="text-[10px] font-medium">{fr ? 'Plus' : 'More'}</span>
        </button>
      </nav>

      {/* Complete Member Inspector & Editor Modal */}
      {editingUser && (
        <div
          className="fixed inset-0 z-[360] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingUser(null);
          }}
        >
          <form
            onSubmit={handleSaveEditedUser}
            role="dialog"
            aria-modal="true"
            aria-labelledby="member-inspector-title"
            className="w-full max-w-[820px] max-h-[92dvh] bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl shadow-2xl flex flex-col overflow-hidden overscroll-contain"
          >
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-[var(--line)] bg-[var(--bg-alt)]/60 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 id="member-inspector-title" className="font-serif-display text-xl text-[var(--text)] truncate">
                    Member Inspector · #{String(editingUser.id).padStart(4, '0')}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-[0.06em] ${
                      editApproved
                        ? 'bg-[var(--accent-green)]/15 text-[var(--accent-green)] border border-[var(--accent-green)]/35'
                        : 'bg-amber-500/15 text-amber-400 border border-amber-500/35'
                    }`}
                  >
                    {editApproved ? 'Approved' : 'Pending'}
                  </span>
                  {editEliteUnlocked && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--gold)]/15 text-[var(--gold)] border border-[var(--gold)]/35">
                      {editEliteTier || 'Elite Patron'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--muted)] truncate mt-0.5">
                  {editName || editingUser.name} · {editEmail || editingUser.email} · {editingUser.memberCode || `SE-${editingUser.id}`} · Level{' '}
                  {Math.max(1, Math.floor(Number(editXp || 0) / 500) + 1)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                aria-label="Close editor"
                className="w-8 h-8 rounded-full border border-[var(--line)] bg-[var(--bg-card)] text-[var(--muted)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Inspector Section Tabs */}
            <div className="px-6 pt-3 pb-2 border-b border-[var(--line)] flex flex-wrap items-center gap-2 shrink-0">
              {(
                [
                  { id: 'profile' as const, label: 'Profile & Security', icon: KeyRound },
                  { id: 'rewards' as const, label: 'Balances, Tiers & Perks', icon: Award },
                  { id: 'activity' as const, label: 'Cards, Withdrawals & Activity', icon: History },
                ] as const
              ).map((t) => {
                const TabIcon = t.icon;
                const active = editTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setEditTab(t.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[var(--gold)] text-[#0a0a0c] border-[var(--gold)]'
                        : 'bg-[var(--bg-alt)] text-[var(--muted)] border-[var(--line)] hover:text-[var(--text)]'
                    }`}
                  >
                    <TabIcon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {/* TAB 1: PROFILE, LOCALE & SECURITY */}
              {editTab === 'profile' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-[11px] uppercase text-[var(--muted)] mb-1">Full Name</label>
                      <input
                        type="text"
                        required
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] uppercase text-[var(--muted)] mb-1">Email Address</label>
                      <input
                        type="email"
                        required
                        value={editEmail}
                        onChange={(e) => setEditEmail(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] uppercase text-[var(--muted)] mb-1">City</label>
                      <input
                        type="text"
                        value={editCity}
                        onChange={(e) => setEditCity(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] uppercase text-[var(--muted)] mb-1">
                        Account Language & Currency
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={editLang}
                          onChange={(e) => setEditLang(e.target.value as Lang)}
                          className="w-full px-3 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                        >
                          <option value="fr">FR</option>
                          <option value="en">EN</option>
                          <option value="de">DE</option>
                          <option value="it">IT</option>
                          <option value="es">ES</option>
                          <option value="pt">PT</option>
                        </select>
                        <select
                          value={editCurrency}
                          onChange={(e) => setEditCurrency(e.target.value as DisplayCurrency)}
                          className="w-full px-3 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                        >
                          <option value="EUR">EUR (€)</option>
                          <option value="CHF">CHF</option>
                          <option value="USD">USD ($)</option>
                          <option value="GBP">GBP (£)</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Password Management Card */}
                  <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-[var(--text)] inline-flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5">
                            <KeyRound className="w-3.5 h-3.5 text-[var(--gold)]" />
                            <span>Password Security &amp; Reset</span>
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                              userDetails?.security?.hasPassword !== false
                                ? 'bg-[var(--accent-green)]/15 text-[var(--accent-green)] border border-[var(--accent-green)]/35'
                                : 'bg-red-500/15 text-red-400 border border-red-500/35'
                            }`}
                          >
                            {userDetails?.security?.hasPassword !== false
                              ? 'Encrypted · Active'
                              : 'Not Set'}
                          </span>
                          {userDetails?.security?.pendingRecoveryCode && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/35">
                              Recovery Code Active
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--muted)] mt-0.5">
                          {cloudAdminConnected
                            ? 'Enter any 6+ char value to trigger an official Firebase password reset email to this member, or leave blank to keep current password.'
                            : 'Member passwords are protected with encrypted security. Leave blank to keep current password, or assign/generate a new password (min 6 chars).'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
                          const gen = Array.from({ length: 10 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
                          setEditNewPassword(gen);
                          setShowEditUserPassword(true);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-[var(--gold)]/45 text-[var(--gold)] bg-transparent text-[11px] font-semibold cursor-pointer hover:bg-[var(--gold)]/10 whitespace-nowrap"
                      >
                        Generate Temp Password
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type={showEditUserPassword ? 'text' : 'password'}
                        value={editNewPassword}
                        onChange={(e) => setEditNewPassword(e.target.value)}
                        placeholder="Enter new password (min 6 chars) or click Generate"
                        className="w-full px-3.5 py-2.5 pr-10 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-sm font-mono-num text-[var(--text)]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowEditUserPassword((v) => !v)}
                        aria-label={showEditUserPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 bg-transparent border-0 text-[var(--muted)] hover:text-[var(--text)] cursor-pointer p-0.5"
                      >
                        {showEditUserPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Approval Access Switch */}
                  <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-[var(--text)]">
                        Member Login & Welcome Deposit Status
                      </div>
                      <div className="text-[11px] text-[var(--muted)]">
                        Toggle active platform sign-in access for this account.
                      </div>
                    </div>
                    <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-[var(--text)] cursor-pointer px-3.5 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg-card)]">
                      <input
                        type="checkbox"
                        checked={editApproved}
                        onChange={(e) => setEditApproved(e.target.checked)}
                      />
                      <span>{editApproved ? 'Account Approved' : 'Pending Approval'}</span>
                    </label>
                  </div>
                </div>
              )}

              {/* TAB 2: BALANCES, POINTS, XP, TIERS & PERKS */}
              {editTab === 'rewards' && (
                <div className="space-y-4">
                  {/* Numerical Balance & Progression Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-3.5 space-y-2">
                      <label className="block text-[11px] uppercase text-[var(--muted)]">
                        Account Balance (EUR)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={editBalance}
                        onChange={(e) => setEditBalance(Number(e.target.value) || 0)}
                        className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-sm font-mono-num text-[var(--accent-green)] font-semibold"
                      />
                      <div className="flex gap-1.5">
                        {[-100, 100, 500, 1000].map((delta) => (
                          <button
                            key={delta}
                            type="button"
                            onClick={() => setEditBalance((b) => Math.max(0, Number((b + delta).toFixed(2))))}
                            className="flex-1 py-1 rounded-lg border border-[var(--line)] bg-[var(--bg-card)] text-[10px] font-mono-num text-[var(--text)] hover:border-[var(--gold)] cursor-pointer"
                          >
                            {delta > 0 ? `+${delta}` : delta}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-3.5 space-y-2">
                      <label className="block text-[11px] uppercase text-[var(--muted)]">
                        Stage Points (PTS)
                      </label>
                      <input
                        type="number"
                        value={editPoints}
                        onChange={(e) => setEditPoints(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-sm font-mono-num text-[var(--gold)] font-semibold"
                      />
                      <div className="flex gap-1.5">
                        {[100, 500, 1000].map((delta) => (
                          <button
                            key={delta}
                            type="button"
                            onClick={() => setEditPoints((p) => p + delta)}
                            className="flex-1 py-1 rounded-lg border border-[var(--line)] bg-[var(--bg-card)] text-[10px] font-mono-num text-[var(--text)] hover:border-[var(--gold)] cursor-pointer"
                          >
                            +{delta}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-3.5 space-y-2">
                      <label className="block text-[11px] uppercase text-[var(--muted)]">
                        Experience Points (XP)
                      </label>
                      <input
                        type="number"
                        value={editXp}
                        onChange={(e) => setEditXp(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-sm font-mono-num text-[#06B6D4] font-semibold"
                      />
                      <div className="text-[11px] text-[var(--muted)] font-mono-num">
                        Computed Level: Lv.{Math.max(1, Math.floor(Number(editXp || 0) / 500) + 1)}
                      </div>
                    </div>
                  </div>

                  {/* Streaks, Missions & Elite Tier Controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] uppercase text-[var(--muted)] mb-1">
                        Volunteer Missions
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={editVolunteerCount}
                        onChange={(e) => setEditVolunteerCount(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm font-mono-num text-[var(--text)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] uppercase text-[var(--muted)] mb-1">
                        Check-In Streak
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={editCheckInStreak}
                        onChange={(e) => setEditCheckInStreak(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm font-mono-num text-[var(--text)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] uppercase text-[var(--muted)] mb-1">
                        Total Check-Ins
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={editTotalCheckIns}
                        onChange={(e) => setEditTotalCheckIns(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm font-mono-num text-[var(--text)]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] uppercase text-[var(--muted)] mb-1">
                        Member Tier Title
                      </label>
                      <input
                        type="text"
                        value={editEliteTier}
                        onChange={(e) => setEditEliteTier(e.target.value)}
                        placeholder="Member / Elite Patron"
                        className="w-full px-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)]"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 px-4 py-3 rounded-2xl bg-[var(--bg-alt)] border border-[var(--gold)]/30 text-xs font-medium text-[var(--text)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editEliteUnlocked}
                      onChange={(e) => setEditEliteUnlocked(e.target.checked)}
                    />
                    <Sparkles className="w-4 h-4 text-[var(--gold)] shrink-0" />
                    <span>
                      Elite Patron Circle Unlocked (2x Stage Tap & Doubled Daily Earning Cap)
                    </span>
                  </label>

                  {/* Editable Reward & Privilege Chips */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {(
                      [
                        {
                          label: 'Badges & Honours',
                          items: editBadges,
                          setItems: setEditBadges,
                          draft: badgeInput,
                          setDraft: setBadgeInput,
                          placeholder: 'e.g. Patron Laureate',
                        },
                        {
                          label: 'Merchandise Rewards',
                          items: editMerchandise,
                          setItems: setEditMerchandise,
                          draft: merchInput,
                          setDraft: setMerchInput,
                          placeholder: 'e.g. Signed Vinyl Box',
                        },
                        {
                          label: 'Exclusive Access',
                          items: editExclusiveAccess,
                          setItems: setEditExclusiveAccess,
                          draft: accessInput,
                          setDraft: setAccessInput,
                          placeholder: 'e.g. Backstage Lounge',
                        },
                        {
                          label: 'Event Passes',
                          items: editEventPasses,
                          setItems: setEditEventPasses,
                          draft: passInput,
                          setDraft: setPassInput,
                          placeholder: 'e.g. Zurich VIP Soundcheck',
                        },
                      ] as const
                    ).map((group) => (
                      <div
                        key={group.label}
                        className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-3.5 space-y-2.5"
                      >
                        <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">
                          {group.label} ({group.items.length})
                        </div>
                        <div className="flex flex-wrap gap-1.5 min-h-[28px]">
                          {group.items.length === 0 ? (
                            <span className="text-[11px] text-[var(--muted)] italic">None assigned</span>
                          ) : (
                            group.items.map((item, idx) => (
                              <span
                                key={`${item}-${idx}`}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--line)] text-xs text-[var(--text)]"
                              >
                                <span>{item}</span>
                                <button
                                  type="button"
                                  aria-label={`Remove ${item}`}
                                  onClick={() =>
                                    group.setItems(group.items.filter((_, i) => i !== idx))
                                  }
                                  className="bg-transparent border-0 p-0 text-[var(--muted)] hover:text-red-400 cursor-pointer inline-flex items-center"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))
                          )}
                        </div>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={group.draft}
                            onChange={(e) => group.setDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const v = group.draft.trim();
                                if (v && !group.items.includes(v)) {
                                  group.setItems([...group.items, v]);
                                }
                                group.setDraft('');
                              }
                            }}
                            placeholder={group.placeholder}
                            className="flex-1 min-w-0 px-3 py-1.5 bg-[var(--bg-card)] border border-[var(--line)] rounded-lg text-xs text-[var(--text)]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const v = group.draft.trim();
                              if (v && !group.items.includes(v)) {
                                group.setItems([...group.items, v]);
                              }
                              group.setDraft('');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[var(--gold)]/15 border border-[var(--gold)]/40 text-[var(--gold)] text-xs font-semibold cursor-pointer"
                          >
                            Add
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 3: SAVED CARDS, PAYOUTS, BOOKINGS & ACTIVITY */}
              {editTab === 'activity' && (
                <div className="space-y-4">
                  {loadingDetails ? (
                    <div className="py-12 text-center text-xs text-[var(--muted)]">
                      Loading complete member history…
                    </div>
                  ) : !userDetails ? (
                    <div className="py-10 text-center text-xs text-[var(--muted)]">
                      Detailed activity could not be loaded.
                    </div>
                  ) : (
                    <>
                      {/* Saved Payout Accounts & Cards */}
                      <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-4 space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div className="text-xs font-semibold text-[var(--text)] inline-flex items-center gap-1.5">
                            <CreditCard className="w-3.5 h-3.5 text-[var(--gold)]" />
                            <span>Saved Payout Cards & Accounts ({userDetails.payoutMethods.length})</span>
                          </div>
                        </div>
                        {userDetails.payoutMethods.length === 0 ? (
                          <p className="text-xs text-[var(--muted)]">No saved payout destinations yet.</p>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {userDetails.payoutMethods.map((pm) => (
                              <div
                                key={pm.id}
                                className="rounded-xl bg-[var(--bg-card)] border border-[var(--line)] px-3.5 py-2.5 text-xs"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-[var(--text)]">{pm.label}</span>
                                  {pm.isDefault && (
                                    <span className="text-[10px] font-semibold text-[var(--accent-green)]">
                                      Default
                                    </span>
                                  )}
                                </div>
                                <div className="text-[var(--gold)] font-mono-num mt-0.5">
                                  {pm.maskedRef}
                                </div>
                                <div className="text-[11px] text-[var(--muted)] mt-0.5">
                                  {pm.accountHolder} · {pm.institution || pm.brand || pm.kind}
                                  {pm.expiry ? ` · Exp ${pm.expiry}` : ''}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Withdrawal Requests */}
                      <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-4 space-y-2.5">
                        <div className="text-xs font-semibold text-[var(--text)] inline-flex items-center gap-1.5">
                          <Wallet className="w-3.5 h-3.5 text-[var(--accent-green)]" />
                          <span>Withdrawal Requests ({userDetails.withdrawals.length})</span>
                        </div>
                        {userDetails.withdrawals.length === 0 ? (
                          <p className="text-xs text-[var(--muted)]">No withdrawal requests submitted.</p>
                        ) : (
                          <div className="space-y-2">
                            {userDetails.withdrawals.map((w) => (
                              <div
                                key={w.id}
                                className="rounded-xl bg-[var(--bg-card)] border border-[var(--line)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                              >
                                <div>
                                  <div className="font-medium text-[var(--text)]">
                                    #{w.id} · {formatMoney(w.amountEur, currency, false)} · {w.method}
                                  </div>
                                  <div className="text-[11px] text-[var(--muted)]">
                                    {w.destination} · {w.createdAt.slice(0, 10)}
                                    {w.adminNote ? ` · Note: ${w.adminNote}` : ''}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5">
                                  {w.status === 'pending' && onReviewWithdrawal && editingUser && adminToken && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          await onReviewWithdrawal(w.id, 'approved', 'Approved via Member Inspector');
                                          const refreshed = isFirebaseAdminUser()
                                            ? await fsAdminFetchUserDetails(editingUser.id)
                                            : await adminFetchUserDetails(adminToken, editingUser.id);
                                          setUserDetails(refreshed);
                                        }}
                                        className="px-2 py-1 rounded-lg bg-[var(--accent-green)] text-[#0a0a0c] text-[10px] font-semibold border-0 cursor-pointer"
                                      >
                                        Approve
                                      </button>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          await onReviewWithdrawal(w.id, 'rejected', 'Declined via Member Inspector');
                                          const refreshed = isFirebaseAdminUser()
                                            ? await fsAdminFetchUserDetails(editingUser.id)
                                            : await adminFetchUserDetails(adminToken, editingUser.id);
                                          setUserDetails(refreshed);
                                        }}
                                        className="px-2 py-1 rounded-lg border border-red-500/40 text-red-400 text-[10px] font-semibold bg-transparent cursor-pointer"
                                      >
                                        Decline
                                      </button>
                                    </>
                                  )}
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                                      w.status === 'approved'
                                        ? 'bg-[var(--accent-green)]/15 text-[var(--accent-green)]'
                                        : w.status === 'rejected'
                                          ? 'bg-red-500/15 text-red-400'
                                          : 'bg-amber-500/15 text-amber-400'
                                    }`}
                                  >
                                    {w.status}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Bookings & Recent Ledger Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-4 space-y-2">
                          <div className="text-xs font-semibold text-[var(--text)] inline-flex items-center gap-1.5">
                            <Ticket className="w-3.5 h-3.5 text-[#06B6D4]" />
                            <span>Tour Bookings ({userDetails.bookings.length})</span>
                          </div>
                          {userDetails.bookings.length === 0 ? (
                            <p className="text-xs text-[var(--muted)]">No bookings on file.</p>
                          ) : (
                            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                              {userDetails.bookings.map((b) => (
                                <div
                                  key={b.id}
                                  className="rounded-lg bg-[var(--bg-card)] border border-[var(--line)] px-3 py-2 text-[11px]"
                                >
                                  <div className="font-medium text-[var(--text)] truncate">
                                    {b.venue} ({b.date})
                                  </div>
                                  <div className="text-[var(--muted)] font-mono-num">
                                    {b.tier} × {b.quantity || 1} · {b.status} · {b.paymentStatus || 'unpaid'}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-4 space-y-2">
                          <div className="text-xs font-semibold text-[var(--text)] inline-flex items-center gap-1.5">
                            <TrendingUp className="w-3.5 h-3.5 text-[var(--gold)]" />
                            <span>Recent Earnings Ledger ({userDetails.ledger.length})</span>
                          </div>
                          {userDetails.ledger.length === 0 ? (
                            <p className="text-xs text-[var(--muted)]">No ledger entries recorded.</p>
                          ) : (
                            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                              {userDetails.ledger.slice(0, 12).map((entry) => (
                                <div
                                  key={entry.id}
                                  className="rounded-lg bg-[var(--bg-card)] border border-[var(--line)] px-3 py-2 flex items-center justify-between gap-2 text-[11px]"
                                >
                                  <span className="text-[var(--text)] truncate">{entry.label}</span>
                                  <span
                                    className={`font-mono-num shrink-0 ${
                                      entry.amount >= 0 ? 'text-[var(--accent-green)]' : 'text-red-400'
                                    }`}
                                  >
                                    {entry.amount >= 0 ? `+€${entry.amount}` : `-€${Math.abs(entry.amount)}`}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Sticky Footer */}
            <div className="px-6 py-4 border-t border-[var(--line)] bg-[var(--bg-alt)]/60 flex items-center justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2.5 rounded-xl border border-[var(--line)] bg-transparent text-xs text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEditUser}
                className="px-5 py-2.5 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer hover:opacity-95 disabled:opacity-55"
              >
                {savingEditUser ? 'Saving Changes…' : 'Save All Member Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      <BookingPassModal
        open={Boolean(previewBookingPass)}
        lang={lang}
        currency={currency}
        booking={previewBookingPass}
        onClose={() => setPreviewBookingPass(null)}
      />
      <VolunteerPass3DModal
        open={Boolean(previewVolPass)}
        lang={lang}
        application={previewVolPass}
        onClose={() => setPreviewVolPass(null)}
      />
    </div>
  );
};
