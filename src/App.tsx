import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { detectBrowserLanguage, detectLocaleCurrency } from './services/i18n';
import {
  DAILY_MILESTONES,
  DEFAULT_CONFIG,
  DEFAULT_SITE_MEDIA,
  SOUND_KEY,
  THEME_KEY,
  loadSavedLang,
  playMilestoneFanfare,
  playSuccessChime,
  saveLang,
} from './services/refData';
import * as api from './services/api';
import { onAuthStateChanged } from 'firebase/auth';
import {
  auth,
  getCloudConnectionStatus,
  isFirebaseAdminUser,
  testConnection,
} from './firebase';
import * as fsSync from './services/firestoreSync';
import {
  AdminAccountInfo,
  AdminNotification,
  BalanceLedgerEntry,
  BookingPaymentStatus,
  BookingStatus,
  BootstrapPublicData,
  CharityPartner,
  ClickerData,
  CmsContent,
  DailyCheckInStatus,
  DatabaseStats,
  DisplayCurrency,
  GalleryItem,
  Lang,
  NotificationDispatchSummary,
  PayoutMethodKind,
  PlatformConfig,
  SavedPayoutMethod,
  SiteBooking,
  SiteMediaSlots,
  SiteUser,
  SupportChatMessage,
  ThemeMode,
  ToastItem,
  TourDateItem,
  UploadedMediaAsset,
  VolunteerApplication,
  VolunteerLeaderboardEntry,
  VolunteerPlan,
  VolunteerStatus,
  WithdrawalRequest,
  WithdrawalStatus,
} from './types';
import { PublicSite } from './components/PublicSite';
import {
  AuthModal,
  BookingModal,
  BufferOverlay,
  BufferOverlayMode,
  EliteMilestoneModal,
} from './components/ModalsAndOverlays';
import { SupportBubbleWidget } from './components/SupportBubbleWidget';
import { ToastContainer } from './components/ToastContainer';
import { OfflineIndicator } from './components/PWAControls';
import {
  AdminOverviewSkeleton,
  DashboardSkeleton,
  SyncBanner,
  VolunteerSkeleton,
} from './components/Skeletons';
import { usePushNotifications } from './hooks/usePWA';

const VolunteerPage = lazy(() =>
  import('./components/VolunteerPage').then((m) => ({ default: m.VolunteerPage }))
);
const ClientDashboard = lazy(() =>
  import('./components/ClientDashboard').then((m) => ({ default: m.ClientDashboard }))
);
const AdminPortal = lazy(() =>
  import('./components/AdminPortal').then((m) => ({ default: m.AdminPortal }))
);

