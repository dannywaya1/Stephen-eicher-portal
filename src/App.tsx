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
      const data = await api.fetchBootstrap();
      setConfig(data.config);
      setGallery(data.gallery);
      setCharities(data.charities);
      setVolunteerPlans(data.volunteerPlans);
      setCommunityImpact(data.communityImpact);
      if (data.siteMedia) setSiteMedia(data.siteMedia);
      if (data.volunteerLeaderboard) setVolunteerLeaderboard(data.volunteerLeaderboard);
      if (data.cmsContent) setCmsContent(data.cmsContent);
      if (data.tourDates) setTourDates(data.tourDates);
      setSyncError(null);
    } catch {
      // Keep saved public showcase data quietly without cluttering auth or public pages
    }
  }, []);

  const refreshMemberState = useCallback(async (tokenToUse: string) => {
    try {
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
      setSyncError(
        lang === 'fr'
          ? 'Impossible d’actualiser votre profil pour le moment.'
          : 'Could not refresh your member account right now.'
      );
    }
  }, [lang]);

  const refreshAdminOverview = useCallback(async (tokenToUse: string) => {
    setAdminOverviewLoading(true);
    try {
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
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? (err as { status?: number }).status
          : undefined;
      if (status === 401) {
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
    if (!adminToken) return;
    void refreshAdminOverview(adminToken);
    const interval = window.setInterval(() => {
      void refreshAdminOverview(adminToken);
    }, 15000);
    return () => window.clearInterval(interval);
  }, [adminToken, refreshAdminOverview]);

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

  // Authentication via SQLite backend
  const handleLoginSubmit = async (
    email: string,
    password: string
  ): Promise<{ ok: boolean; error?: string; pending?: boolean }> => {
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
        if (pendingBookingPrefill) {
          setBookingModalOpen(true);
        }
      });
      return { ok: true };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Login failed';
      return {
        ok: false,
        error: msg,
        pending: msg.toLowerCase().includes('pending'),
      };
    }
  };

  const handleRegisterSubmit = async (
    name: string,
    email: string,
    password: string,
    city: string
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const { user, token } = await api.registerMember({
        name,
        email,
        password,
        city,
        lang,
        currency,
      });

      setAuthModalOpen(false);
      setBufferUserName(user.name);
      playSuccessChime(muted);

      animateOverlay('signup', 1350, () => {
        if (token && user.approved) {
          setMemberToken(token);
          setCurrentUser(user);
          void refreshMemberState(token);
          setViewMode('dashboard');
          notify({
            title: lang === 'fr' ? 'Bienvenue sur votre espace !' : 'Welcome aboard!',
            description:
              lang === 'fr'
                ? `Votre dépôt de bienvenue de €${config.welcomeBonusAmount} a été crédité.`
                : `Your €${config.welcomeBonusAmount} welcome deposit has been credited.`,
            variant: 'success',
          });
        } else {
          setAuthInitialTab('login');
          setAuthModalOpen(true);
          notify({
            title: lang === 'fr' ? 'Compte créé !' : 'Registration Submitted!',
            description:
              lang === 'fr'
                ? `Votre compte attend l’approbation Admin pour créditer €${config.welcomeBonusAmount}.`
                : `Awaiting Admin approval — you get €${config.welcomeBonusAmount} welcome deposit upon approval.`,
            variant: 'info',
          });
        }
      });
      return { ok: true };
    } catch (err: unknown) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Registration error',
      };
    }
  };

  const handleLogout = () => {
    setBufferUserName(currentUser?.name || 'Member');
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

  // Clicker & Boosters synced to SQLite
  const handleClickerTap = async (earnedEur: number, pointsEarned = 5) => {
    if (!memberToken || !currentUser) return;
    try {
      const res = await api.postClickerTap(memberToken, earnedEur, pointsEarned);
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
    if (!memberToken) return;
    try {
      const res = await api.postPurchaseBooster(memberToken, costPoints, kind, crateEur);
      setCurrentUser(res.user);
      setClicker(res.clicker);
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
    } catch {
      // ignore
    }
  };

  const handleEarnArcadePoints = async (pointsEarned: number) => {
    if (!memberToken) return;
    try {
      const res = await api.postArcadePoints(memberToken, pointsEarned, 1);
      setCurrentUser(res.user);
      setClicker(res.clicker);
    } catch {
      // ignore transient error
    }
  };

  const handleClaimDailyCheckIn = async () => {
    if (!memberToken) return null;
    try {
      const res = await api.postDailyCheckIn(memberToken);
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
    if (!memberToken) return;
    const res = await api.postConvertPoints(memberToken, points);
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
  };

  const handleSubmitWithdrawal = async (
    amountEur: number,
    method: string,
    destination: string
  ) => {
    if (!memberToken) return;
    const res = await api.submitWithdrawalRequest(memberToken, { amountEur, method, destination });
    setCurrentUser(res.user);
    await refreshMemberState(memberToken);
    if (adminToken) await refreshAdminOverview(adminToken);
    notify({
      title: `Withdrawal Request Submitted (€${amountEur.toLocaleString('en-US')})`,
      description: 'Management Desk has been alerted.',
      variant: 'success',
    });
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
    if (!memberToken) return;
    const res = await api.savePayoutMethod(memberToken, payload);
    setMemberPayoutMethods(res.payoutMethods);
    notify({
      title: lang === 'fr' ? 'Compte / Carte enregistré(e)' : 'Payout Destination Saved',
      description: `${res.payoutMethod.label} · ${res.payoutMethod.maskedRef}`,
      variant: 'success',
    });
  };

  const handleSetDefaultPayoutMethod = async (id: number) => {
    if (!memberToken) return;
    const res = await api.setDefaultPayoutMethod(memberToken, id);
    setMemberPayoutMethods(res.payoutMethods);
    notify({
      title: lang === 'fr' ? 'Méthode par défaut mise à jour' : 'Default payout method updated',
      variant: 'info',
    });
  };

  const handleDeletePayoutMethod = async (id: number) => {
    if (!memberToken) return;
    const res = await api.deletePayoutMethod(memberToken, id);
    setMemberPayoutMethods(res.payoutMethods);
    notify({
      title: lang === 'fr' ? 'Compte / Carte supprimé(e)' : 'Saved destination removed',
      variant: 'info',
    });
  };

  const handleSubmitBooking = async (
    date: string,
    venue: string,
    tier: string,
    extras?: { quantity?: number; priceEur?: number; paymentReference?: string }
  ) => {
    if (!memberToken) return;
    try {
      await api.createMemberBooking(memberToken, date, venue, tier, extras);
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

  // Multi-time Volunteer Form Submission -> SQLite + Member Reward Credit + Admin Notification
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
  };

  // Support Chat & Contact Request two-way SQLite messaging
  const handleSendUserMessage = useCallback(
    async (senderName: string, senderEmail: string, message: string, isDirectDesk = false) => {
      try {
        const { message: saved } = await api.sendSupportMessage({
          senderName,
          senderEmail,
          senderRole: 'user',
          message,
          readByUser: true,
        });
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
      } catch {
        // ignore
      }
    },
    [adminToken, lang, muted, notify, refreshAdminOverview]
  );

  const handleReceiveAssistantReply = useCallback(
    async (targetEmail: string, targetName: string, replyText: string) => {
      try {
        const { message: saved } = await api.sendSupportMessage({
          senderName: targetName,
          senderEmail: targetEmail,
          senderRole: 'assistant',
          message: replyText,
          readByUser: supportOpen,
        });
        setMessages((prev) => [...prev, saved]);
      } catch {
        // ignore
      }
    },
    [supportOpen]
  );

  const handleMarkUserRead = useCallback(async (targetEmail: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.senderEmail.toLowerCase() === targetEmail.toLowerCase() && !m.readByUser
          ? { ...m, readByUser: true }
          : m
      )
    );
    try {
      await api.markUserThreadRead(targetEmail);
    } catch {
      // ignore
    }
  }, []);

  // Admin Handlers wired to SQLite REST API + Cross-Platform Live Refresh
  const handleAdminApproveUser = async (userId: number) => {
    if (!adminToken) return;
    const res = await api.adminApproveUser(adminToken, userId);
    await refreshAdminOverview(adminToken);
    if (currentUser?.id === userId && memberToken) {
      await refreshMemberState(memberToken);
    }
    notify({
      title: lang === 'fr' ? 'Membre approuvé' : 'Member Approved',
      description: `${res.user.name} (+€${res.credited})`,
      variant: 'success',
    });
  };

  const handleAdminCreateUser = async (
    name: string,
    email: string,
    password: string,
    city: string
  ): Promise<boolean> => {
    if (!adminToken) return false;
    try {
      const { user } = await api.adminCreateUser(adminToken, { name, email, password, city });
      await refreshAdminOverview(adminToken);
      notify({
        title: lang === 'fr' ? 'Membre créé' : 'Member Created',
        description: `${user.name} · +€${config.welcomeBonusAmount}`,
        variant: 'success',
      });
      return true;
    } catch {
      return false;
    }
  };

  const handleAdminUpdateUser = async (
    userId: number,
    updates: Partial<SiteUser> & { newPassword?: string }
  ) => {
    if (!adminToken) return;
    await api.adminUpdateUser(adminToken, userId, updates);
    await refreshAdminOverview(adminToken);
    if (currentUser?.id === userId && memberToken) {
      await refreshMemberState(memberToken);
    }
    notify({
      title: lang === 'fr' ? 'Membre mis à jour' : 'Member Updated',
      variant: 'success',
    });
  };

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
            if (adminToken) {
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
            if (!adminToken) return;
            await api.adminAdjustUserBalance(adminToken, userId, delta);
            await refreshAdminOverview(adminToken);
            if (currentUser?.id === userId && memberToken) await refreshMemberState(memberToken);
          }}
          onDeleteUser={async (userId) => {
            if (!adminToken) return;
            await api.adminDeleteUser(adminToken, userId);
            await refreshAdminOverview(adminToken);
          }}
          onUpdateBookingStatus={async (
            id: number,
            status: BookingStatus,
            extras?: { paymentStatus?: BookingPaymentStatus; adminNote?: string }
          ) => {
            if (!adminToken) return;
            const res = await api.adminUpdateBookingStatus(adminToken, id, status, extras);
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
          }}
          onDeleteBooking={async (id: number) => {
            if (!adminToken) return;
            await api.adminDeleteBooking(adminToken, id);
            await refreshAdminOverview(adminToken);
            if (memberToken) await refreshMemberState(memberToken);
          }}
          onAddGalleryItem={async (item) => {
            if (!adminToken) return;
            await api.adminAddGalleryItem(adminToken, item);
            await refreshAdminOverview(adminToken);
            await refreshBootstrap();
            broadcastSync();
            notify({
              title: lang === 'fr' ? 'Image ajoutée à la Galerie 3D' : 'Added to 3D Gallery',
              variant: 'success',
            });
          }}
          onUpdateGalleryItem={async (id, updates) => {
            if (!adminToken) return;
            await api.adminUpdateGalleryItem(adminToken, id, updates);
            await refreshAdminOverview(adminToken);
            await refreshBootstrap();
            broadcastSync();
            notify({ title: 'Gallery card updated', variant: 'success' });
          }}
          onDeleteGalleryItem={async (id) => {
            if (!adminToken) return;
            await api.adminDeleteGalleryItem(adminToken, id);
            await refreshAdminOverview(adminToken);
            await refreshBootstrap();
            broadcastSync();
          }}
          onBulkDeleteGallery={async (ids) => {
            if (!adminToken) return;
            const res = await api.adminBulkDeleteGallery(adminToken, ids);
            await refreshAdminOverview(adminToken);
            await refreshBootstrap();
            broadcastSync();
            notify({ title: `Deleted ${res.deleted} gallery item(s)`, variant: 'info' });
          }}
          onUploadMedia={async (items) => {
            if (!adminToken) return;
            const res = await api.adminUploadMedia(adminToken, items);
            await refreshAdminOverview(adminToken);
            await refreshBootstrap();
            broadcastSync();
            notify({ title: `Uploaded ${res.uploaded.length} image(s)`, variant: 'success' });
          }}
          onReplaceMedia={async (oldFilename, dataUrl, newFilename) => {
            if (!adminToken) return;
            await api.adminReplaceMedia(adminToken, {
              oldFilename,
              filename: newFilename,
              dataUrl,
            });
            await refreshAdminOverview(adminToken);
            await refreshBootstrap();
            broadcastSync();
            notify({ title: 'Image replaced & updated live across platform', variant: 'success' });
          }}
          onDeleteMedia={async (filename) => {
            if (!adminToken) return;
            await api.adminDeleteMedia(adminToken, filename);
            await refreshAdminOverview(adminToken);
            await refreshBootstrap();
            broadcastSync();
            notify({ title: 'Media file deleted', variant: 'info' });
          }}
          onBulkDeleteMedia={async (filenames) => {
            if (!adminToken) return;
            const res = await api.adminBulkDeleteMedia(adminToken, filenames);
            await refreshAdminOverview(adminToken);
            await refreshBootstrap();
            broadcastSync();
            notify({ title: `Deleted ${res.deleted} media file(s)`, variant: 'info' });
          }}
          onUpdateSiteMedia={async (slots) => {
            if (!adminToken) return;
            await api.adminUpdateSiteMedia(adminToken, slots);
            await refreshAdminOverview(adminToken);
            await refreshBootstrap();
            broadcastSync();
            notify({ title: 'Live site banner updated!', variant: 'success' });
          }}
          onReviewWithdrawal={async (id: number, status: WithdrawalStatus, adminNote: string) => {
            if (!adminToken) return;
            await api.adminReviewWithdrawal(adminToken, id, status, adminNote);
            await refreshAdminOverview(adminToken);
            if (memberToken) await refreshMemberState(memberToken);
            notify({ title: `Withdrawal marked ${status}`, variant: status === 'approved' ? 'success' : 'info' });
          }}
          onSaveVolunteerPlan={async (plan) => {
            if (!adminToken) return;
            await api.adminSaveVolunteerPlan(adminToken, plan);
            await refreshAdminOverview(adminToken);
            notify({ title: lang === 'fr' ? 'Plan bénévole enregistré' : 'Volunteer Plan Saved', variant: 'success' });
          }}
          onDeleteVolunteerPlan={async (id) => {
            if (!adminToken) return;
            await api.adminDeleteVolunteerPlan(adminToken, id);
            await refreshAdminOverview(adminToken);
          }}
          onSaveCharity={async (charity) => {
            if (!adminToken) return;
            await api.adminSaveCharity(adminToken, charity);
            await refreshAdminOverview(adminToken);
            notify({ title: lang === 'fr' ? 'Association enregistrée' : 'Charity Saved', variant: 'success' });
          }}
          onDeleteCharity={async (id) => {
            if (!adminToken) return;
            await api.adminDeleteCharity(adminToken, id);
            await refreshAdminOverview(adminToken);
          }}
          onUpdateVolunteerApp={async (id: number, status: VolunteerStatus, adminReply: string) => {
            if (!adminToken) return;
            const res = await api.adminUpdateVolunteerApp(adminToken, id, status, adminReply);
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
          }}
          onUpdateConfig={async (nextCfg) => {
            if (!adminToken) return;
            await api.adminSaveConfig(adminToken, nextCfg);
            await refreshAdminOverview(adminToken);
            await refreshBootstrap();
          }}
          adminAccount={adminAccount}
          onUpdateAdminCredentials={async (payload) => {
            if (!adminToken) return;
            const res = await api.adminUpdateCredentials(adminToken, payload);
            setAdminAccount(res.adminAccount);
            notify({
              title: lang === 'fr' ? 'Identifiants Admin mis à jour' : 'Admin Credentials Updated',
              description: res.adminAccount.email,
              variant: 'success',
            });
          }}
          onMarkMessagesReadByAdmin={async () => {
            if (!adminToken) return;
            await api.adminMarkMessagesRead(adminToken);
            await refreshAdminOverview(adminToken);
          }}
          onAdminReplyMessage={async (targetEmail, targetName, replyText) => {
            if (!adminToken) return;
            await api.adminReplySupportMessage(adminToken, targetEmail, targetName, replyText);
            await refreshAdminOverview(adminToken);
            if (memberToken) await refreshMemberState(memberToken);
            playSuccessChime(muted);
            notify({
              title: lang === 'fr' ? 'Réponse envoyée au membre' : 'Reply Sent to Member',
              description: targetName,
              variant: 'success',
            });
          }}
          onMarkNotificationsRead={async () => {
            if (!adminToken) return;
            await api.adminMarkNotificationsRead(adminToken);
            await refreshAdminOverview(adminToken);
          }}
          onTestNotification={async () => {
            if (!adminToken) return;
            const res = await api.adminTestNotification(adminToken);
            await refreshAdminOverview(adminToken);
            notify({
              title: 'Test alert logged',
              description: `Management inbox recorded · Automation ${res.dispatch.webhookStatus}`,
              variant: 'success',
            });
          }}
          pushSubscribed={push.isSubscribed}
          pushBusy={push.busy}
          onTogglePush={handleTogglePush}
          cmsContent={cmsContent}
          tourDates={tourDates}
          dbStats={dbStats}
          dbStatsLoading={dbStatsLoading}
          onSaveCms={async (updates) => {
            if (!adminToken) return;
            await api.adminUpdateCmsContent(adminToken, updates);
            await refreshAdminOverview(adminToken);
            await refreshBootstrap();
            broadcastSync();
            notify({
              title: lang === 'fr' ? 'Contenu CMS publié' : 'CMS content published live',
              variant: 'success',
            });
          }}
          onResetCms={async () => {
            if (!adminToken) return;
            await api.adminResetCmsContent(adminToken);
            await refreshAdminOverview(adminToken);
            await refreshBootstrap();
            broadcastSync();
            notify({
              title: lang === 'fr' ? 'Contenu réinitialisé' : 'CMS reset to defaults',
              variant: 'info',
            });
          }}
          onSaveTourDate={async (tour) => {
            if (!adminToken) return;
            await api.adminSaveTourDate(adminToken, tour);
            await refreshAdminOverview(adminToken);
            await refreshBootstrap();
            broadcastSync();
            notify({
              title: lang === 'fr' ? 'Date de tournée enregistrée' : 'Tour date saved live',
              variant: 'success',
            });
          }}
          onDeleteTourDate={async (id) => {
            if (!adminToken) return;
            await api.adminDeleteTourDate(adminToken, id);
            await refreshAdminOverview(adminToken);
            await refreshBootstrap();
            broadcastSync();
            notify({
              title: lang === 'fr' ? 'Date supprimée' : 'Tour date removed',
              variant: 'info',
            });
          }}
          onResetDefaultGallery={async () => {
            if (!adminToken) return;
            await api.adminResetDefaultGallery(adminToken);
            await refreshAdminOverview(adminToken);
            await refreshBootstrap();
            broadcastSync();
            notify({
              title: lang === 'fr' ? 'Galerie par défaut restaurée' : 'Default gallery restored',
              variant: 'info',
            });
          }}
          onRefreshDbStats={async () => {
            if (!adminToken) return;
            setDbStatsLoading(true);
            try {
              const stats = await api.adminFetchDatabaseStats(adminToken);
              setDbStats(stats);
            } catch {
              notify({ title: 'Unable to load database stats', variant: 'error' });
            } finally {
              setDbStatsLoading(false);
            }
          }}
          onExportDbJson={async () => {
            if (!adminToken) return;
            try {
              const payload = await api.adminExportDatabaseJson(adminToken);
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
          onResetExpiredClicks={() => {
            if (memberToken) void refreshMemberState(memberToken);
          }}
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