export default function App() {
  const [lang, setLang] = useState<Lang>(() => loadSavedLang(detectBrowserLanguage()));
  const [currency, setCurrency] = useState<DisplayCurrency>(() => detectLocaleCurrency());
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
      if (
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-color-scheme: light)').matches
      ) {
        return 'light';
      }
      return 'dark';
    } catch {
      return 'dark';
    }
  });
  const [muted, setMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SOUND_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Public SQLite-backed platform state
  const [config, setConfig] = useState<PlatformConfig>(DEFAULT_CONFIG);
  const [gallery, setGallery] = useState<GalleryItem[]>([]);
  const [charities, setCharities] = useState<CharityPartner[]>([]);
  const [volunteerPlans, setVolunteerPlans] = useState<VolunteerPlan[]>([]);
  const [siteMedia, setSiteMedia] = useState<SiteMediaSlots>(DEFAULT_SITE_MEDIA);
  const [volunteerLeaderboard, setVolunteerLeaderboard] = useState<VolunteerLeaderboardEntry[]>([]);
  const [communityImpact, setCommunityImpact] = useState<BootstrapPublicData['communityImpact']>({
    activeVolunteers: 342,
    missionsCompleted: 118,
    partnerCharities: 3,
    hoursServed: 1840,
  });
  const [cmsContent, setCmsContent] = useState<CmsContent>({});
  const [tourDates, setTourDates] = useState<TourDateItem[]>([]);

  // In-memory Member Auth & Dashboard State
  const [memberToken, setMemberToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<SiteUser | null>(null);
  const [memberBookings, setMemberBookings] = useState<SiteBooking[]>([]);
  const [memberLedger, setMemberLedger] = useState<BalanceLedgerEntry[]>([]);
  const [memberVolunteers, setMemberVolunteers] = useState<VolunteerApplication[]>([]);
  const [memberWithdrawals, setMemberWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [memberPayoutMethods, setMemberPayoutMethods] = useState<SavedPayoutMethod[]>([]);
  const [checkIn, setCheckIn] = useState<DailyCheckInStatus | undefined>(undefined);
  const [clicker, setClicker] = useState<ClickerData>({
    clicks: 0,
    earnedToday: 0,
    nextReset: 0,
    unlockedMilestones: [],
  });

  // Guest/Active Thread Support Messages
  const [messages, setMessages] = useState<SupportChatMessage[]>([]);

  // Persisted Admin Token & Control Desk State
  const [adminToken, setAdminToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem('se_admin_token_v1') || null;
    } catch {
      return null;
    }
  });
  const [adminUsers, setAdminUsers] = useState<SiteUser[]>([]);
  const [adminBookings, setAdminBookings] = useState<SiteBooking[]>([]);
  const [adminVolunteers, setAdminVolunteers] = useState<VolunteerApplication[]>([]);
  const [adminWithdrawals, setAdminWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [uploadedMedia, setUploadedMedia] = useState<UploadedMediaAsset[]>([]);
  const [adminNotifications, setAdminNotifications] = useState<AdminNotification[]>([]);
  const [adminMessages, setAdminMessages] = useState<SupportChatMessage[]>([]);
  const [adminAccount, setAdminAccount] = useState<AdminAccountInfo | undefined>(undefined);
  const [dbStats, setDbStats] = useState<DatabaseStats | null>(null);
  const [dbStatsLoading, setDbStatsLoading] = useState(false);
  const [adminOverviewLoading, setAdminOverviewLoading] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [fbUid, setFbUid] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudAdminConnected, setCloudAdminConnected] = useState(false);
  const [cloudAdminPaused, setCloudAdminPaused] = useState(false);
  const [cloudStatus, setCloudStatus] = useState(() => getCloudConnectionStatus());

  const [viewMode, setViewMode] = useState<'site' | 'volunteer' | 'dashboard' | 'admin'>(() => {
    if (typeof window === 'undefined') return 'site';
    if (window.location.pathname === '/admin') return 'admin';
    if (window.location.pathname === '/volunteer') return 'volunteer';
    return 'site';
  });

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialTab, setAuthInitialTab] = useState<'login' | 'register'>('login');
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [eliteModalOpen, setEliteModalOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [pendingBookingPrefill, setPendingBookingPrefill] = useState<{
    date: string;
    venue: string;
    tier: string;
  } | null>(null);

  const [bufferMode, setBufferMode] = useState<BufferOverlayMode>('none');
  const [bufferProgress, setBufferProgress] = useState(0);
  const [bufferTargetLang, setBufferTargetLang] = useState<Lang>('en');
  const [bufferUserName, setBufferUserName] = useState('Member');

  const notify = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4400);
  }, []);

  const push = usePushNotifications({
    memberToken,
    adminToken,
    userEmail: currentUser?.email,
  });

  const handleTogglePush = useCallback(async () => {
    const res = push.isSubscribed ? await push.disablePush() : await push.enablePush();
    notify({
      title: res.message,
      variant: res.ok ? 'success' : 'warning',
    });
  }, [notify, push]);

  const handleSendTestPush = useCallback(async () => {
    const res = await push.sendTestAlert();
    notify({
      title: res.message,
      variant: res.ok ? 'success' : 'info',
    });
  }, [notify, push]);

  const refreshBootstrap = useCallback(async () => {
    try {
      const [apiRes, fsRes] = await Promise.allSettled([
        api.fetchBootstrap(),
        fsSync.fsFetchPublicBootstrap(),
      ]);
      if (apiRes.status === 'fulfilled') {
        const data = apiRes.value;
        setConfig(data.config);
        setGallery(data.gallery);
        setCharities(data.charities);
        setVolunteerPlans(data.volunteerPlans);
        setCommunityImpact(data.communityImpact);
        if (data.siteMedia) setSiteMedia(data.siteMedia);
        if (data.volunteerLeaderboard) setVolunteerLeaderboard(data.volunteerLeaderboard);
        if (data.cmsContent) setCmsContent(data.cmsContent);
        if (data.tourDates) setTourDates(data.tourDates);
      }
      if (fsRes.status === 'fulfilled') {
        const f = fsRes.value;
        if (f.config) setConfig((prev) => ({ ...prev, ...f.config! }));
        if (f.cmsContent && Object.keys(f.cmsContent).length > 0) setCmsContent(f.cmsContent);
        if (f.siteMedia) setSiteMedia((prev) => ({ ...prev, ...f.siteMedia! }));
        if (f.gallery.length > 0) setGallery(f.gallery);
        if (f.charities.length > 0) setCharities(f.charities);
        if (f.volunteerPlans.length > 0) setVolunteerPlans(f.volunteerPlans);
        if (f.tourDates.length > 0) setTourDates(f.tourDates);
      }
      setCloudStatus(getCloudConnectionStatus());
      setSyncError(null);
    } catch {
      // Keep saved public showcase data quietly without cluttering auth or public pages
    }
  }, []);

  const refreshMemberState = useCallback(
    async (tokenToUse: string) => {
      try {
        if (tokenToUse.startsWith('firebase:')) {
          const uid = tokenToUse.slice('firebase:'.length);
          const state = await fsSync.fsFetchMemberState(uid, config);
          setCurrentUser(state.user);
          setMemberBookings(state.bookings);
          setMemberLedger(state.ledger);
          setMemberVolunteers(state.volunteerApplications);
          setMemberWithdrawals(state.withdrawals || []);
          setMemberPayoutMethods(state.payoutMethods || []);
          setCheckIn(state.checkIn);
          setClicker(state.clicker);
          setMessages(state.messages);
          setSyncError(null);
          return;
        }
        const state = await api.fetchMemberState(tokenToUse);
        setCurrentUser(state.user);
        setMemberBookings(state.bookings);
        setMemberLedger(state.ledger);
        setMemberVolunteers(state.volunteerApplications);
        setMemberWithdrawals(state.withdrawals || []);
        setMemberPayoutMethods(state.payoutMethods || []);
        setCheckIn(state.checkIn);
        setClicker(state.clicker);
        setMessages(state.messages);
        setSyncError(null);
      } catch {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setSyncError(null);
          return;
        }
        setSyncError(
          lang === 'fr'
            ? 'Impossible d’actualiser votre profil pour le moment.'
            : 'Could not refresh your member account right now.'
        );
      }
    },
    [config, lang]
  );

  const refreshAdminOverview = useCallback(async (tokenToUse: string) => {
    setAdminOverviewLoading(true);
    try {
      if (isFirebaseAdminUser() || tokenToUse === 'firebase-admin') {
        if (!isFirebaseAdminUser()) {
          setCloudAdminConnected(false);
          setCloudAdminPaused(true);
          setSyncError(null);
          return;
        }
        setCloudAdminPaused(false);
        const ov = await fsSync.fsAdminFetchOverview();
        setAdminUsers(ov.users);
        setAdminBookings(ov.bookings);
        setAdminVolunteers(ov.volunteers);
        setAdminMessages(ov.messages);
        setAdminWithdrawals(ov.withdrawals);
        setAdminNotifications(ov.notifications);
        if (ov.charities.length > 0) setCharities(ov.charities);
        if (ov.volunteerPlans.length > 0) setVolunteerPlans(ov.volunteerPlans);
        if (ov.gallery.length > 0) setGallery(ov.gallery);
        if (ov.siteMedia) setSiteMedia(ov.siteMedia);
        if (ov.cmsContent && Object.keys(ov.cmsContent).length > 0) setCmsContent(ov.cmsContent);
        if (ov.tourDates.length > 0) setTourDates(ov.tourDates);
        if (ov.config) setConfig(ov.config);
        setCloudAdminConnected(true);
        setCloudStatus(getCloudConnectionStatus());
        setSyncError(null);
        void fsSync.fsAdminFetchDatabaseStats().then(setDbStats).catch(() => {});
        return;
      }
      setCloudAdminPaused(false);
      const ov = await api.fetchAdminOverview(tokenToUse);
      setAdminUsers(ov.users);
      setAdminBookings(ov.bookings);
      setAdminVolunteers(ov.volunteers);
      setAdminMessages(ov.messages);
      setCharities(ov.charities);
      setVolunteerPlans(ov.volunteerPlans);
      setGallery(ov.gallery);
      setConfig(ov.config);
      setAdminWithdrawals(ov.withdrawals || []);
      setUploadedMedia(ov.uploadedMedia || []);
      setAdminNotifications(ov.notifications || []);
      if (ov.siteMedia) setSiteMedia(ov.siteMedia);
      if (ov.cmsContent) setCmsContent(ov.cmsContent);
      if (ov.tourDates) setTourDates(ov.tourDates);
      if (ov.adminAccount) setAdminAccount(ov.adminAccount);
      setSyncError(null);
      void api.adminFetchDatabaseStats(tokenToUse).then(setDbStats).catch(() => {});
    } catch (err: unknown) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setSyncError(null);
        return;
      }
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? (err as { status?: number }).status
          : undefined;
      if (status === 401 && tokenToUse !== 'firebase-admin') {
        try {
          localStorage.removeItem('se_admin_token_v1');
        } catch {
          // ignore
        }
        setAdminToken(null);
        setSyncError(null);
        notify({
          title:
            lang === 'fr'
              ? 'Session administrateur expirée. Veuillez vous reconnecter.'
              : 'Admin session expired. Please sign in again.',
          variant: 'warning',
        });
      } else {
        setSyncError(
          lang === 'fr'
            ? 'Impossible de charger les données du Bureau Management.'
            : 'Could not refresh Management Desk records.'
        );
      }
    } finally {
      setAdminOverviewLoading(false);
    }
  }, [lang, notify]);

  const broadcastSync = useCallback(() => {
    try {
      const ch = new BroadcastChannel('se_platform_sync');
      ch.postMessage({ type: 'bootstrap_updated', ts: Date.now() });
      ch.close();
    } catch {
      // ignore BroadcastChannel unsupported errors
    }
  }, []);

  useEffect(() => {
    void refreshBootstrap();
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshBootstrap();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    let ch: BroadcastChannel | null = null;
    try {
      ch = new BroadcastChannel('se_platform_sync');
      ch.onmessage = () => {
        void refreshBootstrap();
      };
    } catch {
      // ignore
    }
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshBootstrap();
      }
    }, 12000);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      window.clearInterval(poll);
      if (ch) ch.close();
    };
  }, [refreshBootstrap]);

  useEffect(() => {
    void testConnection().then(() => setCloudStatus(getCloudConnectionStatus()));
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setAuthReady(true);
      if (!fbUser) {
        setFbUid(null);
        setCloudAdminConnected(false);
        return;
      }
      setFbUid(fbUser.uid);
      const isAdm = isFirebaseAdminUser();
      setCloudAdminConnected(isAdm);
      if (isAdm) {
        setCloudAdminPaused(false);
        void fsSync.fsEnsureAdminSetup(fbUser);
      }
      if (fsSync.isRegistrationInFlight(fbUser.uid)) {
        return;
      }
      try {
        const state = await fsSync.fsFetchMemberState(fbUser.uid);
        if (state.user.approved || isAdm) {
          setCurrentUser(state.user);
          setMemberToken(`firebase:${fbUser.uid}`);
          setMemberBookings(state.bookings);
          setMemberLedger(state.ledger);
          setMemberVolunteers(state.volunteerApplications);
          setMemberWithdrawals(state.withdrawals);
          setMemberPayoutMethods(state.payoutMethods);
          setCheckIn(state.checkIn);
          setClicker(state.clicker);
          setMessages(state.messages);
        }
      } catch {
        // Keep session silent if offline or awaiting approval
      }
    });
    return unsub;
  }, []);

  // Reconnect & sync queued offline writes automatically when internet returns
  useEffect(() => {
    const handleOnline = () => {
      void testConnection().then(() => setCloudStatus(getCloudConnectionStatus()));
      void refreshBootstrap();
      if (memberToken) {
        void refreshMemberState(memberToken);
      }
      if (adminToken && viewMode === 'admin') {
        void refreshAdminOverview(adminToken);
      }
      notify({
        title: lang === 'fr' ? 'Connexion rétablie' : 'Back Online',
        description:
          lang === 'fr'
            ? 'Données synchronisées avec le Cloud.'
            : 'Offline changes synced with Cloud Firestore.',
        variant: 'success',
      });
    };
    const handleOffline = () => {
      setCloudStatus(getCloudConnectionStatus());
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [adminToken, lang, memberToken, notify, refreshAdminOverview, refreshBootstrap, refreshMemberState, viewMode]);

  useEffect(() => {
    if (!adminToken || viewMode !== 'admin') return;
    if (adminToken === 'firebase-admin' && !authReady) return;
    void refreshAdminOverview(adminToken);
    const interval = window.setInterval(() => {
      void refreshAdminOverview(adminToken);
    }, 15000);
    return () => window.clearInterval(interval);
  }, [adminToken, authReady, viewMode, refreshAdminOverview]);

  const refreshLeaderboard = useCallback(async () => {
    try {
      const res = await api.fetchVolunteerLeaderboard();
      setVolunteerLeaderboard(res.volunteerLeaderboard);
      setCommunityImpact(res.communityImpact);
    } catch {
      // keep existing rankings quietly
    }
  }, []);

  useEffect(() => {
    if (viewMode !== 'volunteer') return;
    void refreshLeaderboard();
    const interval = window.setInterval(() => {
      void refreshLeaderboard();
    }, 25000);
    return () => window.clearInterval(interval);
  }, [viewMode, refreshLeaderboard]);

  useEffect(() => {
    document.documentElement.lang = lang;
    saveLang(lang);
  }, [lang]);

  useEffect(() => {
    if (!currentUser?.eliteUnlocked || viewMode !== 'dashboard') return;
    const key = `se_elite_seen_${currentUser.email.toLowerCase()}`;
    try {
      if (!localStorage.getItem(key)) {
        localStorage.setItem(key, '1');
        playMilestoneFanfare(muted);
        setEliteModalOpen(true);
      }
    } catch {
      // ignore storage errors
    }
  }, [currentUser?.eliteUnlocked, currentUser?.email, viewMode, muted]);

  useEffect(() => {
    if (theme === 'light') {
      document.documentElement.classList.remove('dark');
    } else {
      document.documentElement.classList.add('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  const toggleMute = () => {
    setMuted((m) => {
      const next = !m;
      try {
        localStorage.setItem(SOUND_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const animateOverlay = useCallback(
    (mode: BufferOverlayMode, durationMs: number, done: () => void) => {
      setBufferMode(mode);
      setBufferProgress(0);
      window.setTimeout(() => setBufferProgress(100), 40);
      window.setTimeout(() => {
        setBufferMode('none');
        setBufferProgress(0);
        done();
      }, durationMs);
    },
    []
  );

  const handleSelectLanguage = (nextLang: Lang) => {
    if (bufferMode !== 'none' || nextLang === lang) return;
    setBufferTargetLang(nextLang);
    animateOverlay('lang', 850, () => {
      setLang(nextLang);
    });
  };

  // Cloud Firestore Auth (with seamless REST fallback for legacy accounts)
  const handleLoginSubmit = async (
    email: string,
    password: string
  ): Promise<{ ok: boolean; error?: string; pending?: boolean }> => {
    try {
      const { user, fbUser } = await fsSync.fsLoginEmailMember(email, password);
      const isAdm = isFirebaseAdminUser();
      setFbUid(fbUser.uid);
      setCloudAdminConnected(isAdm);
      if (isAdm) setCloudAdminPaused(false);

      if (!user.approved && !isAdm) {
        void fsSync.fsSignOut().catch(() => {});
        setFbUid(null);
        return {
          ok: false,
          pending: true,
          error:
            lang === 'fr'
              ? `Votre compte (${user.email}) est bien enregistré et attend l’approbation du Bureau Management pour créditer votre bonus de bienvenue de €${config.welcomeBonusAmount}.`
              : `Your account (${user.email}) is saved and waiting for Management Desk approval. Once approved, your €${config.welcomeBonusAmount} welcome deposit will be credited automatically.`,
        };
      }

      const token = `firebase:${fbUser.uid}`;
      setAuthModalOpen(false);
      setBufferUserName(user.name);
      playSuccessChime(muted);
      setMemberToken(token);
      setCurrentUser(user);
      setLang(user.preferredLang);
      setCurrency(user.preferredCurrency);
      await refreshMemberState(token);

      animateOverlay('welcome', 1300, () => {
        setViewMode('dashboard');
        notify({
          title: lang === 'fr' ? `Bon retour, ${user.name}` : `Welcome back, ${user.name}`,
          variant: 'success',
        });
        if (pendingBookingPrefill) {
          setBookingModalOpen(true);
        }
      });
      return { ok: true };
    } catch (fbErr: unknown) {
      // Fallback for pre-Firebase legacy accounts on local/SQLite backend
      try {
        const { user, token } = await api.loginMember(email, password);
        setAuthModalOpen(false);
        setBufferUserName(user.name);
        playSuccessChime(muted);
        setMemberToken(token);
        setCurrentUser(user);
        setLang(user.preferredLang);
        setCurrency(user.preferredCurrency);
        await refreshMemberState(token);
        animateOverlay('welcome', 1300, () => {
          setViewMode('dashboard');
          notify({
            title: lang === 'fr' ? `Bon retour, ${user.name}` : `Welcome back, ${user.name}`,
            variant: 'success',
          });
          if (pendingBookingPrefill) setBookingModalOpen(true);
        });
        return { ok: true };
      } catch (apiErr: unknown) {
        const apiMsg = apiErr instanceof Error ? apiErr.message : '';
        if (apiMsg.toLowerCase().includes('pending')) {
          return { ok: false, pending: true, error: apiMsg };
        }
        return { ok: false, error: fsSync.formatAuthError(fbErr) };
      }
    }
  };

  const handleRegisterSubmit = async (
    name: string,
    email: string,
    password: string,
    city: string
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const { user, fbUser } = await fsSync.fsRegisterEmailMember({
        name,
        email,
        password,
        city,
        lang,
        currency,
        requireAdminApproval: config.requireAdminApproval,
      });

      // Mirror registration quietly to REST backend if available
      void api
        .registerMember({ name, email, password, city, lang, currency })
        .catch(() => {});

      setAuthModalOpen(false);
      setBufferUserName(user.name);
      playSuccessChime(muted);

      if (user.approved) {
        setFbUid(fbUser.uid);
      } else {
        void fsSync.fsSignOut().catch(() => {});
        setFbUid(null);
      }

      animateOverlay('signup', 1350, () => {
        if (user.approved) {
          const token = `firebase:${fbUser.uid}`;
          setMemberToken(token);
          setCurrentUser(user);
          void refreshMemberState(token);
          setViewMode('dashboard');
          notify({
            title: lang === 'fr' ? 'Bienvenue dans le Cercle !' : 'Welcome to the Circle!',
            variant: 'success',
          });
        } else {
          setAuthInitialTab('login');
          setAuthModalOpen(true);
          notify({
            title: lang === 'fr' ? 'Compte créé avec succès !' : 'Account Created!',
            description:
              lang === 'fr'
                ? `Votre profil est enregistré sur tous vos appareils et attend l’approbation Admin (€${config.welcomeBonusAmount}).`
                : `Your account is saved across all devices and awaiting Management Desk approval (€${config.welcomeBonusAmount} bonus).`,
            variant: 'info',
          });
        }
      });
      return { ok: true };
    } catch (err: unknown) {
      return { ok: false, error: fsSync.formatAuthError(err) };
    }
  };

  const handleGoogleSignIn = async (): Promise<{ ok: boolean; error?: string; pending?: boolean }> => {
    try {
      const { user, fbUser, isAdmin } = await fsSync.fsSignInWithGoogle(lang, currency);
      setFbUid(fbUser.uid);
      setCloudAdminConnected(isAdmin);
      if (isAdmin) setCloudAdminPaused(false);

      if (!user.approved && !isAdmin) {
        void fsSync.fsSignOut().catch(() => {});
        setFbUid(null);
        return {
          ok: false,
          pending: true,
          error:
            lang === 'fr'
              ? `Votre compte Google (${user.email}) est enregistré et attend l’approbation du Bureau Management.`
              : `Your Google account (${user.email}) is saved and awaiting Management Desk approval.`,
        };
      }

      const token = `firebase:${fbUser.uid}`;
      setAuthModalOpen(false);
      setBufferUserName(user.name);
      playSuccessChime(muted);
      setMemberToken(token);
      setCurrentUser(user);
      setLang(user.preferredLang);
      setCurrency(user.preferredCurrency);
      await refreshMemberState(token);

      if (isAdmin && viewMode === 'admin') {
        try {
          localStorage.setItem('se_admin_token_v1', 'firebase-admin');
        } catch {
          // ignore
        }
        setAdminToken('firebase-admin');
        return { ok: true };
      }

      animateOverlay('welcome', 1100, () => {
        setViewMode('dashboard');
        notify({
          title: lang === 'fr' ? `Bienvenue, ${user.name}` : `Welcome, ${user.name}`,
          variant: 'success',
        });
      });
      return { ok: true };
    } catch (err: unknown) {
      return { ok: false, error: fsSync.formatAuthError(err) };
    }
  };

  const handlePasswordResetEmail = async (
    email: string
  ): Promise<{ ok: boolean; message?: string; error?: string }> => {
    try {
      await fsSync.fsSendPasswordReset(email);
      return {
        ok: true,
        message:
          lang === 'fr'
            ? `Un lien de réinitialisation vient d’être envoyé à ${email}. Vérifiez votre boîte de réception.`
            : `A password reset link has been sent to ${email}. Please check your inbox and spam folder.`,
      };
    } catch (err: unknown) {
      return { ok: false, error: fsSync.formatAuthError(err) };
    }
  };

  const handleUpdateMemberProfile = async (updates: {
    name: string;
    city: string;
    preferredLang: Lang;
    preferredCurrency: DisplayCurrency;
  }) => {
    if (!currentUser) return;
    try {
      if (fbUid && memberToken?.startsWith('firebase:')) {
        const updated = await fsSync.fsUpdateMemberProfile(fbUid, updates);
        setCurrentUser(updated);
        setLang(updated.preferredLang);
        setCurrency(updated.preferredCurrency);
        notify({
          title: lang === 'fr' ? 'Paramètres enregistrés' : 'Account settings saved',
          description: lang === 'fr' ? 'Synchronisé sur tous vos appareils.' : 'Synced across all devices.',
          variant: 'success',
        });
        return;
      }
      setCurrentUser((prev) => (prev ? { ...prev, ...updates } : prev));
      setLang(updates.preferredLang);
      setCurrency(updates.preferredCurrency);
      notify({
        title: lang === 'fr' ? 'Préférences enregistrées' : 'Preferences saved locally',
        variant: 'success',
      });
    } catch (err: unknown) {
      notify({
        title: lang === 'fr' ? 'Enregistrement impossible' : 'Could not update profile',
        description: fsSync.formatAuthError(err),
        variant: 'error',
      });
    }
  };

  const handleLogout = () => {
    setBufferUserName(currentUser?.name || 'Member');
    if (fbUid) {
      fsSync.clearCachedMember(fbUid);
    }
    void fsSync.fsSignOut().catch(() => {});
    setFbUid(null);
    setMemberToken(null);
    setCurrentUser(null);
    setMemberBookings([]);
    setMemberLedger([]);
    setMemberVolunteers([]);
    setMemberWithdrawals([]);
    setMemberPayoutMethods([]);
    setClicker({ clicks: 0, earnedToday: 0, nextReset: 0, unlockedMilestones: [] });
    setViewMode('site');
    animateOverlay('logout', 950, () => {
      setPendingBookingPrefill(null);
    });
  };

  // Clicker & Boosters synced to Cloud Firestore / SQLite
  const handleClickerTap = async (earnedEur: number, pointsEarned = 5) => {
    if (!memberToken || !currentUser) return;
    try {
      const res =
        fbUid && memberToken.startsWith('firebase:')
          ? await fsSync.fsPostClickerTap(fbUid, currentUser, clicker, earnedEur, pointsEarned, config)
          : await api.postClickerTap(memberToken, earnedEur, pointsEarned);
      setCurrentUser(res.user);
      setClicker(res.clicker);
      if (res.justUnlockedElite) {
        playMilestoneFanfare(muted);
        setEliteModalOpen(true);
        try {
          localStorage.setItem(`se_elite_seen_${res.user.email.toLowerCase()}`, '1');
        } catch {
          // ignore storage errors
        }
      }
      for (const m of res.newlyUnlocked) {
        const meta = DAILY_MILESTONES.find((d) => d.threshold === m.threshold);
        playMilestoneFanfare(muted);
        notify({
          title:
            lang === 'fr'
              ? `Palier débloqué : ${meta?.labelFr || m.threshold} !`
              : `Milestone Unlocked: ${meta?.labelEn || m.threshold}!`,
          description: `+${m.bonusEur}€`,
          variant: 'success',
        });
      }
    } catch {
      // ignore rapid click race
    }
  };

  const handlePurchaseBooster = async (
    costPoints: number,
    kind: 'crate' | 'surge',
    crateEur = 100
  ) => {
    if (!memberToken || !currentUser) return;
    try {
      const res =
        fbUid && memberToken.startsWith('firebase:')
          ? await fsSync.fsPostPurchaseBooster(fbUid, currentUser, clicker, costPoints, kind, crateEur, config)
          : await api.postPurchaseBooster(memberToken, costPoints, kind, crateEur);
      setCurrentUser(res.user);
      setClicker(res.clicker);
      if (fbUid && memberToken.startsWith('firebase:') && res.crateGain > 0) {
        await refreshMemberState(memberToken);
      }
      notify({
        title:
          kind === 'surge'
            ? lang === 'fr'
              ? 'Booster 2x Tempo activé (12s) !'
              : '2x Tempo Surge Active (12s)!'
            : lang === 'fr'
              ? `Coffre +${res.crateGain}€ débloqué !`
              : `+${res.crateGain}€ Crate Claimed!`,
        variant: 'success',
      });
    } catch (err: unknown) {
      notify({
        title: lang === 'fr' ? 'Action impossible' : 'Booster unavailable',
        description: fsSync.formatAuthError(err),
        variant: 'warning',
      });
    }
  };

  const handleEarnArcadePoints = async (pointsEarned: number) => {
    if (!memberToken || !currentUser) return;
    try {
      const res =
        fbUid && memberToken.startsWith('firebase:')
          ? await fsSync.fsPostArcadePoints(fbUid, currentUser, clicker, pointsEarned)
          : await api.postArcadePoints(memberToken, pointsEarned, 1);
      setCurrentUser(res.user);
      setClicker(res.clicker);
    } catch {
      // ignore transient error
    }
  };

  const handleClaimDailyCheckIn = async () => {
    if (!memberToken || !currentUser) return null;
    try {
      const res =
        fbUid && memberToken.startsWith('firebase:')
          ? await fsSync.fsPostDailyCheckIn(fbUid, currentUser, config)
          : await api.postDailyCheckIn(memberToken);
      setCurrentUser(res.user);
      setCheckIn(res.checkIn);
      await refreshMemberState(memberToken);
      notify({
        title: res.milestoneHit
          ? `7-Day Streak Unlocked! +€${res.earnedEur + res.milestoneBonusEur}`
          : `Daily Check-In Claimed (+€${res.earnedEur})`,
        description: res.unlockedBadge
          ? `New Membership Badge: ${res.unlockedBadge}`
          : `+${res.earnedPoints} PTS · Streak ${res.checkIn.streak} day(s)`,
        variant: 'success',
      });
      if (res.justUnlockedElite) {
        playMilestoneFanfare(muted);
        setEliteModalOpen(true);
      }
      return {
        earnedEur: res.earnedEur,
        milestoneHit: res.milestoneHit,
        milestoneBonusEur: res.milestoneBonusEur,
        unlockedBadge: res.unlockedBadge,
      };
    } catch (err) {
      notify({
        title: err instanceof Error ? err.message : 'Unable to claim check-in.',
        variant: 'info',
      });
      return null;
    }
  };

  const handleConvertPoints = async (points: number) => {
    if (!memberToken || !currentUser) return;
    try {
      const res =
        fbUid && memberToken.startsWith('firebase:')
          ? await fsSync.fsPostConvertPoints(fbUid, currentUser, points, config)
          : await api.postConvertPoints(memberToken, points);
      setCurrentUser(res.user);
      await refreshMemberState(memberToken);
      if (res.justUnlockedElite) {
        playMilestoneFanfare(muted);
        setEliteModalOpen(true);
      }
      notify({
        title: `Converted ${res.convertedPoints} PTS → +€${res.eurGain}`,
        variant: 'success',
      });
    } catch (err: unknown) {
      throw new Error(fsSync.formatAuthError(err));
    }
  };

  const handleSubmitWithdrawal = async (
    amountEur: number,
    method: string,
    destination: string
  ) => {
    if (!memberToken || !currentUser) return;
    try {
      const res =
        fbUid && memberToken.startsWith('firebase:')
          ? await fsSync.fsSubmitWithdrawal(fbUid, currentUser, { amountEur, method, destination })
          : await api.submitWithdrawalRequest(memberToken, { amountEur, method, destination });
      setCurrentUser(res.user);
      await refreshMemberState(memberToken);
      if (adminToken && viewMode === 'admin') await refreshAdminOverview(adminToken);
      notify({
        title: `Withdrawal Request Submitted (€${amountEur.toLocaleString('en-US')})`,
        description: 'Management Desk has been alerted.',
        variant: 'success',
      });
    } catch (err: unknown) {
      throw new Error(fsSync.formatAuthError(err));
    }
  };

  const handleSavePayoutMethod = async (payload: {
    kind: PayoutMethodKind;
    label: string;
    accountHolder: string;
    institution: string;
    accountRef: string;
    expiry?: string;
    brand?: string;
    isDefault?: boolean;
  }) => {
    if (!memberToken || !currentUser) return;
    try {
      if (fbUid && memberToken.startsWith('firebase:')) {
        const methods = await fsSync.fsSavePayoutMethod(fbUid, currentUser.email, payload);
        setMemberPayoutMethods(methods);
        notify({
          title: lang === 'fr' ? 'Compte / Carte enregistré(e)' : 'Payout Destination Saved',
          description: payload.label,
          variant: 'success',
        });
        return;
      }
      const res = await api.savePayoutMethod(memberToken, payload);
      setMemberPayoutMethods(res.payoutMethods);
      notify({
        title: lang === 'fr' ? 'Compte / Carte enregistré(e)' : 'Payout Destination Saved',
        description: `${res.payoutMethod.label} · ${res.payoutMethod.maskedRef}`,
        variant: 'success',
      });
    } catch (err: unknown) {
      throw new Error(fsSync.formatAuthError(err));
    }
  };

  const handleSetDefaultPayoutMethod = async (id: number) => {
    if (!memberToken) return;
    try {
      if (fbUid && memberToken.startsWith('firebase:')) {
        const methods = await fsSync.fsSetDefaultPayoutMethod(fbUid, id);
        setMemberPayoutMethods(methods);
      } else {
        const res = await api.setDefaultPayoutMethod(memberToken, id);
        setMemberPayoutMethods(res.payoutMethods);
      }
      notify({
        title: lang === 'fr' ? 'Méthode par défaut mise à jour' : 'Default payout method updated',
        variant: 'info',
      });
    } catch (err: unknown) {
      notify({
        title: lang === 'fr' ? 'Mise à jour impossible' : 'Could not update default destination',
        description: fsSync.formatAuthError(err),
        variant: 'error',
      });
    }
  };

  const handleDeletePayoutMethod = async (id: number) => {
    if (!memberToken) return;
    try {
      if (fbUid && memberToken.startsWith('firebase:')) {
        const methods = await fsSync.fsDeletePayoutMethod(fbUid, id);
        setMemberPayoutMethods(methods);
      } else {
        const res = await api.deletePayoutMethod(memberToken, id);
        setMemberPayoutMethods(res.payoutMethods);
      }
      notify({
        title: lang === 'fr' ? 'Compte / Carte supprimé(e)' : 'Saved destination removed',
        variant: 'info',
      });
    } catch (err: unknown) {
      notify({
        title: lang === 'fr' ? 'Suppression impossible' : 'Could not remove saved destination',
        description: fsSync.formatAuthError(err),
        variant: 'error',
      });
    }
  };

  const handleSubmitBooking = async (
    date: string,
    venue: string,
    tier: string,
    extras?: { quantity?: number; priceEur?: number; paymentReference?: string }
  ) => {
    if (!memberToken || !currentUser) return;
    try {
      if (fbUid && memberToken.startsWith('firebase:')) {
        await fsSync.fsCreateBooking(fbUid, currentUser, date, venue, tier, extras);
      } else {
        await api.createMemberBooking(memberToken, date, venue, tier, extras);
      }
      await refreshMemberState(memberToken);
      if (adminToken) await refreshAdminOverview(adminToken);
      setPendingBookingPrefill(null);
      playSuccessChime(muted);
      notify({
        title: lang === 'fr' ? 'Réservation enregistrée !' : 'Booking Submitted!',
        description: `${venue} · ${date}${extras?.priceEur ? ` · €${extras.priceEur}` : ''}`,
        variant: 'success',
      });
    } catch (err: unknown) {
      notify({
        title: 'Booking Error',
        description: err instanceof Error ? err.message : 'Unable to save booking',
        variant: 'error',
      });
    }
  };

  const handleSelectTourDate = (tour: TourDateItem) => {
    setPendingBookingPrefill({ date: tour.date, venue: tour.venue, tier: tour.tier });
    if (currentUser && memberToken) {
      setBookingModalOpen(true);
    } else {
      setAuthInitialTab('login');
      setAuthModalOpen(true);
    }
  };

  // Multi-time Volunteer Form Submission -> Cloud Firestore or SQLite + Admin Notification
  const handleSubmitVolunteer = async (payload: {
    memberName: string;
    memberEmail: string;
    phone: string;
    city: string;
    planId: string;
    availability: string;
    skills: string;
    notes: string;
    contributionEur?: number;
  }): Promise<{
    application: VolunteerApplication;
    notificationChannels?: NotificationDispatchSummary;
  } | null> => {
    try {
      if (fbUid && memberToken?.startsWith('firebase:')) {
        const matchedPlan = volunteerPlans.find((p) => p.id === payload.planId);
        const application = await fsSync.fsSubmitVolunteerApplication(fbUid, payload, matchedPlan);
        await refreshMemberState(memberToken);
        if (adminToken) {
          await refreshAdminOverview(adminToken);
        }
        notify({
          title: lang === 'fr' ? 'Candidature bénévole envoyée !' : 'Volunteer Mission Submitted!',
          description:
            lang === 'fr'
              ? `${application.planTitle} · En attente de validation Management`
              : `${application.planTitle} · Pending Management review`,
          variant: 'success',
        });
        return {
          application,
          notificationChannels: {
            dashboard: true,
            emailStatus: 'ready',
            webhookStatus: 'unconfigured',
          },
        };
      }
      const res = await api.submitVolunteerApplication(memberToken, payload);
      if (res.updatedUser && memberToken) {
        setCurrentUser(res.updatedUser);
        await refreshMemberState(memberToken);
      }
      await refreshBootstrap();
      if (adminToken) {
        await refreshAdminOverview(adminToken);
      }
      notify({
        title: lang === 'fr' ? 'Candidature bénévole envoyée !' : 'Volunteer Mission Submitted!',
        description: `${res.application.planTitle} (+${res.application.rewardEur}€ · +${res.application.rewardPoints} PTS)`,
        variant: 'success',
      });
      return {
        application: res.application,
        notificationChannels: res.notificationChannels,
      };
    } catch (err: unknown) {
      notify({
        title: lang === 'fr' ? 'Envoi impossible' : 'Submission Failed',
        description: fsSync.formatAuthError(err),
        variant: 'error',
      });
      return null;
    }
  };

  // Support Chat & Contact Request two-way messaging (Cloud Firestore + SQLite fallback)
  const handleSendUserMessage = useCallback(
    async (senderName: string, senderEmail: string, message: string, isDirectDesk = false) => {
      try {
        let saved: SupportChatMessage;
        if (fbUid && memberToken?.startsWith('firebase:')) {
          saved = await fsSync.fsSendMessage(fbUid, {
            senderName,
            senderEmail,
            senderRole: 'user',
            message,
            readByUser: true,
          });
        } else {
          const res = await api.sendSupportMessage({
            senderName,
            senderEmail,
            senderRole: 'user',
            message,
            readByUser: true,
          });
          saved = res.message;
        }
        setMessages((prev) => [...prev, saved]);
        if (adminToken) {
          void refreshAdminOverview(adminToken);
        }
        if (isDirectDesk) {
          playSuccessChime(muted);
          notify({
            title: lang === 'fr' ? 'Message envoyé !' : 'Message Sent!',
            description:
              lang === 'fr'
                ? 'Votre demande est visible sur le bureau Management.'
                : 'Your request is live in the Management Desk.',
            variant: 'success',
          });
        }
      } catch (err: unknown) {
        if (isDirectDesk) {
          notify({
            title: lang === 'fr' ? 'Envoi impossible' : 'Message Failed',
            description: fsSync.formatAuthError(err),
            variant: 'error',
          });
        }
      }
    },
    [adminToken, fbUid, lang, memberToken, muted, notify, refreshAdminOverview]
  );

  const handleReceiveAssistantReply = useCallback(
    async (targetEmail: string, targetName: string, replyText: string) => {
      try {
        let saved: SupportChatMessage;
        if (fbUid && memberToken?.startsWith('firebase:')) {
          saved = await fsSync.fsSendMessage(fbUid, {
            senderName: targetName,
            senderEmail: targetEmail,
            senderRole: 'assistant',
            message: replyText,
            readByUser: supportOpen,
          });
        } else {
          const res = await api.sendSupportMessage({
            senderName: targetName,
            senderEmail: targetEmail,
            senderRole: 'assistant',
            message: replyText,
            readByUser: supportOpen,
          });
          saved = res.message;
        }
        setMessages((prev) => [...prev, saved]);
      } catch {
        // ignore assistant persistence failures silently
      }
    },
    [fbUid, memberToken, supportOpen]
  );

  const handleMarkUserRead = useCallback(
    async (targetEmail: string) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.senderEmail.toLowerCase() === targetEmail.toLowerCase() && !m.readByUser
            ? { ...m, readByUser: true }
            : m
        )
      );
      try {
        if (fbUid && memberToken?.startsWith('firebase:')) {
          await fsSync.fsMarkUserMessagesRead(fbUid);
        } else {
          await api.markUserThreadRead(targetEmail);
        }
      } catch {
        // ignore
      }
    },
    [fbUid, memberToken]
  );

  const ensureCloudSessionActive = useCallback(() => {
    if (adminToken === 'firebase-admin' && !isFirebaseAdminUser()) {
      notify({
        title: lang === 'fr' ? 'Reconnexion Google Admin requise' : 'Reconnect Google Cloud Admin',
        description:
          lang === 'fr'
            ? 'Veuillez cliquer sur « Reconnecter Cloud Admin » en haut du tableau de bord.'
            : 'Click "Reconnect Google Cloud Admin" at the top of the Management Desk to apply Cloud changes.',
        variant: 'warning',
      });
      return false;
    }
    return true;
  }, [adminToken, lang, notify]);

  // Admin Handlers wired to Cloud Firestore + SQLite REST Fallback
  const handleAdminApproveUser = async (userId: number) => {
    if (!adminToken || !ensureCloudSessionActive()) return;
    try {
      const res = isFirebaseAdminUser()
        ? await fsSync.fsAdminApproveUser(userId, config.welcomeBonusAmount || 500)
        : await api.adminApproveUser(adminToken, userId);
      await refreshAdminOverview(adminToken);
      if (currentUser?.id === userId && memberToken) {
        await refreshMemberState(memberToken);
      }
      notify({
        title: lang === 'fr' ? 'Membre approuvé' : 'Member Approved',
        description: `${res.user.name} (+€${res.credited})`,
        variant: 'success',
      });
    } catch (err: unknown) {
      notify({
        title: lang === 'fr' ? 'Approbation impossible' : 'Could not approve member',
        description: fsSync.formatAuthError(err),
        variant: 'error',
      });
    }
  };

  const handleAdminCreateUser = async (
    name: string,
    email: string,
    password: string,
    city: string
  ): Promise<boolean> => {
    if (!adminToken || !ensureCloudSessionActive()) return false;
    try {
      if (isFirebaseAdminUser()) {
        const user = await fsSync.fsAdminCreateUser(
          { name, email, password, city, lang, currency },
          config.welcomeBonusAmount || 500
        );
        // Best-effort mirror to local backend
        if (adminToken !== 'firebase-admin') {
          void api.adminCreateUser(adminToken, { name, email, password, city }).catch(() => {});
        }
        await refreshAdminOverview(adminToken);
        notify({
          title: lang === 'fr' ? 'Membre créé dans le Cloud' : 'Member Created in Cloud',
          description: `${user.name} · +€${config.welcomeBonusAmount}`,
          variant: 'success',
        });
        return true;
      }
      const { user } = await api.adminCreateUser(adminToken, { name, email, password, city });
      await refreshAdminOverview(adminToken);
      notify({
        title: lang === 'fr' ? 'Membre créé' : 'Member Created',
        description: `${user.name} · +€${config.welcomeBonusAmount}`,
        variant: 'success',
      });
      return true;
    } catch (err: unknown) {
      notify({
        title: lang === 'fr' ? 'Erreur création membre' : 'Could not create member',
        description: fsSync.formatAuthError(err),
        variant: 'error',
      });
      return false;
    }
  };

  const handleAdminUpdateUser = async (
    userId: number,
    updates: Partial<SiteUser> & { newPassword?: string }
  ): Promise<boolean> => {
    if (!adminToken || !ensureCloudSessionActive()) return false;
    try {
      let passwordResetSent = false;
      if (isFirebaseAdminUser()) {
        const res = await fsSync.fsAdminUpdateUser(userId, {
          ...updates,
          welcomeBonusAmount: config.welcomeBonusAmount || 500,
        });
        passwordResetSent = res.passwordResetSent;
      } else {
        await api.adminUpdateUser(adminToken, userId, updates);
      }
      await refreshAdminOverview(adminToken);
      if (currentUser?.id === userId && memberToken) {
        await refreshMemberState(memberToken);
      }
      notify({
        title: lang === 'fr' ? 'Membre mis à jour' : 'Member Updated',
        description: passwordResetSent
          ? lang === 'fr'
            ? 'Un e-mail de réinitialisation sécurisé a été envoyé au membre.'
            : 'A secure Firebase password reset link has been emailed to the member.'
          : undefined,
        variant: 'success',
      });
      return true;
    } catch (err: unknown) {
      notify({
        title: lang === 'fr' ? 'Mise à jour impossible' : 'Could not update member',
        description: fsSync.formatAuthError(err),
        variant: 'error',
      });
      return false;
    }
  };

  const handleConnectCloudAdmin = async () => {
    try {
      const res = await fsSync.fsSignInWithGoogle(lang, currency);
      if (!res.isAdmin) {
        notify({
          title: lang === 'fr' ? 'Compte non administrateur' : 'Admin Access Required',
          description:
            lang === 'fr'
              ? 'Veuillez utiliser le compte Google vérifié martinantoinede@gmail.com ou keanu111400@gmail.com.'
              : 'Please sign in with your verified admin Google account (martinantoinede@gmail.com or keanu111400@gmail.com).',
          variant: 'warning',
        });
        return;
      }
      setFbUid(res.fbUser.uid);
      setCloudAdminConnected(true);
      setCloudAdminPaused(false);
      setCloudStatus(getCloudConnectionStatus());
      try {
        localStorage.setItem('se_admin_token_v1', 'firebase-admin');
      } catch {
        // ignore
      }
      setAdminToken('firebase-admin');
      await refreshAdminOverview('firebase-admin');
      notify({
        title: lang === 'fr' ? 'Cloud Firestore Admin connecté' : 'Cloud Firestore Admin Connected',
        description: lang === 'fr' ? 'Synchronisation temps réel active.' : 'Cross-device member sync is active.',
        variant: 'success',
      });
    } catch (err: unknown) {
      notify({
        title: lang === 'fr' ? 'Connexion Google Admin impossible' : 'Cloud Admin Sign-In Failed',
        description: fsSync.formatAuthError(err),
        variant: 'error',
      });
    }
  };

  const handleSyncCloudShowcase = async () => {
    try {
      const count = await fsSync.fsSyncShowcaseToCloud({
        config,
        cmsContent,
        siteMedia,
        gallery,
        charities,
        volunteerPlans,
        tourDates,
      });
      notify({
        title: lang === 'fr' ? 'Contenu synchronisé vers le Cloud' : 'Showcase Synced to Cloud',
        description: `${count} documents published.`,
        variant: 'success',
      });
    } catch (err: unknown) {
      notify({
        title: lang === 'fr' ? 'Synchronisation impossible' : 'Cloud Sync Failed',
        description: fsSync.formatAuthError(err),
        variant: 'error',
      });
    }
  };

  const handleRefreshDbStats = useCallback(async () => {
    if (!adminToken) return;
    if (adminToken === 'firebase-admin' && !isFirebaseAdminUser()) return;
    setDbStatsLoading(true);
    try {
      const stats = isFirebaseAdminUser()
        ? await fsSync.fsAdminFetchDatabaseStats()
        : await api.adminFetchDatabaseStats(adminToken);
      setDbStats(stats);
    } catch {
      notify({ title: 'Unable to load database stats', variant: 'error' });
    } finally {
      setDbStatsLoading(false);
    }
  }, [adminToken, notify]);

  const handleResetExpiredClicks = useCallback(() => {
    if (memberToken) void refreshMemberState(memberToken);
  }, [memberToken, refreshMemberState]);

  return (
    <>
      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />

      {syncError &&
        ((viewMode === 'admin' && Boolean(adminToken)) ||
          (viewMode === 'dashboard' && Boolean(memberToken))) && (
          <SyncBanner
            message={syncError}
            retryLabel={lang === 'fr' ? 'Réessayer' : 'Retry'}
            onRetry={() => {
              if (adminToken && viewMode === 'admin') {
                void refreshAdminOverview(adminToken);
              } else if (memberToken && viewMode === 'dashboard') {
                void refreshMemberState(memberToken);
              }
            }}
          />
        )}

      {viewMode === 'admin' ? (
        <Suspense fallback={<AdminOverviewSkeleton />}>
        <AdminPortal
          lang={lang}
          currency={currency}
          adminToken={adminToken}
          overviewLoading={adminOverviewLoading}
          bookings={adminBookings}
          users={adminUsers}
          volunteers={adminVolunteers}
          charities={charities}
          volunteerPlans={volunteerPlans}
          gallery={gallery}
          siteMedia={siteMedia}
          uploadedMedia={uploadedMedia}
          withdrawals={adminWithdrawals}
          notifications={adminNotifications}
          messages={adminMessages}
          config={config}
          onAdminAuthenticated={(token) => {
            try {
              localStorage.setItem('se_admin_token_v1', token);
            } catch {
              // ignore storage quota errors
            }
            animateOverlay('admin', 900, () => setAdminToken(token));
          }}
          onAdminLogout={() => {
            if (adminToken && adminToken !== 'firebase-admin') {
              void fetch('/api/admin/logout', {
                method: 'POST',
                headers: { Authorization: `Bearer ${adminToken}` },
              });
            }
            try {
              localStorage.removeItem('se_admin_token_v1');
            } catch {
              // ignore
            }
            setAdminToken(null);
          }}
          onBackToSite={() => {
            void refreshBootstrap();
            setViewMode(currentUser ? 'dashboard' : 'site');
            if (window.location.pathname === '/admin') {
              window.history.pushState({}, '', '/');
            }
          }}
          onApproveUser={handleAdminApproveUser}
          onCreateUser={handleAdminCreateUser}
          onUpdateUser={handleAdminUpdateUser}
          onAdjustUserBalance={async (userId, delta) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminAdjustBalance(userId, delta);
              } else {
                await api.adminAdjustUserBalance(adminToken, userId, delta);
              }
              await refreshAdminOverview(adminToken);
              if (currentUser?.id === userId && memberToken) await refreshMemberState(memberToken);
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Ajustement impossible' : 'Could not adjust balance',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onDeleteUser={async (userId) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminDeleteUser(userId);
              } else {
                await api.adminDeleteUser(adminToken, userId);
              }
              await refreshAdminOverview(adminToken);
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Suppression impossible' : 'Could not delete member',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onUpdateBookingStatus={async (
            id: number,
            status: BookingStatus,
            extras?: { paymentStatus?: BookingPaymentStatus; adminNote?: string }
          ) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              const res = isFirebaseAdminUser()
                ? { booking: await fsSync.fsAdminUpdateBookingStatus(id, status, extras) }
                : await api.adminUpdateBookingStatus(adminToken, id, status, extras);
              await refreshAdminOverview(adminToken);
              if (memberToken) await refreshMemberState(memberToken);
              const tCode = res.booking?.ticketCode;
              const rCode = res.booking?.receiptNumber;
              notify({
                title: tCode
                  ? lang === 'fr'
                    ? 'Billet & Reçu générés'
                    : 'Ticket & Receipt Issued'
                  : lang === 'fr'
                    ? 'Réservation mise à jour'
                    : 'Booking & Payment Updated',
                description: tCode ? `${tCode}${rCode ? ` · ${rCode}` : ''}` : undefined,
                variant: 'success',
              });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Mise à jour impossible' : 'Could not update booking',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onDeleteBooking={async (id: number) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminDeleteBooking(id);
              } else {
                await api.adminDeleteBooking(adminToken, id);
              }
              await refreshAdminOverview(adminToken);
              if (memberToken) await refreshMemberState(memberToken);
              notify({
                title: lang === 'fr' ? 'Réservation supprimée' : 'Booking removed',
                variant: 'info',
              });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Suppression impossible' : 'Could not delete booking',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onAddGalleryItem={async (item) => {
            if (!adminToken) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminSaveGalleryItem(item);
              } else {
                await api.adminAddGalleryItem(adminToken, item);
              }
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              broadcastSync();
              notify({
                title: lang === 'fr' ? 'Image ajoutée à la Galerie 3D' : 'Added to 3D Gallery',
                variant: 'success',
              });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Ajout impossible' : 'Could not add gallery item',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onUpdateGalleryItem={async (id, updates) => {
            if (!adminToken) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminSaveGalleryItem({ id, ...updates });
              } else {
                await api.adminUpdateGalleryItem(adminToken, id, updates);
              }
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              broadcastSync();
              notify({ title: 'Gallery card updated', variant: 'success' });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Mise à jour impossible' : 'Could not update gallery card',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onDeleteGalleryItem={async (id) => {
            if (!adminToken) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminDeleteGalleryItem(id);
              } else {
                await api.adminDeleteGalleryItem(adminToken, id);
              }
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              broadcastSync();
              notify({
                title: lang === 'fr' ? 'Image supprimée' : 'Gallery item removed',
                variant: 'info',
              });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Suppression impossible' : 'Could not delete gallery item',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onBulkDeleteGallery={async (ids) => {
            if (!adminToken) return;
            try {
              const count = isFirebaseAdminUser()
                ? await fsSync.fsAdminBulkDeleteGallery(ids)
                : (await api.adminBulkDeleteGallery(adminToken, ids)).deleted;
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              broadcastSync();
              notify({ title: `Deleted ${count} gallery item(s)`, variant: 'info' });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Suppression impossible' : 'Could not delete gallery items',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onUploadMedia={async (items) => {
            if (!adminToken) return;
            if (adminToken === 'firebase-admin') {
              notify({
                title: lang === 'fr' ? 'Stockage local requis' : 'Direct File Upload Unavailable in Cloud Mode',
                description:
                  lang === 'fr'
                    ? 'Collez une URL d’image directe ou connectez-vous via le mot de passe Management.'
                    : 'Paste a direct image URL in the gallery/banner editor, or sign in with the Management passcode for file uploads.',
                variant: 'warning',
              });
              return;
            }
            try {
              const res = await api.adminUploadMedia(adminToken, items);
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              broadcastSync();
              notify({ title: `Uploaded ${res.uploaded.length} image(s)`, variant: 'success' });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Téléversement impossible' : 'Image upload failed',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onReplaceMedia={async (oldFilename, dataUrl, newFilename) => {
            if (!adminToken) return;
            if (adminToken === 'firebase-admin') {
              notify({
                title: lang === 'fr' ? 'Action locale uniquement' : 'Local Storage Action Only',
                description:
                  lang === 'fr'
                    ? 'Utilisez la connexion Management par mot de passe pour remplacer des fichiers locaux.'
                    : 'Sign in with the Management passcode to replace local uploaded files.',
                variant: 'warning',
              });
              return;
            }
            try {
              await api.adminReplaceMedia(adminToken, {
                oldFilename,
                filename: newFilename,
                dataUrl,
              });
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              broadcastSync();
              notify({ title: 'Image replaced & updated live across platform', variant: 'success' });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Remplacement impossible' : 'Could not replace media',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onDeleteMedia={async (filename) => {
            if (!adminToken) return;
            if (adminToken === 'firebase-admin') {
              notify({
                title: lang === 'fr' ? 'Action locale uniquement' : 'Local Storage Action Only',
                description:
                  lang === 'fr'
                    ? 'Utilisez la connexion Management par mot de passe pour supprimer des fichiers locaux.'
                    : 'Sign in with the Management passcode to delete local uploaded files.',
                variant: 'warning',
              });
              return;
            }
            try {
              await api.adminDeleteMedia(adminToken, filename);
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              broadcastSync();
              notify({ title: 'Media file deleted', variant: 'info' });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Suppression impossible' : 'Could not delete media',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onBulkDeleteMedia={async (filenames) => {
            if (!adminToken) return;
            if (adminToken === 'firebase-admin') {
              notify({
                title: lang === 'fr' ? 'Action locale uniquement' : 'Local Storage Action Only',
                description:
                  lang === 'fr'
                    ? 'Utilisez la connexion Management par mot de passe pour supprimer des fichiers locaux.'
                    : 'Sign in with the Management passcode to delete local uploaded files.',
                variant: 'warning',
              });
              return;
            }
            try {
              const res = await api.adminBulkDeleteMedia(adminToken, filenames);
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              broadcastSync();
              notify({ title: `Deleted ${res.deleted} media file(s)`, variant: 'info' });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Suppression impossible' : 'Could not delete media files',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onUpdateSiteMedia={async (slots) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminSaveSiteMedia(slots);
              } else {
                await api.adminUpdateSiteMedia(adminToken, slots);
              }
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              broadcastSync();
              notify({ title: 'Live site banner updated!', variant: 'success' });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Mise à jour impossible' : 'Could not update media',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onReviewWithdrawal={async (id: number, status: WithdrawalStatus, adminNote: string) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminReviewWithdrawal(id, status, adminNote);
              } else {
                await api.adminReviewWithdrawal(adminToken, id, status, adminNote);
              }
              await refreshAdminOverview(adminToken);
              if (memberToken) await refreshMemberState(memberToken);
              notify({ title: `Withdrawal marked ${status}`, variant: status === 'approved' ? 'success' : 'info' });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Action impossible' : 'Could not update withdrawal',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onSaveVolunteerPlan={async (plan) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminSaveVolunteerPlan(plan);
              } else {
                await api.adminSaveVolunteerPlan(adminToken, plan);
              }
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              notify({ title: lang === 'fr' ? 'Plan bénévole enregistré' : 'Volunteer Plan Saved', variant: 'success' });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Sauvegarde impossible' : 'Could not save volunteer plan',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onDeleteVolunteerPlan={async (id) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminDeleteVolunteerPlan(id);
              } else {
                await api.adminDeleteVolunteerPlan(adminToken, id);
              }
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Suppression impossible' : 'Could not delete volunteer plan',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onSaveCharity={async (charity) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminSaveCharity(charity);
              } else {
                await api.adminSaveCharity(adminToken, charity);
              }
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              notify({ title: lang === 'fr' ? 'Association enregistrée' : 'Charity Saved', variant: 'success' });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Sauvegarde impossible' : 'Could not save charity',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onDeleteCharity={async (id) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminDeleteCharity(id);
              } else {
                await api.adminDeleteCharity(adminToken, id);
              }
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Suppression impossible' : 'Could not delete charity',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onUpdateVolunteerApp={async (id: number, status: VolunteerStatus, adminReply: string) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              const res = isFirebaseAdminUser()
                ? { application: await fsSync.fsAdminUpdateVolunteerApp(id, status, adminReply) }
                : await api.adminUpdateVolunteerApp(adminToken, id, status, adminReply);
              await refreshAdminOverview(adminToken);
              if (memberToken) await refreshMemberState(memberToken);
              const passCode = res.application?.accessPassCode;
              notify({
                title: passCode
                  ? lang === 'fr'
                    ? 'Carte 3D Bénévole émise'
                    : '3D Volunteer Pass Issued'
                  : lang === 'fr'
                    ? 'Dossier bénévole mis à jour'
                    : 'Volunteer Application Updated',
                description: passCode || undefined,
                variant: 'success',
              });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Mise à jour impossible' : 'Could not update volunteer application',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onUpdateConfig={async (nextCfg) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminSaveConfig(nextCfg);
              } else {
                await api.adminSaveConfig(adminToken, nextCfg);
              }
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Sauvegarde impossible' : 'Could not save settings',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          adminAccount={adminAccount}
          onUpdateAdminCredentials={async (payload) => {
            if (!adminToken) return;
            if (adminToken === 'firebase-admin') {
              notify({
                title: lang === 'fr' ? 'Géré via Google Auth' : 'Managed via Google Account',
                description:
                  lang === 'fr'
                    ? 'Le mot de passe local Management se modifie après connexion par mot de passe.'
                    : 'Local Management credentials can only be updated when signed in with the Management passcode.',
                variant: 'warning',
              });
              return;
            }
            try {
              const res = await api.adminUpdateCredentials(adminToken, payload);
              setAdminAccount(res.adminAccount);
              notify({
                title: lang === 'fr' ? 'Identifiants Admin mis à jour' : 'Admin Credentials Updated',
                description: res.adminAccount.email,
                variant: 'success',
              });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Mise à jour impossible' : 'Could not update credentials',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onMarkMessagesReadByAdmin={async () => {
            if (!adminToken) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminMarkMessagesRead();
              } else {
                await api.adminMarkMessagesRead(adminToken);
              }
              await refreshAdminOverview(adminToken);
            } catch {
              // avoid unhandled rejection
            }
          }}
          onAdminReplyMessage={async (targetEmail, targetName, replyText) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminReplyMessage(targetEmail, targetName, replyText);
              } else {
                await api.adminReplySupportMessage(adminToken, targetEmail, targetName, replyText);
              }
              await refreshAdminOverview(adminToken);
              if (memberToken) await refreshMemberState(memberToken);
              playSuccessChime(muted);
              notify({
                title: lang === 'fr' ? 'Réponse envoyée au membre' : 'Reply Sent to Member',
                description: targetName,
                variant: 'success',
              });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Envoi impossible' : 'Could not send reply',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onMarkNotificationsRead={async () => {
            if (!adminToken) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminMarkNotificationsRead();
              } else {
                await api.adminMarkNotificationsRead(adminToken);
              }
              await refreshAdminOverview(adminToken);
            } catch {
              // Avoid unhandled rejection when marking alerts read
            }
          }}
          onTestNotification={async () => {
            if (!adminToken) return;
            if (adminToken === 'firebase-admin') {
              notify({
                title: lang === 'fr' ? 'Test disponible en mode local' : 'Local Server Test Only',
                description:
                  lang === 'fr'
                    ? 'Connectez-vous avec le mot de passe Management pour tester le webhook serveur.'
                    : 'Sign in with the Management passcode to send server-side webhook test alerts.',
                variant: 'info',
              });
              return;
            }
            try {
              const res = await api.adminTestNotification(adminToken);
              await refreshAdminOverview(adminToken);
              notify({
                title: 'Test alert logged',
                description: `Management inbox recorded · Automation ${res.dispatch.webhookStatus}`,
                variant: 'success',
              });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Test impossible' : 'Test alert failed',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          pushSubscribed={push.isSubscribed}
          pushBusy={push.busy}
          onTogglePush={handleTogglePush}
          cmsContent={cmsContent}
          tourDates={tourDates}
          dbStats={dbStats}
          dbStatsLoading={dbStatsLoading}
          onSaveCms={async (updates) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminSaveCms(updates);
              } else {
                await api.adminUpdateCmsContent(adminToken, updates);
              }
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              broadcastSync();
              notify({
                title: lang === 'fr' ? 'Contenu CMS publié' : 'CMS content published live',
                variant: 'success',
              });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Publication impossible' : 'Could not publish CMS',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onResetCms={async () => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminSaveCms({});
              } else {
                await api.adminResetCmsContent(adminToken);
              }
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              broadcastSync();
              notify({
                title: lang === 'fr' ? 'Contenu réinitialisé' : 'CMS reset to defaults',
                variant: 'info',
              });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Réinitialisation impossible' : 'Could not reset CMS',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onSaveTourDate={async (tour) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminSaveTourDate(tour);
              } else {
                await api.adminSaveTourDate(adminToken, tour);
              }
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              broadcastSync();
              notify({
                title: lang === 'fr' ? 'Date de tournée enregistrée' : 'Tour date saved live',
                variant: 'success',
              });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Sauvegarde impossible' : 'Could not save tour date',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onDeleteTourDate={async (id) => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              if (isFirebaseAdminUser()) {
                await fsSync.fsAdminDeleteTourDate(id);
              } else {
                await api.adminDeleteTourDate(adminToken, id);
              }
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              broadcastSync();
              notify({
                title: lang === 'fr' ? 'Date supprimée' : 'Tour date removed',
                variant: 'info',
              });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Suppression impossible' : 'Could not delete tour date',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          onResetDefaultGallery={async () => {
            if (!adminToken) return;
            if (adminToken === 'firebase-admin') {
              notify({
                title: lang === 'fr' ? 'Action locale uniquement' : 'Local Server Action Only',
                description:
                  lang === 'fr'
                    ? 'Connectez-vous avec le mot de passe Management pour restaurer la galerie par défaut.'
                    : 'Sign in with the Management passcode to restore the bundled default gallery.',
                variant: 'info',
              });
              return;
            }
            try {
              await api.adminResetDefaultGallery(adminToken);
              await refreshAdminOverview(adminToken);
              await refreshBootstrap();
              broadcastSync();
              notify({
                title: lang === 'fr' ? 'Galerie par défaut restaurée' : 'Default gallery restored',
                variant: 'info',
              });
            } catch (err: unknown) {
              notify({
                title: lang === 'fr' ? 'Restauration impossible' : 'Could not restore gallery',
                description: fsSync.formatAuthError(err),
                variant: 'error',
              });
            }
          }}
          cloudAdminConnected={cloudAdminConnected}
          cloudAdminPaused={cloudAdminPaused}
          cloudStatus={cloudStatus}
          onConnectCloudAdmin={handleConnectCloudAdmin}
          onSyncCloudShowcase={handleSyncCloudShowcase}
          onRefreshDbStats={handleRefreshDbStats}
          onExportDbJson={async () => {
            if (!adminToken || !ensureCloudSessionActive()) return;
            try {
              const payload = isFirebaseAdminUser()
                ? await fsSync.fsAdminExportJson()
                : await api.adminExportDatabaseJson(adminToken);
              const blob = new Blob([JSON.stringify(payload, null, 2)], {
                type: 'application/json',
              });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `stephan-eicher-backup-${new Date().toISOString().slice(0, 10)}.json`;
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              URL.revokeObjectURL(url);
              notify({
                title: lang === 'fr' ? 'Sauvegarde téléchargée' : 'Platform backup downloaded',
                variant: 'success',
              });
            } catch {
              notify({ title: 'Backup export failed', variant: 'error' });
            }
          }}
        />
        </Suspense>
      ) : viewMode === 'volunteer' ? (
        <Suspense fallback={<VolunteerSkeleton />}>
        <VolunteerPage
          lang={lang}
          currency={currency}
          theme={theme}
          muted={muted}
          currentUser={currentUser}
          charities={charities}
          volunteerPlans={volunteerPlans}
          siteMedia={siteMedia}
          volunteerLeaderboard={volunteerLeaderboard}
          communityImpact={communityImpact}
          config={config}
          onBackToSite={() => {
            setViewMode('site');
            if (window.location.pathname === '/volunteer') {
              window.history.pushState({}, '', '/');
            }
          }}
          onRefreshLeaderboard={refreshLeaderboard}
          onSelectLang={handleSelectLanguage}
          onToggleTheme={toggleTheme}
          onOpenAuth={(initialTab = 'register') => {
            setAuthInitialTab(initialTab);
            setAuthModalOpen(true);
          }}
          onEnterDashboard={() => setViewMode('dashboard')}
          onSubmitVolunteer={handleSubmitVolunteer}
        />
        </Suspense>
      ) : viewMode === 'dashboard' && currentUser ? (
        <Suspense fallback={<DashboardSkeleton />}>
        <ClientDashboard
          lang={lang}
          currency={currency}
          theme={theme}
          muted={muted}
          user={currentUser}
          bookings={memberBookings}
          ledger={memberLedger}
          volunteerApplications={memberVolunteers}
          withdrawals={memberWithdrawals}
          payoutMethods={memberPayoutMethods}
          checkIn={checkIn}
          clicker={clicker}
          config={config}
          onClickerTap={handleClickerTap}
          onEarnArcadePoints={handleEarnArcadePoints}
          onConvertPoints={handleConvertPoints}
          onSubmitWithdrawal={handleSubmitWithdrawal}
          onSavePayoutMethod={handleSavePayoutMethod}
          onSetDefaultPayoutMethod={handleSetDefaultPayoutMethod}
          onDeletePayoutMethod={handleDeletePayoutMethod}
          onClaimDailyCheckIn={handleClaimDailyCheckIn}
          onPurchaseBooster={handlePurchaseBooster}
          onResetExpiredClicks={handleResetExpiredClicks}
          onOpenBookingModal={() => {
            setPendingBookingPrefill(null);
            setBookingModalOpen(true);
          }}
          onOpenVolunteerPage={() => setViewMode('volunteer')}
          onLogout={handleLogout}
          onBackToSite={() => setViewMode('site')}
          onSelectLang={handleSelectLanguage}
          onChangeCurrency={setCurrency}
          onToggleTheme={toggleTheme}
          onToggleMute={toggleMute}
          onOpenSupport={() => setSupportOpen(true)}
          onOpenEliteModal={() => setEliteModalOpen(true)}
          onUpdateProfile={handleUpdateMemberProfile}
          onRequestPasswordReset={async (email) => {
            const res = await handlePasswordResetEmail(email);
            notify({
              title: res.ok
                ? lang === 'fr'
                  ? 'Email envoyé'
                  : 'Reset email sent'
                : lang === 'fr'
                  ? 'Envoi impossible'
                  : 'Unable to send email',
              description: res.ok ? res.message : res.error,
              variant: res.ok ? 'success' : 'error',
            });
          }}
          pushSubscribed={push.isSubscribed}
          pushBusy={push.busy}
          onTogglePush={handleTogglePush}
          onSendTestPush={handleSendTestPush}
          onNotify={(title, tone = 'info') =>
            notify({ title, variant: tone === 'warning' ? 'error' : tone })
          }
        />
        </Suspense>
      ) : (
        <PublicSite
          lang={lang}
          currency={currency}
          theme={theme}
          currentUser={currentUser}
          gallery={gallery}
          siteMedia={siteMedia}
          volunteerLeaderboard={volunteerLeaderboard}
          config={config}
          cmsContent={cmsContent}
          tourDates={tourDates}
          communityImpact={communityImpact}
          muted={muted}
          pushSubscribed={push.isSubscribed}
          pushBusy={push.busy}
          onTogglePush={handleTogglePush}
          onSelectLang={handleSelectLanguage}
          onToggleTheme={toggleTheme}
          onOpenAuth={(initialTab = 'login') => {
            setPendingBookingPrefill(null);
            setAuthInitialTab(initialTab);
            setAuthModalOpen(true);
          }}
          onEnterDashboard={() => setViewMode('dashboard')}
          onOpenVolunteerPage={() => setViewMode('volunteer')}
          onSelectTourDate={handleSelectTourDate}
          onOpenAdmin={() => {
            setViewMode('admin');
            window.history.pushState({}, '', '/admin');
          }}
          onSubmitContact={(name, email, message) => {
            void handleSendUserMessage(name, email, message, true);
          }}
        />
      )}

      <AuthModal
        open={authModalOpen}
        initialTab={authInitialTab}
        lang={lang}
        supportEmail={config.publicSupportEmail}
        supportPhone={config.publicSupportPhone}
        onClose={() => setAuthModalOpen(false)}
        onOpenAdminDesk={() => {
          setAuthModalOpen(false);
          setViewMode('admin');
          window.history.pushState({}, '', '/admin');
        }}
        onLoginSubmit={handleLoginSubmit}
        onRegisterSubmit={handleRegisterSubmit}
        onGoogleSignIn={handleGoogleSignIn}
        onPasswordResetEmail={handlePasswordResetEmail}
      />

      <BookingModal
        open={bookingModalOpen}
        lang={lang}
        tourDates={tourDates}
        initialDate={pendingBookingPrefill?.date}
        initialVenue={pendingBookingPrefill?.venue}
        initialTier={pendingBookingPrefill?.tier}
        onClose={() => {
          setBookingModalOpen(false);
          setPendingBookingPrefill(null);
        }}
        onSubmitBooking={handleSubmitBooking}
      />

      <EliteMilestoneModal
        open={eliteModalOpen}
        lang={lang}
        thresholdEur={config.minWithdrawalEur || 10000}
        newDailyCapEur={(config.dailyClickerMax || 2000) * 2}
        onClose={() => setEliteModalOpen(false)}
      />

      <BufferOverlay
        mode={bufferMode}
        lang={lang}
        userName={bufferUserName}
        targetLang={bufferTargetLang}
        progressPct={bufferProgress}
      />

      {viewMode !== 'admin' && (
        <SupportBubbleWidget
          lang={lang}
          open={supportOpen}
          onToggleOpen={(next) => setSupportOpen((prev) => (typeof next === 'boolean' ? next : !prev))}
          currentUser={currentUser}
          messages={messages}
          supportEmail={config.publicSupportEmail}
          supportPhone={config.publicSupportPhone}
          onSendUserMessage={(n, e, m, direct) => {
            void handleSendUserMessage(n, e, m, direct);
          }}
          onReceiveAssistantReply={(email, name, txt) => {
            void handleReceiveAssistantReply(email, name, txt);
          }}
          onMarkUserRead={(email) => {
            void handleMarkUserRead(email);
          }}
          onQuickReserve={() => {
            setSupportOpen(false);
            if (currentUser && memberToken) {
              setBookingModalOpen(true);
            } else {
              setAuthInitialTab('login');
              setAuthModalOpen(true);
            }
          }}
        />
      )}
      <OfflineIndicator lang={lang} />
    </>
  );
}
