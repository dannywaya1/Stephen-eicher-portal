import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Award,
  CheckCircle2,
  CreditCard,
  Disc3,
  Download,
  Flame,
  Gamepad2,
  Globe,
  HeartHandshake,
  LayoutDashboard,
  Lock,
  LogOut,
  MessageCircle,
  Moon,
  PieChart,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Trash2,
  TrendingUp,
  Trophy,
  Volume2,
  VolumeX,
  Wallet,
  Zap,
} from 'lucide-react';
import { SUPPORTED_LANGUAGES, getUI } from '../services/i18n';
import {
  DAILY_MILESTONES,
  DISCOGRAPHY,
  POP_PALETTE,
  TOUR_DATES,
  buildManagementMailto,
  formatMoney,
  playBoosterSurge,
  playFeverTrigger,
  playSuccessChime,
  playTapHarmonic,
} from '../services/refData';
import {
  BalanceLedgerEntry,
  ClickerData,
  DailyCheckInStatus,
  DisplayCurrency,
  Lang,
  PayoutMethodKind,
  PlatformConfig,
  SavedPayoutMethod,
  SiteBooking,
  SiteUser,
  ThemeMode,
  VolunteerApplication,
  WithdrawalRequest,
} from '../types';
import { AnimatedNumber } from './AnimatedNumber';
import { DailyCheckInPanel } from './DailyCheckInPanel';
import { MemberAccessCard } from './MemberAccessCard';
import { StageVinylArcade } from './StageVinylArcade';
import { BookingPassModal, downloadTicketPng } from './DigitalPasses';
import { PWAInstallButton, PushAlertToggle } from './PWAControls';

interface ClientDashboardProps {
  lang: Lang;
  currency: DisplayCurrency;
  theme: ThemeMode;
  muted: boolean;
  user: SiteUser;
  bookings: SiteBooking[];
  ledger: BalanceLedgerEntry[];
  volunteerApplications: VolunteerApplication[];
  withdrawals?: WithdrawalRequest[];
  payoutMethods?: SavedPayoutMethod[];
  checkIn?: DailyCheckInStatus;
  clicker: ClickerData;
  config: PlatformConfig;
  pushSubscribed?: boolean;
  pushBusy?: boolean;
  onTogglePush?: () => void;
  onSendTestPush?: () => void;
  onClickerTap: (amountEur: number, pointsEarned?: number) => void;
  onEarnArcadePoints?: (points: number) => void;
  onConvertPoints?: (points: number) => Promise<void>;
  onSubmitWithdrawal?: (amountEur: number, method: string, destination: string) => Promise<void>;
  onSavePayoutMethod?: (payload: {
    kind: PayoutMethodKind;
    label: string;
    accountHolder: string;
    institution: string;
    accountRef: string;
    expiry?: string;
    brand?: string;
    isDefault?: boolean;
  }) => Promise<void>;
  onSetDefaultPayoutMethod?: (id: number) => Promise<void>;
  onDeletePayoutMethod?: (id: number) => Promise<void>;
  onClaimDailyCheckIn?: () => Promise<{
    earnedEur: number;
    milestoneHit: boolean;
    milestoneBonusEur: number;
    unlockedBadge: string | null;
  } | null>;
  onPurchaseBooster: (costPoints: number, kind: 'crate' | 'surge', crateEur?: number) => void;
  onResetExpiredClicks: () => void;
  onOpenBookingModal: () => void;
  onOpenVolunteerPage: () => void;
  onLogout: () => void;
  onBackToSite: () => void;
  onSelectLang: (lang: Lang) => void;
  onChangeCurrency: (curr: DisplayCurrency) => void;
  onToggleTheme: () => void;
  onToggleMute: () => void;
  onOpenSupport: () => void;
  onOpenEliteModal?: () => void;
  onUpdateProfile?: (updates: {
    name: string;
    city: string;
    preferredLang: Lang;
    preferredCurrency: DisplayCurrency;
  }) => Promise<void>;
  onRequestPasswordReset?: (email: string) => Promise<void>;
  onNotify?: (msg: string, tone?: 'success' | 'info' | 'warning') => void;
}

type DashView = 'overview' | 'wallet' | 'games' | 'rewards' | 'portfolio';
type ChartRange = '1D' | '1M' | '1Y';

interface TapPopBurst {
  id: number;
  label: string;
  xPct: number;
  yOffset: number;
  color: string;
  scale: number;
  rotate: number;
}

const CHART_PATHS: Record<ChartRange, string> = {
  '1D': 'M0,150 C50,150 100,100 150,120 C200,140 250,50 300,50 C350,50 400,150 450,120 C475,100 500,50 500,50',
  '1M': 'M0,170 C70,155 120,130 190,110 C250,95 310,115 370,75 C420,45 460,55 500,30',
  '1Y': 'M0,185 C80,175 140,140 210,130 C280,120 330,70 400,60 C440,54 475,28 500,20',
};

const RHYTHM_PADS = [
  { keyLabel: 'D', note: 'C4 · Acoustique', freq: 261.63, color: '#FFD86B', earn: 18 },
  { keyLabel: 'F', note: 'E4 · Arpège', freq: 329.63, color: '#2ED47A', earn: 22 },
  { keyLabel: 'J', note: 'G4 · Accord', freq: 392.0, color: '#06B6D4', earn: 26 },
  { keyLabel: 'K', note: 'C5 · Rappel', freq: 523.25, color: '#A855F7', earn: 32 },
];

export const ClientDashboard: React.FC<ClientDashboardProps> = ({
  lang,
  currency,
  theme,
  muted,
  user,
  bookings,
  ledger,
  volunteerApplications,
  withdrawals = [],
  payoutMethods = [],
  checkIn,
  clicker,
  config,
  pushSubscribed = false,
  pushBusy = false,
  onTogglePush,
  onSendTestPush,
  onClickerTap,
  onEarnArcadePoints,
  onConvertPoints,
  onSubmitWithdrawal,
  onSavePayoutMethod,
  onSetDefaultPayoutMethod,
  onDeletePayoutMethod,
  onClaimDailyCheckIn,
  onPurchaseBooster,
  onResetExpiredClicks,
  onOpenBookingModal,
  onOpenVolunteerPage,
  onLogout,
  onBackToSite,
  onSelectLang,
  onChangeCurrency,
  onToggleTheme,
  onToggleMute,
  onOpenSupport,
  onOpenEliteModal,
  onUpdateProfile,
  onRequestPasswordReset,
  onNotify = () => {},
}) => {
  const ui = getUI(lang);
  const fr = lang === 'fr';
  const prefersReduced = useReducedMotion();
  const [view, setView] = useState<DashView>('overview');
  const [profileName, setProfileName] = useState(user.name);
  const [profileCity, setProfileCity] = useState(user.city || '');
  const [profileLang, setProfileLang] = useState<Lang>(user.preferredLang || lang);
  const [profileCurrency, setProfileCurrency] = useState<DisplayCurrency>(user.preferredCurrency || currency);
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setProfileName(user.name);
    setProfileCity(user.city || '');
    setProfileLang(user.preferredLang || lang);
    setProfileCurrency(user.preferredCurrency || currency);
  }, [user.name, user.city, user.preferredLang, user.preferredCurrency, lang, currency]);
  const [chartRange, setChartRange] = useState<ChartRange>('1D');
  const [searchQuery, setSearchQuery] = useState('');
  const [countdownText, setCountdownText] = useState('');
  const [langMenuOpen, setLangMenuOpen] = useState(false);

  // Speed-reactive tap cadence & colorful multi-pop state
  const tapTimesRef = useRef<number[]>([]);
  const [cadenceMult, setCadenceMult] = useState(1);
  const [cadenceCallout, setCadenceCallout] = useState('');
  const [pops, setPops] = useState<TapPopBurst[]>([]);
  const [shockwaveKey, setShockwaveKey] = useState(0);

  // Top Balance Card live delta animation whenever balance climbs
  const prevBalanceRef = useRef<number>(user.balance);
  const [balanceDeltas, setBalanceDeltas] = useState<{ id: number; amount: number }[]>([]);
  const [balancePulseKey, setBalancePulseKey] = useState(0);
  const [ineligibleBanner, setIneligibleBanner] = useState('');

  useEffect(() => {
    const prev = prevBalanceRef.current;
    const diff = Math.round((user.balance - prev) * 100) / 100;
    prevBalanceRef.current = user.balance;
    if (diff > 0) {
      const id = Date.now() + Math.random();
      setBalanceDeltas((curr) => [...curr.slice(-4), { id, amount: diff }]);
      setBalancePulseKey((k) => k + 1);
      window.setTimeout(() => {
        setBalanceDeltas((curr) => curr.filter((d) => d.id !== id));
      }, 1400);
    }
  }, [user.balance]);

  // Active 2x Tempo Surge booster (ends at timestamp ms)
  const [surgeEndsAt, setSurgeEndsAt] = useState(0);
  const [surgeSecLeft, setSurgeSecLeft] = useState(0);

  // Rhythm pad game state
  const [activePadIdx, setActivePadIdx] = useState<number | null>(null);
  const [targetPadIdx, setTargetPadIdx] = useState(0);
  const [padCombo, setPadCombo] = useState(0);

  // Splash bubble bursts around the tap circle
  const [bubbles, setBubbles] = useState<
    { id: number; dx: number; dy: number; size: number; color: string }[]
  >([]);

  // Points conversion & Withdrawal + Saved Payout Method form state
  const [convertPtsInput, setConvertPtsInput] = useState('100');
  const [convertingPts, setConvertingPts] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('10000');
  const [withdrawMethod, setWithdrawMethod] = useState('Direct Account Payout');
  const [withdrawDest, setWithdrawDest] = useState('');
  const [selectedMethodId, setSelectedMethodId] = useState<number | null>(null);
  const [submittingWithdraw, setSubmittingWithdraw] = useState(false);
  const [withdrawSuccessMsg, setWithdrawSuccessMsg] = useState('');
  const [selectedPassBooking, setSelectedPassBooking] = useState<SiteBooking | null>(null);

  // Add Saved Account / Card form state
  const [showAddMethod, setShowAddMethod] = useState(false);
  const [newMethodKind, setNewMethodKind] = useState<PayoutMethodKind>('bank');
  const [newMethodLabel, setNewMethodLabel] = useState('');
  const [newMethodHolder, setNewMethodHolder] = useState(user.name);
  const [newMethodInstitution, setNewMethodInstitution] = useState('');
  const [newMethodRef, setNewMethodRef] = useState('');
  const [newMethodExpiry, setNewMethodExpiry] = useState('');
  const [newMethodDefault, setNewMethodDefault] = useState(true);
  const [savingMethod, setSavingMethod] = useState(false);
  const [methodFormError, setMethodFormError] = useState('');

  // Auto-select default saved payout method when payoutMethods changes
  useEffect(() => {
    if (payoutMethods.length === 0) {
      setSelectedMethodId((prev) => (prev === null ? prev : null));
      return;
    }
    const chosen =
      payoutMethods.find((m) => m.id === selectedMethodId) ||
      payoutMethods.find((m) => m.isDefault) ||
      payoutMethods[0];
    if (chosen) {
      if (chosen.id !== selectedMethodId) {
        setSelectedMethodId(chosen.id);
      }
      setWithdrawMethod(
        chosen.kind === 'card'
          ? `Card Payout (${chosen.brand || 'Card'})`
          : chosen.kind === 'wallet'
            ? `Digital Wallet (${chosen.institution})`
            : `Direct Payout (${chosen.institution})`
      );
      setWithdrawDest(`${chosen.label} · ${chosen.maskedRef} (${chosen.accountHolder})`);
    }
  }, [payoutMethods, selectedMethodId]);

  const surgeActive = surgeSecLeft > 0;
  const userPoints = user.points ?? 0;
  const userLevel = user.level || 1;
  const userXp = user.xp || 0;
  const nextLevelXp = userLevel * userLevel * 100;
  const prevLevelXp = (userLevel - 1) * (userLevel - 1) * 100;
  const levelProgressPct = Math.min(
    100,
    Math.max(4, Math.round(((userXp - prevLevelXp) / Math.max(1, nextLevelXp - prevLevelXp)) * 100))
  );
  const minWithdrawalEur = config.minWithdrawalEur || 10000;
  const pointsRate = Math.max(1, config.pointsPerEuroRate || 4);
  const isWithdrawEligible = user.balance >= minWithdrawalEur;
  const withdrawRemainingEur = Math.max(0, Math.ceil(minWithdrawalEur - user.balance));
  const withdrawPct = Math.min(100, Math.round((user.balance / Math.max(1, minWithdrawalEur)) * 100));

  const safeCheckIn: DailyCheckInStatus = checkIn || {
    canClaimToday: true,
    claimedToday: false,
    streak: user.checkInStreak || 0,
    lastCheckInDate: user.lastCheckInDate || '',
    todayKey: new Date().toISOString().slice(0, 10),
    dailyRewardEur: config.dailyCheckInEur || 20,
    cycleBonusEur: config.streak7BonusEur || 50,
    cycleBonusPoints: config.streak7BonusPoints || 150,
    totalCheckIns: user.totalCheckIns || 0,
  };

  const rankTitle = useMemo(() => {
    if (userPoints >= 1200) return fr ? 'Légende de Montreux' : 'Montreux Legend';
    if (userPoints >= 600) return fr ? 'Tête d’Affiche' : 'Olympia Headliner';
    if (userPoints >= 200) return fr ? 'Rappel Acoustique' : 'Acoustic Encore';
    return fr ? 'Membre Scène' : 'Stage Member';
  }, [userPoints, fr]);

  const myBookings = useMemo(
    () => bookings.filter((b) => b.clientEmail.toLowerCase() === user.email.toLowerCase()),
    [bookings, user.email]
  );

  const myLedger = useMemo(
    () => ledger.filter((l) => l.userEmail.toLowerCase() === user.email.toLowerCase()).slice(0, 6),
    [ledger, user.email]
  );

  const eliteMultiplier = user.earningMultiplier || (user.eliteUnlocked ? 2 : 1);
  const checkInStreak = safeCheckIn.streak || 0;
  const streakPtsBoost =
    checkInStreak >= 14 ? 1.5 : checkInStreak >= 7 ? 1.3 : checkInStreak >= 3 ? 1.15 : 1.0;
  const dailyMax =
    user.personalDailyCap ||
    (user.eliteUnlocked ? (config.dailyClickerMax || 2000) * 2 : config.dailyClickerMax || 2000);
  const remainingToday = Math.max(0, dailyMax - clicker.earnedToday);
  const isLockedOut = remainingToday <= 0 && Date.now() < clicker.nextReset;
  const progressPct = Math.min(100, Math.round((clicker.earnedToday / dailyMax) * 100));

  useEffect(() => {
    if (!surgeEndsAt) {
      setSurgeSecLeft(0);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.ceil((surgeEndsAt - Date.now()) / 1000));
      setSurgeSecLeft(left);
      if (left <= 0) setSurgeEndsAt(0);
    };
    tick();
    const t = window.setInterval(tick, 250);
    return () => window.clearInterval(t);
  }, [surgeEndsAt]);

  const onResetExpiredClicksRef = useRef(onResetExpiredClicks);
  onResetExpiredClicksRef.current = onResetExpiredClicks;

  useEffect(() => {
    if (!(remainingToday <= 0 && clicker.nextReset > Date.now())) {
      setCountdownText('');
      return;
    }

    let triggeredReset = false;
    const tick = () => {
      const diff = clicker.nextReset - Date.now();
      if (diff <= 0) {
        setCountdownText('');
        if (!triggeredReset) {
          triggeredReset = true;
          onResetExpiredClicksRef.current();
        }
        return;
      }
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const minutes = Math.floor((diff / (1000 * 60)) % 60);
      const seconds = Math.floor((diff / 1000) % 60);
      setCountdownText(
        fr
          ? `Prochain cycle 2 000€ dans : ${hours}h ${minutes}m ${seconds}s`
          : `Next 2,000€ cycle in: ${hours}h ${minutes}m ${seconds}s`
      );
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [remainingToday, clicker.nextReset, fr]);

  const spawnMultiColorPops = useCallback(
    (primaryLabel: string, secondaryLabel: string, count: number) => {
      const baseTime = performance.now();
      const batch: TapPopBurst[] = Array.from({ length: count }).map((_, idx) => {
        const seed = clicker.clicks + idx * 3 + Math.round(baseTime);
        const color = POP_PALETTE[seed % POP_PALETTE.length];
        const xSpread = idx === 0 ? 50 : 22 + ((seed * 17) % 58);
        return {
          id: baseTime + idx * 0.01,
          label: idx === 0 ? primaryLabel : idx === 1 ? secondaryLabel : '★',
          xPct: xSpread,
          yOffset: idx * 8,
          color,
          scale: idx === 0 ? 1.15 : 0.85,
          rotate: idx === 0 ? 0 : (idx % 2 === 0 ? 12 : -12),
        };
      });
      setPops((prev) => [...prev.slice(-18), ...batch]);
      setShockwaveKey((k) => k + 1);

      const newBubbles = Array.from({ length: Math.min(10, 5 + count) }).map((_, i) => {
        const angle = (Math.PI * 2 * i) / (5 + count) + Math.random() * 0.45;
        const dist = 52 + Math.random() * 64;
        return {
          id: baseTime + 100 + i * 0.01,
          dx: Math.round(Math.cos(angle) * dist),
          dy: Math.round(Math.sin(angle) * dist - 14),
          size: 8 + Math.round(Math.random() * 12),
          color: POP_PALETTE[(i + Math.round(baseTime)) % POP_PALETTE.length],
        };
      });
      setBubbles((prev) => [...prev.slice(-24), ...newBubbles]);

      window.setTimeout(() => {
        const ids = new Set(batch.map((b) => b.id));
        setPops((prev) => prev.filter((p) => !ids.has(p.id)));
        const bIds = new Set(newBubbles.map((b) => b.id));
        setBubbles((prev) => prev.filter((b) => !bIds.has(b.id)));
      }, 760);
    },
    [clicker.clicks]
  );

  const handleConvertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onConvertPoints) return;
    const pts = Math.floor(Number(convertPtsInput || 0));
    if (pts < pointsRate) {
      onNotify(`Enter at least ${pointsRate} Stage Points to convert.`, 'warning');
      return;
    }
    setConvertingPts(true);
    try {
      await onConvertPoints(pts);
      playSuccessChime(muted);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to convert points.', 'warning');
    } finally {
      setConvertingPts(false);
    }
  };

  const [withdrawNotice, setWithdrawNotice] = useState('');

  const handleOpenWithdrawFlow = () => {
    if (!isWithdrawEligible) {
      const msg = fr
        ? `Encore €${withdrawRemainingEur.toLocaleString('en-US')} ! Continuez à taper sur le Stage Clicker, jouer aux Jeux Scéniques ou réclamer votre Check-In pour atteindre €${minWithdrawalEur.toLocaleString('en-US')} et débloquer les retraits.`
        : `Keep tapping to reach withdrawal eligibility! Earn €${withdrawRemainingEur.toLocaleString('en-US')} more (${withdrawPct}% reached) in Stage Clicker, Stage Games, or Daily Check-In to unlock payouts at €${minWithdrawalEur.toLocaleString('en-US')}.`;
      setIneligibleBanner(msg);
      onNotify(msg, 'info');
      return;
    }
    setIneligibleBanner('');
    setWithdrawSuccessMsg('');
    setWithdrawAmount(String(Math.max(minWithdrawalEur, Math.floor(user.balance))));
    setView('wallet');
  };

  const handleAddPayoutMethodSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSavePayoutMethod) return;
    setMethodFormError('');
    setSavingMethod(true);
    try {
      await onSavePayoutMethod({
        kind: newMethodKind,
        label: newMethodLabel.trim(),
        accountHolder: newMethodHolder.trim() || user.name,
        institution: newMethodInstitution.trim(),
        accountRef: newMethodRef.trim(),
        expiry: newMethodKind === 'card' ? newMethodExpiry.trim() : '',
        isDefault: newMethodDefault,
      });
      setNewMethodLabel('');
      setNewMethodInstitution('');
      setNewMethodRef('');
      setNewMethodExpiry('');
      setShowAddMethod(false);
      playSuccessChime(muted);
    } catch (err) {
      setMethodFormError(err instanceof Error ? err.message : 'Unable to save destination.');
    } finally {
      setSavingMethod(false);
    }
  };

  const handleWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setWithdrawNotice('');
    setWithdrawSuccessMsg('');
    if (!onSubmitWithdrawal) return;
    if (user.balance < minWithdrawalEur) {
      const remaining = Math.max(0, Math.ceil(minWithdrawalEur - user.balance));
      const pct = Math.min(99, Math.round((user.balance / minWithdrawalEur) * 100));
      const msg = fr
        ? `Vous approchez du retrait (${pct}% atteint) ! Continuez à taper pour atteindre €${minWithdrawalEur.toLocaleString('en-US')} (il reste €${remaining.toLocaleString('en-US')}).`
        : `Keep tapping to reach withdrawal eligibility (${pct}% reached)! Earn €${remaining.toLocaleString('en-US')} more to reach €${minWithdrawalEur.toLocaleString('en-US')}.`;
      setWithdrawNotice(msg);
      onNotify(msg, 'info');
      return;
    }
    const amt = Math.floor(Number(withdrawAmount || 0));
    if (amt < minWithdrawalEur) {
      const msg = `Minimum withdrawal is €${minWithdrawalEur.toLocaleString('en-US')}.`;
      setWithdrawNotice(msg);
      onNotify(msg, 'warning');
      return;
    }
    if (!withdrawDest.trim() || withdrawDest.trim().length < 5) {
      const msg = fr
        ? 'Sélectionnez un compte / une carte enregistrée ou saisissez un IBAN valide.'
        : 'Select a saved account/card or provide a valid payout destination.';
      setWithdrawNotice(msg);
      onNotify(msg, 'warning');
      return;
    }
    setSubmittingWithdraw(true);
    try {
      await onSubmitWithdrawal(amt, withdrawMethod, withdrawDest.trim());
      setWithdrawNotice('');
      setWithdrawSuccessMsg(
        fr
          ? `Demande de retrait de €${amt.toLocaleString('en-US')} soumise ! Statut : EN ATTENTE — L'administration a été notifiée.`
          : `Withdrawal request for €${amt.toLocaleString('en-US')} submitted! Status: PENDING — Management has been notified.`
      );
      playSuccessChime(muted);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Withdrawal failed.';
      setWithdrawNotice(msg);
      onNotify(msg, 'warning');
    } finally {
      setSubmittingWithdraw(false);
    }
  };

  const handleStageTap = useCallback(() => {
    if (isLockedOut || remainingToday <= 0) return;

    const now = performance.now();
    const recent = [...tapTimesRef.current.filter((t) => now - t < 2500), now];
    tapTimesRef.current = recent;

    const speedCount = recent.length;
    const baseMult = speedCount >= 12 ? 4 : speedCount >= 7 ? 3 : speedCount >= 3 ? 2 : 1;
    const totalMult = baseMult * (surgeActive ? 2 : 1);
    setCadenceMult(totalMult);

    if (totalMult >= 6) setCadenceCallout(fr ? 'SURCHARGE SCÉNIQUE 6×+!' : 'STAGE OVERDRIVE!');
    else if (baseMult === 4) setCadenceCallout(fr ? 'MAESTRO SCÉNIQUE 4×!' : 'STAGE MAESTRO 4×!');
    else if (baseMult === 3) setCadenceCallout(fr ? 'TRIPLE RAPPEL 3×!' : 'TRIPLE ENCORE 3×!');
    else if (baseMult === 2) setCadenceCallout(fr ? 'RYTHME RÉGULIER 2×!' : 'STEADY GROOVE 2×!');
    else setCadenceCallout('');

    const rawEarned = (config.baseTapAmount || 25) * totalMult * eliteMultiplier;
    const credited = Math.min(rawEarned, remainingToday);
    if (credited <= 0) return;

    const rawPts = 5 * baseMult * eliteMultiplier + (surgeActive ? 8 : 0);
    const ptsEarned = Math.min(480, Math.round(rawPts * streakPtsBoost));

    if (speedCount === 12) {
      playFeverTrigger(muted);
    } else {
      playTapHarmonic(baseMult, clicker.clicks, muted);
    }
    onClickerTap(credited, ptsEarned);

    spawnMultiColorPops(
      `+${formatMoney(credited, currency, false)}`,
      `+${ptsEarned} PTS`,
      totalMult >= 3 || eliteMultiplier > 1 ? 3 : 2
    );
  }, [
    isLockedOut,
    remainingToday,
    surgeActive,
    fr,
    config.baseTapAmount,
    eliteMultiplier,
    streakPtsBoost,
    muted,
    clicker.clicks,
    onClickerTap,
    spawnMultiColorPops,
    currency,
  ]);

  const handleTriggerSurge = () => {
    if (userPoints < 40 || surgeActive || remainingToday <= 0) return;
    playBoosterSurge(muted);
    onPurchaseBooster(40, 'surge');
    setSurgeEndsAt(Date.now() + 12000);
  };

  const handleTriggerCrate = () => {
    if (userPoints < 90 || remainingToday <= 0) return;
    playBoosterSurge(muted);
    onPurchaseBooster(90, 'crate', 100);
    spawnMultiColorPops(`+${formatMoney(Math.min(100, remainingToday), currency, false)}`, 'CRATE', 3);
  };

  const handlePadHit = useCallback(
    (padIndex: number) => {
      const pad = RHYTHM_PADS[padIndex];
      if (!pad) return;
      setActivePadIdx(padIndex);
      window.setTimeout(() => setActivePadIdx((curr) => (curr === padIndex ? null : curr)), 180);

      if (remainingToday <= 0 || isLockedOut) {
        playTapHarmonic(1, padIndex, muted);
        return;
      }

      const onTarget = padIndex === targetPadIdx;
      const nextCombo = onTarget ? Math.min(12, padCombo + 1) : 1;
      setPadCombo(nextCombo);
      setTargetPadIdx((padIndex + 1 + (clicker.clicks % 3)) % RHYTHM_PADS.length);

      if (onTarget && nextCombo > 0 && nextCombo % 6 === 0) {
        playFeverTrigger(muted);
      } else {
        playTapHarmonic(Math.min(4, Math.ceil(nextCombo / 3)), padIndex, muted);
      }

      const bonusRatio = onTarget ? 1 + Math.floor(nextCombo / 3) * 0.5 : 0.6;
      const earned = Math.min(
        remainingToday,
        Math.round(pad.earn * bonusRatio * (surgeActive ? 2 : 1) * eliteMultiplier)
      );
      const pts = Math.min(
        480,
        Math.round((onTarget ? 10 + nextCombo * 2 : 4) * eliteMultiplier * streakPtsBoost)
      );
      if (earned > 0) {
        onClickerTap(earned, pts);
      }
    },
    [
      muted,
      remainingToday,
      isLockedOut,
      targetPadIdx,
      padCombo,
      clicker.clicks,
      surgeActive,
      eliteMultiplier,
      streakPtsBoost,
      onClickerTap,
    ]
  );

  // Keyboard support (D, F, J, K for Rhythm Deck + Spacebar for Stage Tap) on Stage Games tab
  useEffect(() => {
    if (view !== 'games') return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        handleStageTap();
        return;
      }
      const k = e.key.toUpperCase();
      const idx = RHYTHM_PADS.findIndex((p) => p.keyLabel === k);
      if (idx !== -1) handlePadHit(idx);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, handlePadHit, handleStageTap]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: { title: string; detail: string }[] = [];

    DISCOGRAPHY.forEach((d) => {
      if (d.title.toLowerCase().includes(q) || d.year.includes(q)) {
        results.push({ title: `${d.title} (${d.year})`, detail: fr ? d.noteFr : d.noteEn });
      }
    });
    TOUR_DATES.forEach((t) => {
      if (
        t.venue.toLowerCase().includes(q) ||
        t.city.toLowerCase().includes(q) ||
        t.country.toLowerCase().includes(q)
      ) {
        results.push({
          title: t.venue,
          detail: `${t.date} · ${t.tier}`,
        });
      }
    });
    if ('bonus'.includes(q) || '200'.includes(q) || '2000'.includes(q)) {
      results.push({
        title: ui.dailyBonusTitle,
        detail: `${formatMoney(clicker.earnedToday, currency, false)} / ${formatMoney(dailyMax, currency, false)}`,
      });
    }
    return results.slice(0, 4);
  }, [searchQuery, fr, ui.dailyBonusTitle, clicker.earnedToday, currency, dailyMax]);

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex flex-col md:flex-row">
      {/* Sidebar (Desktop) / Clean 5-Item Bottom Dock (Mobile) */}
      <aside className="fixed md:sticky bottom-0 left-0 right-0 md:top-0 md:h-screen md:w-[244px] shrink-0 bg-[var(--bg-alt)]/95 backdrop-blur-xl border-t md:border-t-0 md:border-r border-[var(--line)] z-[300] flex md:flex-col justify-between md:justify-start items-center md:items-stretch px-1.5 sm:px-2 pt-1.5 pb-[max(0.4rem,env(safe-area-inset-bottom))] md:px-5 md:py-7">
        <button
          type="button"
          onClick={onBackToSite}
          className="hidden md:block font-serif-display text-xl font-bold tracking-[0.08em] text-[var(--text)] mb-8 text-left bg-transparent border-0 cursor-pointer"
        >
          STEPHAN<span className="text-[var(--accent-green)]">EICHER</span>
        </button>

        <div className="grid grid-cols-5 md:flex md:flex-col gap-0.5 sm:gap-1 md:gap-1.5 w-full md:w-auto">
          <button
            type="button"
            onClick={() => setView('overview')}
            className={`flex flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2.5 px-1.5 md:px-4 py-2 md:py-2.5 rounded-xl text-[11px] md:text-sm cursor-pointer border transition-colors ${
              view === 'overview'
                ? 'bg-[var(--accent-green)]/12 border-[var(--accent-green)]/50 text-[var(--text)] font-medium'
                : 'bg-transparent border-transparent text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <LayoutDashboard className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap truncate max-w-full">{ui.overviewNav}</span>
          </button>

          <button
            type="button"
            onClick={() => setView('wallet')}
            className={`flex flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2.5 px-1.5 md:px-4 py-2 md:py-2.5 rounded-xl text-[11px] md:text-sm cursor-pointer border transition-colors ${
              view === 'wallet'
                ? 'bg-[var(--accent-green)]/15 border-[var(--accent-green)]/60 text-[var(--accent-green)] font-semibold'
                : 'bg-transparent border-transparent text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Wallet className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap truncate max-w-full">
              {fr ? 'Portefeuille' : 'Wallet'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setView('games')}
            className={`flex flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2.5 px-1.5 md:px-4 py-2 md:py-2.5 rounded-xl text-[11px] md:text-sm cursor-pointer border transition-colors ${
              view === 'games'
                ? 'bg-[var(--gold)]/15 border-[var(--gold)]/55 text-[var(--gold)] font-medium'
                : 'bg-transparent border-transparent text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Gamepad2 className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap truncate max-w-full">{ui.arcadeNav}</span>
          </button>

          <button
            type="button"
            onClick={() => setView('rewards')}
            className={`flex flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2.5 px-1.5 md:px-4 py-2 md:py-2.5 rounded-xl text-[11px] md:text-sm cursor-pointer border transition-colors ${
              view === 'rewards'
                ? 'bg-[var(--gold)]/15 border-[var(--gold)]/55 text-[var(--gold)] font-medium'
                : 'bg-transparent border-transparent text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Award className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap truncate max-w-full">{fr ? 'Badges' : 'Perks'}</span>
          </button>

          <button
            type="button"
            onClick={() => setView('portfolio')}
            className={`flex flex-col md:flex-row items-center justify-center md:justify-start gap-0.5 md:gap-2.5 px-1.5 md:px-4 py-2 md:py-2.5 rounded-xl text-[11px] md:text-sm cursor-pointer border transition-colors ${
              view === 'portfolio'
                ? 'bg-[var(--accent-green)]/12 border-[var(--accent-green)]/50 text-[var(--text)] font-medium'
                : 'bg-transparent border-transparent text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <PieChart className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap truncate max-w-full">{ui.portfolioNav}</span>
          </button>

          <button
            type="button"
            onClick={onOpenVolunteerPage}
            className="hidden md:flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-sm bg-[var(--accent-green)]/10 border border-[var(--accent-green)]/35 text-[var(--accent-green)] hover:bg-[var(--accent-green)]/20 cursor-pointer transition-colors"
          >
            <HeartHandshake className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">{ui.volunteerNav}</span>
          </button>

          <button
            type="button"
            onClick={onBackToSite}
            className="hidden md:flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-sm bg-transparent border border-transparent text-[var(--muted)] hover:text-[var(--text)] cursor-pointer transition-colors"
          >
            <TrendingUp className="w-4 h-4 shrink-0" />
            <span className="whitespace-nowrap">{ui.backToSiteNav}</span>
          </button>
        </div>

        {/* Rank & XP Summary (Desktop Sidebar) */}
        <div className="hidden md:block mt-8 p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--line)] space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--gold)] font-semibold">
            <span className="inline-flex items-center gap-1.5 truncate">
              <Award className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{rankTitle}</span>
            </span>
            <span className="font-mono-num text-[var(--accent-green)] shrink-0">Lv.{userLevel}</span>
          </div>
          <div className="text-lg font-mono-num text-[var(--text)] font-semibold">
            <AnimatedNumber value={userPoints} /> PTS
          </div>
          <div className="h-1.5 rounded-full bg-[var(--bg-alt)] overflow-hidden">
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${levelProgressPct}%`,
                background: 'linear-gradient(90deg, var(--accent-green), var(--gold))',
              }}
            />
          </div>
          <div className="text-[11px] text-[var(--muted)] tabular-nums">
            {safeCheckIn.streak}d streak · {(user.badges?.length || 1)} badges · {user.volunteerCount || 0}{' '}
            {fr ? 'missions' : 'missions'}
          </div>
        </div>

        <div className="hidden md:flex flex-col mt-auto pt-5 border-t border-[var(--line)]">
          <button
            type="button"
            onClick={onLogout}
            className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-sm text-[var(--muted)] hover:bg-[#8a3a3a]/15 hover:text-[var(--text)] bg-transparent border-0 cursor-pointer text-left"
          >
            <LogOut className="w-4 h-4" />
            <span>{ui.signOutNav}</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 pb-24 md:pb-8">
        {/* Responsive Top Header Bar */}
        <header className="sticky top-0 z-[220] flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-2.5 sm:gap-3 px-3.5 sm:px-9 py-3 border-b border-[var(--line)] bg-[var(--bg)]/95 backdrop-blur-xl">
          <div className="flex items-center justify-between gap-2 md:hidden pb-1">
            <button
              type="button"
              onClick={onBackToSite}
              className="font-serif-display text-lg font-bold tracking-[0.06em] text-[var(--text)] bg-transparent border-0 p-0 cursor-pointer"
            >
              STEPHAN<span className="text-[var(--accent-green)]">EICHER</span>
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenVolunteerPage}
                className="px-2.5 py-1 rounded-full bg-[var(--accent-green)]/15 border border-[var(--accent-green)]/45 text-[var(--accent-green)] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                {ui.volunteerNav}
              </button>
              <button
                type="button"
                onClick={onLogout}
                aria-label={ui.signOutNav}
                className="p-1.5 rounded-full border border-[var(--line)] bg-[var(--bg-card)] text-[var(--muted)] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="relative w-full sm:w-[320px] lg:w-[360px]">
            <div className="flex items-center gap-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-full px-4 py-2 focus-within:border-[var(--gold)] transition-colors">
              <Search className="w-4 h-4 text-[var(--muted)] shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  fr
                    ? 'Rechercher concerts, albums, bonus…'
                    : 'Search concerts, albums, daily cap…'
                }
                className="bg-transparent border-0 text-[var(--text)] placeholder-[var(--muted)]/60 text-sm outline-none w-full"
              />
            </div>

            {searchQuery.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-full mt-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-2.5 shadow-2xl z-40 space-y-1.5">
                {searchResults.length === 0 ? (
                  <div className="flex items-center justify-between px-2 py-1 text-xs text-[var(--muted)]">
                    <span>{fr ? 'Besoin d’assistance ?' : 'Need assistance?'}</span>
                    <button
                      type="button"
                      onClick={onOpenSupport}
                      className="text-[var(--gold)] font-semibold bg-transparent border-0 cursor-pointer"
                    >
                      {ui.conciergeTitle} →
                    </button>
                  </div>
                ) : (
                  searchResults.map((res) => (
                    <div key={res.title} className="px-2.5 py-2 rounded-xl hover:bg-[var(--bg-alt)]">
                      <div className="text-xs font-semibold text-[var(--gold)]">{res.title}</div>
                      <div className="text-xs text-[var(--muted)]">{res.detail}</div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-1.5 sm:gap-2 overflow-x-auto sm:overflow-visible pb-0.5 sm:pb-0 shrink-0">
            <PWAInstallButton lang={lang} compact variant="header" />
            {onTogglePush && (
              <PushAlertToggle
                lang={lang}
                compact
                isSubscribed={pushSubscribed}
                busy={pushBusy}
                onToggle={onTogglePush}
              />
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setLangMenuOpen((o) => !o)}
                aria-label="Select language"
                className="lang-toggle-ring relative w-9 h-9 rounded-full border border-[var(--line)] bg-[var(--bg-card)] flex items-center justify-center cursor-pointer text-[var(--gold)]"
              >
                <Globe className="w-4 h-4" />
              </button>
              {langMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-40 rounded-2xl bg-[var(--bg-card)] border border-[var(--line)] shadow-2xl p-1.5 z-50">
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <button
                      key={l.code}
                      type="button"
                      onClick={() => {
                        setLangMenuOpen(false);
                        if (l.code !== lang) onSelectLang(l.code);
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs cursor-pointer border-0 ${
                        l.code === lang
                          ? 'bg-[var(--gold)] text-[#0a0a0c] font-semibold'
                          : 'bg-transparent text-[var(--text)] hover:bg-[var(--bg-alt)]'
                      }`}
                    >
                      <span>
                        {l.flag} {l.native}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="w-9 h-9 rounded-full border border-[var(--line)] bg-[var(--bg-card)] flex items-center justify-center cursor-pointer text-[var(--text)] hover:border-[var(--gold)]"
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="w-9 h-9 rounded-full border border-[var(--line)] bg-[var(--bg-card)] flex items-center justify-center cursor-pointer text-[var(--text)] hover:border-[var(--gold)]"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onOpenSupport}
              className="px-3 py-2 rounded-full bg-[var(--gold)]/15 border border-[var(--gold)]/45 text-[var(--gold)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{ui.conciergeTitle}</span>
            </button>

            <div className="flex items-center gap-2 pl-1">
              <div className="w-9 h-9 rounded-full bg-[var(--accent-green)] text-[#0a0a0c] flex items-center justify-center font-bold shrink-0">
                {user.name.charAt(0).toUpperCase()}
              </div>
              <div className="hidden lg:flex flex-col leading-tight min-w-0 max-w-[160px]">
                <strong className="text-sm text-[var(--text)] truncate">{user.name}</strong>
                <span className="text-[11px] text-[var(--muted)] truncate">{user.email}</span>
              </div>
            </div>
          </div>
        </header>

        {/* FLAGSHIP TOP ACCOUNT BALANCE CARD (Always at top on Overview!) */}
        {view === 'overview' && (
          <div className="px-4 sm:px-9 pt-6">
            <motion.section
              key={`bal-${balancePulseKey}`}
              initial={prefersReduced ? undefined : { scale: 0.996 }}
              animate={{ scale: 1 }}
              transition={{ duration: 0.25 }}
              className={`relative rounded-3xl p-6 sm:p-8 border overflow-hidden transition-shadow ${
                balanceDeltas.length > 0
                  ? 'border-[var(--accent-green)]/70 shadow-[0_20px_60px_rgba(46,212,122,0.18)]'
                  : 'border-[var(--line)] shadow-[0_18px_48px_rgba(0,0,0,0.2)]'
              } bg-[var(--bg-card)]`}
            >
              {/* Subtle ambient radial corner highlight */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-24 -top-24 w-72 h-72 rounded-full opacity-25 blur-3xl"
                style={{
                  background: isWithdrawEligible
                    ? 'radial-gradient(circle, rgba(46,212,122,0.55), transparent 70%)'
                    : 'radial-gradient(circle, rgba(201,168,124,0.45), transparent 70%)',
                }}
              />

              <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                <div className="space-y-2.5 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
                      <span className="font-semibold uppercase tracking-[0.12em] text-[var(--gold)]">
                        {ui.totalBalanceLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num text-[var(--text)]">
                        {user.memberCode || `SE-${user.id}`}
                      </span>
                    </div>

                    <select
                      aria-label="Display currency"
                      value={currency}
                      onChange={(e) => onChangeCurrency(e.target.value as DisplayCurrency)}
                      className="bg-[var(--bg-alt)] border border-[var(--line)] rounded-lg px-2.5 py-1 text-xs text-[var(--text)] cursor-pointer focus:outline-none focus:border-[var(--gold)]"
                    >
                      <option value="EUR">EUR (€)</option>
                      <option value="CHF">CHF</option>
                      <option value="USD">USD ($)</option>
                      <option value="GBP">GBP (£)</option>
                    </select>
                  </div>

                  {/* Animated Account Balance + Live Floating Delta Pops */}
                  <div className="relative flex flex-wrap items-center gap-3.5 pt-1">
                    <div className="text-4xl sm:text-5xl font-light text-[var(--accent-green)] font-mono-num tabular-nums tracking-tight">
                      <AnimatedNumber
                        value={user.balance}
                        formatter={(v) => formatMoney(v, currency)}
                      />
                    </div>

                    {balanceDeltas.map((d) => (
                      <motion.span
                        key={d.id}
                        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.85 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -10 }}
                        transition={{ duration: 0.28 }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--accent-green)]/20 border border-[var(--accent-green)]/60 text-[var(--accent-green)] font-mono-num text-xs font-bold"
                      >
                        <Sparkles className="w-3 h-3" />
                        +{formatMoney(d.amount, currency, false)}
                      </motion.span>
                    ))}

                    {user.eliteUnlocked && (
                      <button
                        type="button"
                        onClick={() => onOpenEliteModal?.()}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--gold)]/20 border border-[var(--gold)]/60 text-[var(--gold)] text-xs font-mono-num font-bold cursor-pointer hover:bg-[var(--gold)]/30"
                      >
                        <Trophy className="w-3.5 h-3.5" />
                        <span>2× ELITE</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted)] font-mono-num">
                    <span className="text-[#a855f7] font-semibold">{rankTitle}</span>
                    <span>· {userPoints.toLocaleString('en-US')} PTS</span>
                    <span>· {safeCheckIn.streak}d Streak</span>
                    {user.bonusCredited && (
                      <span className="text-[var(--gold)]">· +€{config.welcomeBonusAmount} Bonus Active</span>
                    )}
                  </div>

                  {/* Withdrawal Eligibility Meter */}
                  <div className="max-w-[540px] pt-2 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-mono-num">
                      <span className={isWithdrawEligible ? 'text-[var(--accent-green)] font-semibold' : 'text-[var(--muted)]'}>
                        {isWithdrawEligible
                          ? fr
                            ? 'Retraits débloqués & Gagnants 2× actifs'
                            : 'Withdrawal Eligible · 2× Earnings Unlocked'
                          : fr
                            ? `Objectif Retrait (€${minWithdrawalEur.toLocaleString('en-US')}) · ${withdrawPct}%`
                            : `Withdrawal Goal (€${minWithdrawalEur.toLocaleString('en-US')}) · ${withdrawPct}%`}
                      </span>
                      <span className="text-[var(--gold)]">
                        {isWithdrawEligible
                          ? `${withdrawals.filter((w) => w.status === 'pending').length} ${fr ? 'en attente' : 'pending'}`
                          : fr
                            ? `Reste €${withdrawRemainingEur.toLocaleString('en-US')}`
                            : `€${withdrawRemainingEur.toLocaleString('en-US')} left`}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--bg-alt)] border border-[var(--line)] overflow-hidden">
                      <div
                        className="h-full transition-all duration-300"
                        style={{
                          width: `${withdrawPct}%`,
                          background: isWithdrawEligible
                            ? 'linear-gradient(90deg, #2ed47a, #ffd86b)'
                            : 'linear-gradient(90deg, #c9a87c, #2ed47a)',
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* Primary Actions Column on Balance Card */}
                <div className="flex flex-col sm:flex-row lg:flex-col gap-2.5 shrink-0 lg:min-w-[220px]">
                  <button
                    type="button"
                    onClick={handleOpenWithdrawFlow}
                    className={`px-5 py-3 rounded-xl font-semibold text-xs border cursor-pointer inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap ${
                      isWithdrawEligible
                        ? 'bg-[var(--accent-green)] border-[var(--accent-green)] text-[#0a0a0c] hover:opacity-95 shadow-[0_10px_28px_rgba(46,212,122,0.28)]'
                        : 'bg-[var(--gold)]/15 border-[var(--gold)]/55 text-[var(--gold)] hover:bg-[var(--gold)]/25'
                    }`}
                  >
                    <ArrowDownLeft className="w-4 h-4" />
                    <span>
                      {isWithdrawEligible
                        ? fr ? 'Retirer mes fonds' : 'Withdraw Funds'
                        : fr ? 'Retirer (€10k requis)' : 'Withdraw'}
                    </span>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={onOpenBookingModal}
                      className="px-3.5 py-2.5 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer hover:opacity-90 whitespace-nowrap"
                    >
                      + {fr ? 'Réserver' : 'Book Show'}
                    </button>
                    <button
                      type="button"
                      onClick={onOpenVolunteerPage}
                      className="px-3.5 py-2.5 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] text-[var(--text)] hover:border-[var(--accent-green)] text-xs font-medium cursor-pointer whitespace-nowrap"
                    >
                      {fr ? 'Bénévolat' : 'Volunteer'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Ineligible Withdrawal Guidance Callout */}
              {ineligibleBanner && !isWithdrawEligible && (
                <div className="relative z-10 mt-5 rounded-2xl p-4 bg-[var(--gold)]/12 border border-[var(--gold)]/55 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs text-[var(--text)] leading-relaxed">
                    <Lock className="w-4 h-4 text-[var(--gold)] shrink-0 mt-0.5" />
                    <span>{ineligibleBanner}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setView('games')}
                      className="px-3 py-1.5 rounded-lg bg-[var(--gold)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer whitespace-nowrap"
                    >
                      {fr ? 'Jouer aux Jeux' : 'Play Stage Games'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIneligibleBanner('')}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--line)] bg-transparent text-[var(--muted)] text-xs cursor-pointer"
                    >
                      ×
                    </button>
                  </div>
                </div>
              )}
            </motion.section>
          </div>
        )}

        {/* Overview & Stage Games Shared Clicker Hero Widget */}
        {(view === 'overview' || view === 'games') && (
          <div className="px-4 sm:px-9 pt-6">
            <div
              className={`relative rounded-3xl p-6 sm:p-8 border bg-[var(--bg-card)] shadow-[0_18px_50px_rgba(46,212,122,0.1)] overflow-hidden transition-shadow ${
                surgeActive || cadenceMult >= 3
                  ? 'fever-aura-card border-[var(--gold)]/70'
                  : 'border-[var(--accent-green)]/50'
              }`}
            >
              <div className="flex flex-col lg:flex-row justify-between items-center gap-7">
                <div className="flex-1 text-center lg:text-left">
                  <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2.5 text-xs font-mono-num mb-2">
                    <span className="text-[var(--accent-green)] font-semibold">
                      {formatMoney(clicker.earnedToday, currency, false)} /{' '}
                      {formatMoney(dailyMax, currency, false)}
                    </span>
                    <span className="text-[var(--muted)]">·</span>
                    <span className="text-[var(--gold)] font-bold">
                      {cadenceMult}× {surgeActive ? `(+BOOST ${surgeSecLeft}s)` : 'MULTIPLIER'}
                    </span>
                    {streakPtsBoost > 1 && (
                      <>
                        <span className="text-[var(--muted)]">·</span>
                        <span className="text-[#ffd86b] font-semibold">
                          {streakPtsBoost}× STREAK PTS
                        </span>
                      </>
                    )}
                    <span className="text-[var(--muted)]">·</span>
                    <span className="text-[#a855f7] font-semibold">{userPoints} PTS</span>
                  </div>

                  <h2 className="text-2xl sm:text-3xl font-serif-display font-normal text-[var(--text)] mb-2">
                    {ui.dailyBonusTitle}
                  </h2>
                  <p className="text-[var(--muted)] text-sm mb-4 max-w-[500px]">
                    {ui.dailyBonusDesc}
                  </p>

                  {/* Daily 2,000€ Progress Bar with Milestone Pips */}
                  <div className="relative w-full max-w-[440px] mx-auto lg:mx-0 mb-3">
                    <div className="h-3 rounded-full bg-[var(--bg-alt)] border border-[var(--line)] overflow-hidden">
                      <div
                        className="h-full transition-all duration-150"
                        style={{
                          width: `${progressPct}%`,
                          background: surgeActive
                            ? 'linear-gradient(90deg, #ff2e63, #ffd86b, #2ed47a)'
                            : 'linear-gradient(90deg, #2ed47a, #c9a87c)',
                        }}
                      />
                    </div>

                    <div className="flex justify-between text-[10px] font-mono-num text-[var(--muted)] mt-1.5">
                      {DAILY_MILESTONES.map((m) => {
                        const reached = clicker.unlockedMilestones.includes(m.threshold);
                        return (
                          <span
                            key={m.threshold}
                            className={reached ? 'text-[var(--accent-green)] font-bold' : ''}
                          >
                            {reached ? '★' : ''}
                            {m.threshold}€
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div
                    className={`text-xs font-semibold tabular-nums ${
                      isLockedOut ? 'text-[var(--warning)]' : 'text-[var(--accent-green)]'
                    }`}
                  >
                    {isLockedOut
                      ? countdownText || (fr ? 'Plafond atteint (2 000€)' : 'Daily 2,000€ limit reached')
                      : `${clicker.clicks} ${fr ? 'frappes' : 'taps'} · ${
                          cadenceCallout ||
                          (fr
                            ? `Reste ${formatMoney(remainingToday, currency, false)} disponible`
                            : `${formatMoney(remainingToday, currency, false)} remaining today`)
                        }`}
                  </div>
                </div>

                {/* 3D Interactive Guitar Stage Button + Multi-Colorful Pop Particle Layer */}
                <div
                  className="relative w-52 h-44 flex items-center justify-center shrink-0"
                  style={{ perspective: 900 }}
                >
                  {/* Expanding Shockwave Ripple */}
                  {shockwaveKey > 0 && !prefersReduced && (
                    <div
                      key={`rip-${shockwaveKey}`}
                      aria-hidden="true"
                      className="tap-splash-ripple pointer-events-none absolute left-1/2 top-1/2 w-[112px] h-[112px] rounded-full border-2 border-[#FFD86B]"
                    />
                  )}

                  {/* Colorful Splash Bubbles */}
                  {!prefersReduced &&
                    bubbles.map((b) => (
                      <span
                        key={b.id}
                        aria-hidden="true"
                        className="tap-bubble-pop pointer-events-none absolute left-1/2 top-1/2 rounded-full"
                        style={
                          {
                            width: `${b.size}px`,
                            height: `${b.size}px`,
                            background: b.color,
                            boxShadow: `0 0 12px ${b.color}`,
                            '--bx': `${b.dx}px`,
                            '--by': `${b.dy}px`,
                          } as React.CSSProperties
                        }
                      />
                    ))}

                  {/* Staggered Multi-Color Pop Sprites */}
                  {pops.map((p) => (
                    <span
                      key={p.id}
                      style={{
                        left: `${p.xPct}%`,
                        top: `${16 + p.yOffset}px`,
                        color: p.color,
                        transform: `translateX(-50%) scale(${p.scale}) rotate(${p.rotate}deg)`,
                      }}
                      className="tap-float-pop pointer-events-none absolute font-mono-num font-extrabold text-sm sm:text-base whitespace-nowrap z-20 drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]"
                    >
                      {p.label}
                    </span>
                  ))}

                  <div className="relative flex items-center justify-center">
                    {/* Radial SVG Cap Meter around the Guitar Medallion */}
                    <svg
                      width="156"
                      height="156"
                      viewBox="0 0 156 156"
                      aria-hidden="true"
                      className="pointer-events-none absolute -rotate-90"
                    >
                      <circle
                        cx="78"
                        cy="78"
                        r="72"
                        fill="none"
                        stroke="var(--line)"
                        strokeWidth="4"
                      />
                      <circle
                        cx="78"
                        cy="78"
                        r="72"
                        fill="none"
                        stroke={surgeActive ? '#FFD86B' : '#2ed47a'}
                        strokeWidth="5"
                        strokeLinecap="round"
                        strokeDasharray={2 * Math.PI * 72}
                        strokeDashoffset={2 * Math.PI * 72 * (1 - progressPct / 100)}
                        className="transition-all duration-300"
                      />
                    </svg>

                    <motion.button
                      type="button"
                      disabled={isLockedOut}
                      onClick={handleStageTap}
                      aria-label={fr ? 'Frapper le rappel scénique' : 'Tap stage guitar'}
                      whileHover={prefersReduced ? undefined : { scale: 1.06, rotateX: 8 }}
                      whileTap={prefersReduced ? undefined : { scale: 0.9, rotateY: -6 }}
                      className="relative z-10 w-[130px] h-[130px] rounded-full bg-[var(--bg-alt)] border-[3px] text-[var(--text)] flex flex-col justify-center items-center cursor-pointer disabled:border-[var(--line)] disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_0_36px_rgba(46,212,122,0.28)]"
                      style={{
                        borderColor: surgeActive ? '#FFD86B' : 'var(--accent-green)',
                      }}
                    >
                      <span className="text-4xl leading-none">🎸</span>
                      <span className="block font-bold mt-1.5 text-sm font-mono-num text-[var(--accent-green)]">
                        +{formatMoney((config.baseTapAmount || 25) * cadenceMult * eliteMultiplier, currency, false)}
                      </span>
                    </motion.button>
                  </div>
                </div>

                {/* Boosters Quick Column */}
                <div className="flex flex-col gap-2.5 w-full lg:w-[225px] shrink-0">
                  <button
                    type="button"
                    disabled={userPoints < 40 || surgeActive || isLockedOut}
                    onClick={handleTriggerSurge}
                    className="w-full px-4 py-2.5 rounded-2xl bg-[#ff2e63]/15 border border-[#ff2e63]/45 text-[var(--text)] hover:bg-[#ff2e63]/25 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 text-[#ff2e63]" />
                      {surgeActive ? `Surge ${surgeSecLeft}s` : '2x Tempo (12s)'}
                    </span>
                    <span className="font-mono-num text-[#FFD86B]">40 PTS</span>
                  </button>

                  <button
                    type="button"
                    disabled={userPoints < 90 || isLockedOut}
                    onClick={handleTriggerCrate}
                    className="w-full px-4 py-2.5 rounded-2xl bg-[#c9a87c]/15 border border-[#c9a87c]/45 text-[var(--text)] hover:bg-[#c9a87c]/25 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-[#c9a87c]" />
                      +100€ Crate
                    </span>
                    <span className="font-mono-num text-[#2ed47a]">90 PTS</span>
                  </button>

                  {view === 'overview' && (
                    <button
                      type="button"
                      onClick={() => setView('games')}
                      className="w-full px-4 py-2 rounded-full bg-[var(--gold)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer hover:opacity-90"
                    >
                      {fr ? 'Ouvrir Jeux & Rythme →' : 'Open Stage Games →'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Stage Games & Milestones Tab */}
        {view === 'games' && (
          <div className="p-5 sm:p-9 space-y-6">
            {/* Interactive 7-Day Daily Check-In (€20/day + 7-day bonus & new membership badge) */}
            <DailyCheckInPanel
              lang={lang}
              currency={currency}
              muted={muted}
              checkIn={safeCheckIn}
              onClaim={async () => (onClaimDailyCheckIn ? onClaimDailyCheckIn() : null)}
            />

            {/* New 2D Animated Falling Vinyl Rhythm Game (keeps awarding points even post-cap!) */}
            <StageVinylArcade
              muted={muted}
              dailyCapReached={isLockedOut || remainingToday <= 0}
              checkInStreak={checkInStreak}
              userPoints={userPoints}
              pointsPerEuroRate={pointsRate}
              onEarnPoints={(pts) => {
                if (onEarnArcadePoints) {
                  onEarnArcadePoints(pts);
                } else {
                  onClickerTap(0, pts);
                }
              }}
              onQuickConvert={onConvertPoints}
              onNotify={onNotify}
            />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* 4-Pad Acoustic & Vinyl Rhythm Deck */}
              <div className="lg:col-span-7 bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl p-6 sm:p-7 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.12em] text-[var(--gold)] font-semibold flex items-center gap-1.5">
                      <Disc3 className="w-4 h-4" />
                      <span>{fr ? 'Platine Rythmique Scène' : 'Stage Vinyl Rhythm Deck'}</span>
                    </div>
                    <h3 className="font-serif-display text-2xl text-[var(--text)] mt-1">
                      {fr ? 'Tapez le pad lumineux ou D / F / J / K' : 'Hit the highlighted pad or keys D / F / J / K'}
                    </h3>
                  </div>

                  <div className="px-3.5 py-1.5 rounded-full bg-[var(--bg-alt)] border border-[var(--line)] font-mono-num text-xs text-[var(--accent-green)]">
                    Combo {padCombo}x
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                  {RHYTHM_PADS.map((pad, idx) => {
                    const isTarget = idx === targetPadIdx && !isLockedOut;
                    const isPressed = idx === activePadIdx;
                    return (
                      <motion.button
                        key={pad.keyLabel}
                        type="button"
                        disabled={isLockedOut}
                        onClick={() => handlePadHit(idx)}
                        whileTap={{ scale: 0.92 }}
                        className="relative rounded-2xl p-5 border-2 flex flex-col items-center justify-center gap-2 cursor-pointer transition-all disabled:opacity-45"
                        style={{
                          background: isPressed
                            ? `${pad.color}30`
                            : isTarget
                              ? `${pad.color}18`
                              : 'var(--bg-alt)',
                          borderColor: isTarget ? pad.color : 'var(--line)',
                          boxShadow: isTarget ? `0 0 24px ${pad.color}44` : 'none',
                        }}
                      >
                        <span
                          className="font-mono-num text-2xl font-bold"
                          style={{ color: pad.color }}
                        >
                          {pad.keyLabel}
                        </span>
                        <span className="text-[11px] text-[var(--muted)]">{pad.note}</span>
                        <span className="font-mono-num text-xs font-semibold text-[var(--accent-green)]">
                          +{formatMoney(pad.earn, currency, false)}
                          {isTarget ? ' · HIT' : ''}
                        </span>
                      </motion.button>
                    );
                  })}
                </div>
              </div>

              {/* Daily Milestones Ladder */}
              <div className="lg:col-span-5 bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl p-6 sm:p-7 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="font-serif-display text-xl text-[var(--text)] flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[var(--gold)]" />
                    <span>{fr ? 'Paliers du Jour' : 'Daily Stage Milestones'}</span>
                  </div>
                  <span className="text-xs font-mono-num text-[var(--gold)]">
                    {clicker.unlockedMilestones.length}/{DAILY_MILESTONES.length}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {DAILY_MILESTONES.map((m) => {
                    const done = clicker.unlockedMilestones.includes(m.threshold);
                    return (
                      <div
                        key={m.threshold}
                        className={`flex items-center justify-between px-4 py-3 rounded-2xl border text-xs ${
                          done
                            ? 'bg-[var(--accent-green)]/12 border-[var(--accent-green)]/45 text-[var(--text)]'
                            : 'bg-[var(--bg-alt)] border-[var(--line)] text-[var(--muted)]'
                        }`}
                      >
                        <div>
                          <div className="font-semibold text-[var(--text)]">
                            {fr ? m.labelFr : m.labelEn}
                          </div>
                          <div className="font-mono-num text-[11px]">
                            {fr ? 'Objectif' : 'Goal'}: {formatMoney(m.threshold, currency, false)}
                          </div>
                        </div>
                        <span
                          className={`font-mono-num font-bold ${
                            done ? 'text-[var(--accent-green)]' : 'text-[var(--gold)]'
                          }`}
                        >
                          {done ? '✓ ' : '+'}
                          {formatMoney(m.bonusEur, currency, false)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Digital Volunteer Access Card, Badges & Rewards Vault Tab */}
        {view === 'rewards' && (
          <div className="p-5 sm:p-9 space-y-6">
            <MemberAccessCard
              lang={lang}
              currency={currency}
              muted={muted}
              user={user}
              volunteerApplications={volunteerApplications}
              onOpenVolunteerPage={onOpenVolunteerPage}
            />
            <DailyCheckInPanel
              lang={lang}
              currency={currency}
              muted={muted}
              checkIn={safeCheckIn}
              onClaim={async () => (onClaimDailyCheckIn ? onClaimDailyCheckIn() : null)}
            />
          </div>
        )}

        {/* Overview Cards Grid (Account Balance already anchored at VERY TOP above Stage Clicker!) */}
        {view === 'overview' && (
          <div className="px-4 sm:px-9 pb-8 pt-6 space-y-6">
            {/* Prominent Daily Check-In (€20/day + 7-day Streak Badge) */}
            <DailyCheckInPanel
              lang={lang}
              currency={currency}
              muted={muted}
              checkIn={safeCheckIn}
              onClaim={async () => (onClaimDailyCheckIn ? onClaimDailyCheckIn() : null)}
            />

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Digital Volunteer Access Card + Tabbed Rewards & Badges Vault */}
              <div className="lg:col-span-3">
                <MemberAccessCard
                  lang={lang}
                  currency={currency}
                  muted={muted}
                  user={user}
                  volunteerApplications={volunteerApplications}
                  onOpenVolunteerPage={onOpenVolunteerPage}
                />
              </div>

              {/* Recent Ledger Activity */}
              <div className="lg:col-span-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-7 space-y-4">
                <div className="flex justify-between items-center text-sm">
                  <span className="font-semibold text-[var(--text)]">
                    {fr ? 'Mouvements récents' : 'Recent Earnings & Ledger'}
                  </span>
                  <span className="font-mono-num text-xs text-[var(--accent-green)]">
                    {safeCheckIn.streak}d check-in streak · Lv.{userLevel}
                  </span>
                </div>

                {myLedger.length > 0 && (
                  <div className="pt-4 border-t border-[var(--line)] space-y-2">
                    <div className="text-xs uppercase tracking-[0.08em] text-[var(--muted)]">
                      {fr ? 'Mouvements récents' : 'Recent Activity'}
                    </div>
                    {myLedger.map((entry) => {
                      const isNeg = entry.amount < 0;
                      return (
                        <div key={entry.id} className="flex justify-between text-xs py-1 gap-3">
                          <span className="text-[var(--text)] truncate">{entry.label}</span>
                          <span
                            className={`font-mono-num shrink-0 ${
                              isNeg ? 'text-[var(--warning)]' : 'text-[var(--accent-green)]'
                            }`}
                          >
                            {isNeg ? '-' : '+'}
                            {formatMoney(Math.abs(entry.amount), currency, false)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Recent Bookings */}
              <div className="lg:col-span-1 bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-7">
                <div className="flex justify-between items-center mb-4 text-sm text-[var(--muted)]">
                  <span>{fr ? 'Réservations récentes' : 'Recent Bookings'}</span>
                  <span className="font-mono-num text-xs">{myBookings.length}</span>
                </div>

                {myBookings.length === 0 ? (
                  <div className="text-sm text-[var(--muted)] py-4">
                    {fr ? 'Aucune réservation pour le moment.' : 'No reservations yet.'}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--line)]">
                    {myBookings.map((b) => (
                      <div key={b.id} className="py-3 first:pt-1 last:pb-1 space-y-1">
                        <div className="flex justify-between items-start gap-2">
                          <strong className="text-sm text-[var(--text)]">{b.venue}</strong>
                          {(b.priceEur || 0) > 0 && (
                            <span className="font-mono-num text-xs font-semibold text-[var(--gold)] shrink-0">
                              €{(b.priceEur || 0).toLocaleString('en-US')}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[var(--muted)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{b.date}</span>
                          <span>· {b.quantity || 1} tkt</span>
                          <span
                            className={
                              b.status === 'confirmed'
                                ? 'text-[var(--accent-green)] font-medium'
                                : b.status === 'cancelled'
                                  ? 'text-red-400 font-medium'
                                  : 'text-[var(--warning)] font-medium'
                            }
                          >
                            · {b.status.toUpperCase()}
                          </span>
                          {b.paymentStatus && (
                            <span className="text-[11px] font-mono-num text-[var(--muted)]">
                              · Pay: {b.paymentStatus}
                            </span>
                          )}
                        </div>
                        {b.adminNote && (
                          <div className="text-[11px] text-[var(--accent-green)]/90 italic">
                            Note: {b.adminNote}
                          </div>
                        )}
                        {(b.status === 'confirmed' || b.paymentStatus === 'confirmed') && (
                          <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono-num text-[10px] text-[var(--gold)]">
                              {b.ticketCode || `SE-TKT-${String(b.id).padStart(4, '0')}`}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSelectedPassBooking(b)}
                                className="px-2.5 py-1 rounded-lg bg-[var(--gold)] text-[#0a0a0c] font-semibold text-[11px] border-0 cursor-pointer hover:opacity-90"
                              >
                                {fr ? 'Billet & Reçu' : 'Ticket & Receipt'}
                              </button>
                              <button
                                type="button"
                                aria-label="Download ticket PNG"
                                onClick={() => downloadTicketPng(b)}
                                className="p-1 rounded-lg border border-[var(--gold)]/45 bg-transparent text-[var(--gold)] cursor-pointer hover:bg-[var(--gold)]/10"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* UNIFIED MEMBER WALLET: UNIFIED BALANCE -> PERKS SUMMARY -> SAVED CARDS & WITHDRAWALS */}
        {view === 'wallet' && (
          <div className="p-4 sm:p-9 space-y-6">
            {/* 1. Unified Balance Card + App & Push Controls */}
            <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl p-6 sm:p-8 space-y-6 shadow-[0_18px_48px_rgba(0,0,0,0.18)]">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                <div className="space-y-2">
                  <div className="text-[11px] font-mono-num uppercase tracking-[0.14em] text-[var(--accent-green)] font-semibold flex items-center gap-2">
                    <Wallet className="w-4 h-4" />
                    <span>{fr ? 'Portefeuille Unifié du Cercle' : 'Circle Unified Wallet'}</span>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-4">
                    <div className="text-4xl sm:text-5xl font-light text-[var(--accent-green)] font-mono-num tabular-nums tracking-tight">
                      <AnimatedNumber value={user.balance} formatter={(v) => formatMoney(v, currency)} />
                    </div>
                    <div className="text-sm font-mono-num text-[var(--gold)] font-semibold">
                      <AnimatedNumber value={userPoints} /> PTS
                    </div>
                  </div>
                  <div className="text-xs text-[var(--muted)] flex flex-wrap items-center gap-2">
                    <span>{rankTitle}</span>
                    <span aria-hidden="true">·</span>
                    <span>Lv.{userLevel}</span>
                    <span aria-hidden="true">·</span>
                    <span>{safeCheckIn.streak}d streak</span>
                    <span aria-hidden="true">·</span>
                    <span>{payoutMethods.length} {fr ? 'cartes/comptes' : 'saved payout methods'}</span>
                  </div>
                </div>

                {/* App Install + Push Notification Quick Controls in Wallet */}
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <select
                    aria-label="Wallet display currency"
                    value={currency}
                    onChange={(e) => onChangeCurrency(e.target.value as DisplayCurrency)}
                    className="bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl px-3 py-2 text-xs font-semibold text-[var(--text)] cursor-pointer focus:outline-none focus:border-[var(--gold)]"
                  >
                    <option value="EUR">EUR (€)</option>
                    <option value="CHF">CHF</option>
                    <option value="USD">USD ($)</option>
                    <option value="GBP">GBP (£)</option>
                  </select>

                  <PWAInstallButton lang={lang} variant="wallet" />

                  {onTogglePush && (
                    <PushAlertToggle
                      lang={lang}
                      isSubscribed={pushSubscribed}
                      busy={pushBusy}
                      onToggle={onTogglePush}
                    />
                  )}

                  {pushSubscribed && onSendTestPush && (
                    <button
                      type="button"
                      onClick={onSendTestPush}
                      className="px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg-alt)] text-xs font-medium text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                    >
                      {fr ? 'Tester Alerte' : 'Test Alert'}
                    </button>
                  )}
                </div>
              </div>

              {/* Withdrawal Goal Progress + Quick Points-to-Cash */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-4 border-t border-[var(--line)] items-center">
                <div className="lg:col-span-7 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--muted)] font-medium">
                      {fr
                        ? `Progression retrait (€${minWithdrawalEur.toLocaleString('en-US')}) · ${withdrawPct}%`
                        : `Payout Eligibility (€${minWithdrawalEur.toLocaleString('en-US')}) · ${withdrawPct}%`}
                    </span>
                    <span className="font-mono-num text-[var(--gold)] font-semibold">
                      {isWithdrawEligible
                        ? fr ? 'Éligible ✓' : 'Unlocked ✓'
                        : fr ? `Encore €${withdrawRemainingEur.toLocaleString('en-US')}` : `€${withdrawRemainingEur.toLocaleString('en-US')} remaining`}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--bg-alt)] overflow-hidden">
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${withdrawPct}%`,
                        background: isWithdrawEligible
                          ? 'var(--accent-green)'
                          : 'linear-gradient(90deg, var(--gold), var(--accent-green))',
                      }}
                    />
                  </div>
                </div>

                {onConvertPoints && (
                  <form onSubmit={handleConvertSubmit} className="lg:col-span-5 flex items-center gap-2">
                    <input
                      type="number"
                      min={pointsRate}
                      max={Math.max(pointsRate, userPoints)}
                      step={pointsRate}
                      value={convertPtsInput}
                      onChange={(e) => setConvertPtsInput(e.target.value)}
                      aria-label="Points to convert"
                      className="w-24 px-3 py-2 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] text-xs font-mono-num text-[var(--text)] outline-none focus:border-[var(--gold)]"
                    />
                    <button
                      type="submit"
                      disabled={convertingPts || userPoints < pointsRate}
                      className="flex-1 px-3 py-2 rounded-xl bg-[var(--gold)] text-[#0a0a0c] text-xs font-semibold border-0 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      {fr ? 'Convertir PTS → €' : `Convert (${pointsRate} PTS = €1)`}
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* 2. Perks, Rewards & Event Passes Summary */}
            <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-serif-display text-xl text-[var(--text)]">
                    {fr ? 'Avantages, Récompenses & Pass' : 'Perks, Rewards & Passes Summary'}
                  </h3>
                  <p className="text-xs text-[var(--muted)]">
                    {fr
                      ? 'Vos éditions vinyles, accès privés et billets disponibles sur votre compte.'
                      : 'Active merchandise, exclusive access privileges, and event passes linked to your Wallet.'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setView('rewards')}
                    className="px-3.5 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg-alt)] text-xs font-semibold text-[var(--text)] hover:border-[var(--gold)] cursor-pointer whitespace-nowrap"
                  >
                    {fr ? 'Voir Tous les Avantages →' : 'View Perks & Badges →'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setView('portfolio')}
                    className="px-3.5 py-2 rounded-xl border border-[var(--gold)]/45 bg-[var(--gold)]/10 text-xs font-semibold text-[var(--gold)] hover:bg-[var(--gold)] hover:text-[#0a0a0c] transition cursor-pointer whitespace-nowrap"
                  >
                    {fr ? 'Mes Billets & Pass →' : 'Open Passes →'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="rounded-2xl bg-[var(--bg-alt)]/75 border border-[var(--line)] p-4 space-y-2">
                  <div className="text-[11px] font-mono-num uppercase tracking-[0.12em] text-[var(--gold)] font-semibold">
                    {fr ? 'Merchandise & Éditions' : 'Merchandise & Editions'} ({user.merchandise.length})
                  </div>
                  {user.merchandise.length === 0 ? (
                    <div className="text-xs text-[var(--muted)]">
                      {fr ? 'Aucun objet débloqué pour l’instant.' : 'No items unlocked yet.'}
                    </div>
                  ) : (
                    <ul className="space-y-1 text-xs text-[var(--text)]">
                      {user.merchandise.slice(0, 3).map((item) => (
                        <li key={item} className="truncate">· {item}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-2xl bg-[var(--bg-alt)]/75 border border-[var(--line)] p-4 space-y-2">
                  <div className="text-[11px] font-mono-num uppercase tracking-[0.12em] text-[var(--accent-green)] font-semibold">
                    {fr ? 'Accès Privilèges' : 'Exclusive Access'} ({user.exclusiveAccess.length})
                  </div>
                  {user.exclusiveAccess.length === 0 ? (
                    <div className="text-xs text-[var(--muted)]">
                      {fr ? 'Activez des accès via Check-In ou Bénévolat.' : 'Unlock access via Check-In or Volunteering.'}
                    </div>
                  ) : (
                    <ul className="space-y-1 text-xs text-[var(--text)]">
                      {user.exclusiveAccess.slice(0, 3).map((item) => (
                        <li key={item} className="truncate">· {item}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-2xl bg-[var(--bg-alt)]/75 border border-[var(--line)] p-4 space-y-2">
                  <div className="text-[11px] font-mono-num uppercase tracking-[0.12em] text-[#06B6D4] font-semibold">
                    {fr ? 'Pass & Billets Actifs' : 'Event & Volunteer Passes'} ({user.eventPasses.length + myBookings.length})
                  </div>
                  {user.eventPasses.length === 0 && myBookings.length === 0 ? (
                    <div className="text-xs text-[var(--muted)]">
                      {fr ? 'Réservez une date ou devenez bénévole.' : 'Reserve a concert or join a volunteer shift.'}
                    </div>
                  ) : (
                    <ul className="space-y-1 text-xs text-[var(--text)]">
                      {user.eventPasses.slice(0, 2).map((pass) => (
                        <li key={pass} className="truncate">· {pass}</li>
                      ))}
                      {myBookings.slice(0, 2).map((b) => (
                        <li key={b.id} className="truncate text-[var(--accent-green)]">
                          · {b.venue} ({b.ticketCode || b.status})
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>

            {!isWithdrawEligible && (
              <div className="rounded-2xl p-5 bg-[var(--gold)]/12 border border-[var(--gold)]/55 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3 text-xs sm:text-sm text-[var(--text)] leading-relaxed">
                  <Lock className="w-5 h-5 text-[var(--gold)] shrink-0 mt-0.5" />
                  <div>
                    <strong className="block text-[var(--gold)]">
                      {fr
                        ? `Solde actuel à ${withdrawPct}% de l'objectif retrait`
                        : `You're ${withdrawPct}% toward withdrawal eligibility!`}
                    </strong>
                    <span>
                      {fr
                        ? `Continuez à taper sur le Stage Clicker ou à jouer aux Jeux Scéniques pour gagner encore €${withdrawRemainingEur.toLocaleString('en-US')} et activer le bouton « Procéder au retrait ».`
                        : `Keep tapping and playing Stage Games to earn €${withdrawRemainingEur.toLocaleString('en-US')} more and unlock withdrawals. You can already pre-save your payout accounts and cards below.`}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setView('games')}
                  className="px-4 py-2.5 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer shrink-0 whitespace-nowrap"
                >
                  {fr ? 'Gagner sur Stage Games →' : 'Earn in Stage Games →'}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              {/* Saved Payout Accounts & Cards Manager */}
              <div className="xl:col-span-6 bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-serif-display text-xl text-[var(--text)]">
                      {fr ? 'Comptes & Cartes Enregistrés' : 'Saved Payout Accounts & Cards'}
                    </h3>
                    <p className="text-xs text-[var(--muted)] mt-0.5">
                      {fr
                        ? 'Sauvegardés de façon permanente sur votre profil membre.'
                        : 'Saved to your profile for instant selection.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setMethodFormError('');
                      setShowAddMethod((s) => !s);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[var(--accent-green)]/15 border border-[var(--accent-green)]/50 text-[var(--accent-green)] hover:bg-[var(--accent-green)]/25 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{showAddMethod ? (fr ? 'Fermer' : 'Close') : (fr ? 'Ajouter Compte / Carte' : 'Add Account / Card')}</span>
                  </button>
                </div>

                {/* Add Saved Account or Card Form */}
                {showAddMethod && (
                  <form
                    onSubmit={handleAddPayoutMethodSubmit}
                    className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--gold)]/45 p-4 space-y-3.5"
                  >
                    <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--bg)] border border-[var(--line)]">
                      {(
                        [
                          { id: 'bank', label: fr ? 'Compte Direct' : 'Direct Account', icon: ArrowUpRight },
                          { id: 'card', label: fr ? 'Carte' : 'Debit/Credit Card', icon: CreditCard },
                          { id: 'wallet', label: 'Wallet', icon: Wallet },
                        ] as const
                      ).map((tab) => {
                        const Icon = tab.icon;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setNewMethodKind(tab.id)}
                            className={`px-2 py-2 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer border-0 transition-colors ${
                              newMethodKind === tab.id
                                ? 'bg-[var(--gold)] text-[#0a0a0c] font-semibold'
                                : 'bg-transparent text-[var(--muted)] hover:text-[var(--text)]'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                            <span>{tab.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {methodFormError && (
                      <div className="px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-400">
                        {methodFormError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-[var(--muted)] mb-1">
                          {fr ? 'Titulaire du compte / carte' : 'Account / Card Holder'}
                        </label>
                        <input
                          type="text"
                          required
                          value={newMethodHolder}
                          onChange={(e) => setNewMethodHolder(e.target.value)}
                          placeholder={user.name}
                          className="w-full px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--line)] text-xs text-[var(--text)] outline-none focus:border-[var(--gold)]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[var(--muted)] mb-1">
                          {newMethodKind === 'card'
                            ? fr ? 'Émetteur / Libellé' : 'Issuer / Card Nickname'
                            : newMethodKind === 'bank'
                              ? fr ? 'Établissement / Réseau' : 'Provider / Institution Name'
                              : fr ? 'Fournisseur Wallet' : 'Wallet Provider'}
                        </label>
                        <input
                          type="text"
                          value={newMethodInstitution}
                          onChange={(e) => setNewMethodInstitution(e.target.value)}
                          placeholder={
                            newMethodKind === 'card'
                              ? 'Visa Platinum'
                              : newMethodKind === 'bank'
                                ? 'Wise / Revolut Direct'
                                : 'PayPal / Wise'
                          }
                          className="w-full px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--line)] text-xs text-[var(--text)] outline-none focus:border-[var(--gold)]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className={newMethodKind === 'card' ? 'sm:col-span-2' : 'sm:col-span-3'}>
                        <label className="block text-[11px] text-[var(--muted)] mb-1">
                          {newMethodKind === 'card'
                            ? fr ? 'Numéro de carte' : 'Card Number (masked safely)'
                            : newMethodKind === 'bank'
                              ? fr ? 'Identifiant / Numéro de compte' : 'Account Reference / ID'
                              : fr ? 'Email ou identifiant Wallet' : 'Wallet Email or Account ID'}
                        </label>
                        <input
                          type="text"
                          required
                          value={newMethodRef}
                          onChange={(e) => setNewMethodRef(e.target.value)}
                          placeholder={
                            newMethodKind === 'card'
                              ? '4532 •••• •••• 8891'
                              : newMethodKind === 'bank'
                                ? 'ACCT-EU-4829-9104'
                                : 'payout@domain.com'
                          }
                          className="w-full px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--line)] text-xs font-mono-num text-[var(--text)] outline-none focus:border-[var(--gold)]"
                        />
                      </div>

                      {newMethodKind === 'card' && (
                        <div>
                          <label className="block text-[11px] text-[var(--muted)] mb-1">
                            {fr ? 'Expiration (MM/AA)' : 'Expiry (MM/YY)'}
                          </label>
                          <input
                            type="text"
                            required
                            value={newMethodExpiry}
                            onChange={(e) => setNewMethodExpiry(e.target.value)}
                            placeholder="08/29"
                            maxLength={5}
                            className="w-full px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--line)] text-xs font-mono-num text-[var(--text)] outline-none focus:border-[var(--gold)]"
                          />
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                      <input
                        type="text"
                        value={newMethodLabel}
                        onChange={(e) => setNewMethodLabel(e.target.value)}
                        placeholder={fr ? 'Libellé court (optionnel)' : 'Short label (optional)'}
                        className="w-full px-3 py-2 rounded-xl bg-[var(--bg)] border border-[var(--line)] text-xs text-[var(--text)] outline-none focus:border-[var(--gold)]"
                      />
                      <label className="flex items-center gap-2 text-xs text-[var(--muted)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newMethodDefault}
                          onChange={(e) => setNewMethodDefault(e.target.checked)}
                        />
                        <span>{fr ? 'Définir par défaut' : 'Set as default destination'}</span>
                      </label>
                    </div>

                    <button
                      type="submit"
                      disabled={savingMethod}
                      className="w-full py-2.5 rounded-xl bg-[var(--accent-green)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer hover:opacity-95 disabled:opacity-50"
                    >
                      {savingMethod
                        ? fr ? 'Enregistrement…' : 'Saving…'
                        : fr ? 'Enregistrer sur mon profil' : 'Save to Profile'}
                    </button>
                  </form>
                )}

                {/* Saved Methods Cards List */}
                {payoutMethods.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[var(--line)] p-6 text-center space-y-2">
                    <CreditCard className="w-6 h-6 text-[var(--gold)] mx-auto" />
                    <div className="text-sm font-medium text-[var(--text)]">
                      {fr ? 'Aucun compte ou carte enregistré' : 'No saved accounts or cards yet'}
                    </div>
                    <p className="text-xs text-[var(--muted)]">
                      {fr
                        ? 'Ajoutez un compte de versement, une carte ou un wallet pour retirer en un clic.'
                        : 'Add a direct payout account, card, or digital wallet to save it permanently to your profile.'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {payoutMethods.map((m) => {
                      const active = selectedMethodId === m.id;
                      const Icon =
                        m.kind === 'card' ? CreditCard : m.kind === 'bank' ? ArrowUpRight : Wallet;
                      return (
                        <div
                          key={m.id}
                          onClick={() => setSelectedMethodId(m.id)}
                          className={`rounded-2xl p-4 border cursor-pointer transition-all flex items-start justify-between gap-3 ${
                            active
                              ? 'bg-[var(--accent-green)]/10 border-[var(--accent-green)]'
                              : 'bg-[var(--bg-alt)] border-[var(--line)] hover:border-[var(--gold)]/60'
                          }`}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <div className="w-10 h-10 rounded-xl bg-[var(--bg-card)] border border-[var(--line)] flex items-center justify-center text-[var(--gold)] shrink-0">
                              <Icon className="w-4 h-4" />
                            </div>
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <strong className="text-sm text-[var(--text)] truncate">{m.label}</strong>
                                {m.isDefault && (
                                  <span className="text-[10px] font-mono-num uppercase tracking-wider text-[var(--accent-green)] font-semibold">
                                    · Default
                                  </span>
                                )}
                              </div>
                              <div className="text-xs font-mono-num text-[var(--text)]/90">
                                {m.maskedRef}
                                {m.expiry && ` · Exp ${m.expiry}`}
                              </div>
                              <div className="text-[11px] text-[var(--muted)] truncate">
                                {m.accountHolder} · {m.institution}
                              </div>
                            </div>
                          </div>

                          <div
                            className="flex items-center gap-1.5 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {!m.isDefault && onSetDefaultPayoutMethod && (
                              <button
                                type="button"
                                title={fr ? 'Définir par défaut' : 'Set default'}
                                onClick={() => void onSetDefaultPayoutMethod(m.id)}
                                className="p-1.5 rounded-lg border border-[var(--line)] bg-transparent text-[var(--muted)] hover:text-[var(--gold)] hover:border-[var(--gold)] cursor-pointer"
                              >
                                <Star className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {onDeletePayoutMethod && (
                              <button
                                type="button"
                                title={fr ? 'Supprimer' : 'Delete'}
                                onClick={() => void onDeletePayoutMethod(m.id)}
                                className="p-1.5 rounded-lg border border-[var(--line)] bg-transparent text-[var(--muted)] hover:text-red-400 hover:border-red-400/50 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Submit Withdrawal Form ("Proceed to Withdraw") */}
              <form
                onSubmit={handleWithdrawSubmit}
                className="xl:col-span-6 bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl p-6 space-y-5"
              >
                <div>
                  <h3 className="font-serif-display text-xl text-[var(--text)]">
                    {fr ? 'Nouvelle Demande de Retrait' : 'Submit Withdrawal Request'}
                  </h3>
                  <p className="text-xs text-[var(--muted)] mt-0.5">
                    {fr
                      ? 'La transaction passe immédiatement en statut En Attente jusqu’à validation par l’équipe.'
                      : 'Submitting deducts your balance cleanly and creates a Pending payout transaction alerted immediately to Admin.'}
                  </p>
                </div>

                {withdrawSuccessMsg && (
                  <div className="rounded-2xl p-4 bg-[var(--accent-green)]/15 border border-[var(--accent-green)]/50 text-xs text-[var(--accent-green)] flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="font-medium leading-relaxed">{withdrawSuccessMsg}</span>
                  </div>
                )}

                {withdrawNotice && (
                  <div className="rounded-2xl p-4 bg-[var(--gold)]/12 border border-[var(--gold)]/55 text-xs text-[var(--text)] leading-relaxed">
                    {withdrawNotice}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <label className="text-[var(--muted)]">
                      {fr ? 'Montant à retirer (EUR)' : 'Withdrawal Amount (EUR)'}
                    </label>
                    <button
                      type="button"
                      onClick={() => setWithdrawAmount(String(Math.max(minWithdrawalEur, Math.floor(user.balance))))}
                      className="text-[11px] font-mono-num text-[var(--gold)] bg-transparent border-0 cursor-pointer hover:underline"
                    >
                      MAX: €{Math.floor(user.balance).toLocaleString('en-US')}
                    </button>
                  </div>
                  <input
                    type="number"
                    min={minWithdrawalEur}
                    max={Math.max(minWithdrawalEur, Math.floor(user.balance))}
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] text-base font-mono-num font-semibold text-[var(--text)] outline-none focus:border-[var(--gold)]"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-xs text-[var(--muted)]">
                    {fr ? 'Méthode de paiement' : 'Payout Method'}
                  </label>
                  <select
                    value={withdrawMethod}
                    onChange={(e) => setWithdrawMethod(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] text-sm text-[var(--text)] outline-none focus:border-[var(--gold)]"
                  >
                    <option value="Direct Account Payout">Direct Account Payout</option>
                    <option value="International Express Payout">International Express Payout</option>
                    <option value="Instant Card Payout">Debit / Credit Card Payout</option>
                    <option value="Digital Wallet">Digital Wallet</option>
                    {payoutMethods.map((m) => (
                      <option
                        key={m.id}
                        value={
                          m.kind === 'card'
                            ? `Card Payout (${m.brand || 'Card'})`
                            : m.kind === 'wallet'
                              ? `Digital Wallet (${m.institution})`
                              : `Direct Payout (${m.institution})`
                        }
                      >
                        {m.label} ({m.maskedRef})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs text-[var(--muted)]">
                    {fr ? 'Destination (compte/carte sélectionné ou référence)' : 'Destination (selected account/card or payout reference)'}
                  </label>
                  <input
                    type="text"
                    value={withdrawDest}
                    onChange={(e) => setWithdrawDest(e.target.value)}
                    placeholder="Account reference / Card reference / Wallet email"
                    className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] text-sm text-[var(--text)] outline-none focus:border-[var(--gold)]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submittingWithdraw || !onSubmitWithdrawal}
                  className={`w-full py-3.5 rounded-xl font-semibold text-sm border-0 cursor-pointer inline-flex items-center justify-center gap-2 transition-all ${
                    isWithdrawEligible
                      ? 'bg-[var(--accent-green)] text-[#0a0a0c] hover:opacity-95 shadow-[0_12px_32px_rgba(46,212,122,0.28)]'
                      : 'bg-[var(--gold)]/20 text-[var(--gold)] border border-[var(--gold)]/55'
                  }`}
                >
                  <ArrowDownLeft className="w-4 h-4" />
                  <span>
                    {submittingWithdraw
                      ? fr ? 'Envoi en cours…' : 'Submitting Request…'
                      : isWithdrawEligible
                        ? fr ? 'Procéder au retrait' : 'Proceed to Withdraw'
                        : fr ? 'Vérifier mon éligibilité (€10k requis)' : 'Check Eligibility (€10k Required)'}
                  </span>
                </button>
              </form>
            </div>

            {/* Live Withdrawal Transactions Status Table */}
            <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-serif-display text-xl text-[var(--text)]">
                    {fr ? 'Transactions & Statut des Retraits' : 'Withdrawal Transactions & Live Status'}
                  </h3>
                  <p className="text-xs text-[var(--muted)]">
                    {fr
                      ? 'Suivez l’avancement de chaque demande : En attente, Approuvé ou Refusé (avec remboursement automatique si refusé).'
                      : 'Track every submission live: Pending review, Approved, or Declined (auto-refunded with note).'}
                  </p>
                </div>
                <span className="font-mono-num text-xs text-[var(--gold)]">
                  {withdrawals.length} {fr ? 'demandes' : 'transactions'}
                </span>
              </div>

              {withdrawals.length === 0 ? (
                <div className="py-8 text-center text-sm text-[var(--muted)]">
                  {fr ? 'Aucune demande de retrait soumise pour le moment.' : 'No withdrawal transactions submitted yet.'}
                </div>
              ) : (
                <div className="divide-y divide-[var(--line)]">
                  {withdrawals.map((w) => (
                    <div key={w.id} className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-num font-bold text-sm text-[var(--text)]">
                            €{w.amountEur.toLocaleString('en-US')}
                          </span>
                          <span className="text-xs text-[var(--muted)]">· {w.method}</span>
                        </div>
                        <div className="text-xs text-[var(--muted)] truncate">{w.destination}</div>
                        {w.adminNote && (
                          <div className="text-xs text-[var(--gold)] pt-0.5">
                            Management: {w.adminNote}
                          </div>
                        )}
                      </div>

                      <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1 shrink-0">
                        <span
                          className={`text-xs font-mono-num font-bold uppercase tracking-wider ${
                            w.status === 'approved'
                              ? 'text-[var(--accent-green)]'
                              : w.status === 'rejected'
                                ? 'text-red-400'
                                : 'text-[var(--gold)]'
                          }`}
                        >
                          {w.status === 'approved'
                            ? fr ? 'APPROUVÉ' : 'APPROVED'
                            : w.status === 'rejected'
                              ? fr ? 'REFUSÉ' : 'DECLINED'
                              : fr ? 'EN ATTENTE' : 'PENDING'}
                        </span>
                        <span className="text-[11px] font-mono-num text-[var(--muted)]">
                          {new Date(w.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Portfolio Tab */}
        {view === 'portfolio' && (
          <div className="p-5 sm:p-9 space-y-7">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <div className="bg-[var(--bg-card)] border border-[var(--line)] p-6 rounded-2xl">
                <div className="text-xs text-[var(--muted)] mb-2">Total Holding</div>
                <div className="text-3xl font-mono-num text-[var(--text)]">
                  {formatMoney(user.balance, currency, false)}
                </div>
                <div className="text-xs text-[var(--accent-green)] mt-2">Real-time sync</div>
              </div>
              <div className="bg-[var(--bg-card)] border border-[var(--line)] p-6 rounded-2xl">
                <div className="text-xs text-[var(--muted)] mb-2">Daily Stage Earnings</div>
                <div className="text-3xl font-mono-num text-[var(--text)]">
                  {formatMoney(clicker.earnedToday, currency, false)}
                </div>
                <div className="text-xs text-[var(--accent-green)] mt-2">
                  Cap {formatMoney(dailyMax, currency, false)}
                </div>
              </div>
              <div className="bg-[var(--bg-card)] border border-[var(--line)] p-6 rounded-2xl">
                <div className="text-xs text-[var(--muted)] mb-2">Stage Points</div>
                <div className="text-3xl font-mono-num text-[var(--gold)]">{userPoints} PTS</div>
                <div className="text-xs text-[var(--muted)] mt-2">{rankTitle}</div>
              </div>
              <div className="bg-[var(--bg-card)] border border-[var(--line)] p-6 rounded-2xl">
                <div className="text-xs text-[var(--muted)] mb-2">Active Bookings</div>
                <div className="text-3xl font-mono-num text-[var(--text)]">{myBookings.length}</div>
                <div className="text-xs text-[var(--accent-green)] mt-2">Confirmed &amp; Pending</div>
              </div>
            </div>

            {/* Points -> EUR Conversion + Withdrawal Request Panel (min €10,000) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={handleConvertSubmit}
                className="liquid-glass rounded-2xl p-6 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-mono-num uppercase tracking-widest text-[var(--gold)] flex items-center gap-1.5">
                      <ArrowUpRight className="w-3.5 h-3.5" />
                      <span>Stage Points Exchange</span>
                    </div>
                    <h3 className="font-serif-display text-2xl mt-1">
                      Convert PTS to EUR Balance
                    </h3>
                  </div>
                  <div className="text-right font-mono-num">
                    <div className="text-lg font-semibold text-[#a855f7]">{userPoints} PTS</div>
                    <div className="text-[10px] text-[var(--muted)]">{pointsRate} PTS = €1</div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {[40, 100, 200, Math.max(pointsRate, Math.floor(userPoints / pointsRate) * pointsRate)].map(
                    (preset, idx) => (
                      <button
                        key={`${preset}-${idx}`}
                        type="button"
                        onClick={() => setConvertPtsInput(String(preset))}
                        className="px-3 py-1 rounded-full text-xs font-mono-num border border-[var(--line)] hover:border-[var(--gold)] cursor-pointer bg-transparent text-[var(--text)]"
                      >
                        {idx === 3 ? 'MAX' : `${preset} PTS`}
                      </button>
                    )
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    min={pointsRate}
                    step={pointsRate}
                    max={Math.max(pointsRate, userPoints)}
                    value={convertPtsInput}
                    onChange={(e) => setConvertPtsInput(e.target.value)}
                    className="flex-1 px-4 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--line)] text-sm font-mono-num outline-none focus:border-[var(--gold)]"
                  />
                  <button
                    type="submit"
                    disabled={convertingPts || userPoints < pointsRate || !onConvertPoints}
                    className="px-5 py-2.5 rounded-xl bg-[var(--gold)] text-[#0a0a0c] text-xs font-semibold hover:opacity-90 disabled:opacity-45 cursor-pointer whitespace-nowrap"
                  >
                    {convertingPts
                      ? 'Converting…'
                      : `Convert (+€${Math.floor(Math.max(0, Number(convertPtsInput || 0)) / pointsRate)})`}
                  </button>
                </div>
              </form>

              <form
                onSubmit={handleWithdrawSubmit}
                className="liquid-glass rounded-2xl p-6 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-mono-num uppercase tracking-widest text-[var(--accent-green)] flex items-center gap-1.5">
                      <Wallet className="w-3.5 h-3.5" />
                      <span>Payout Desk</span>
                    </div>
                    <h3 className="font-serif-display text-2xl mt-1">
                      Withdraw Funds (Min €{minWithdrawalEur.toLocaleString('en-US')})
                    </h3>
                  </div>
                  <div className="text-right font-mono-num">
                    <div className="text-lg font-semibold text-[var(--accent-green)]">
                      {formatMoney(user.balance, currency, false)}
                    </div>
                    <button
                      type="button"
                      onClick={() => setView('wallet')}
                      className="text-[11px] text-[var(--gold)] hover:underline bg-transparent border-0 p-0 cursor-pointer"
                    >
                      {fr ? 'Portefeuille & Retraits →' : 'Open Wallet & Cards →'}
                    </button>
                  </div>
                </div>

                {/* Progress toward minimum withdrawal threshold */}
                <div className="space-y-1">
                  <div className="h-2 rounded-full bg-[var(--bg-alt)] overflow-hidden border border-[var(--line)]">
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.round((user.balance / minWithdrawalEur) * 100))}%`,
                        background: 'linear-gradient(90deg, #2ed47a, #c9a87c)',
                      }}
                    />
                  </div>
                  <div className="text-[11px] text-[var(--muted)] font-mono-num flex justify-between">
                    <span>{Math.min(100, Math.round((user.balance / minWithdrawalEur) * 100))}% of threshold</span>
                    <span>
                      {user.balance >= minWithdrawalEur
                        ? 'Eligible for withdrawal'
                        : `€${Math.max(0, minWithdrawalEur - user.balance).toLocaleString('en-US')} remaining`}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="number"
                    min={minWithdrawalEur}
                    value={withdrawAmount}
                    onChange={(e) => setWithdrawAmount(e.target.value)}
                    placeholder={`Amount (min €${minWithdrawalEur})`}
                    className="px-3.5 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--line)] text-sm font-mono-num outline-none focus:border-[var(--gold)]"
                  />
                  <select
                    value={withdrawMethod}
                    onChange={(e) => setWithdrawMethod(e.target.value)}
                    className="px-3.5 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--line)] text-sm outline-none focus:border-[var(--gold)]"
                  >
                    <option value="SEPA Bank Transfer">SEPA Bank Transfer</option>
                    <option value="International Wire (SWIFT)">International Wire (SWIFT)</option>
                    <option value="Instant Card Payout">Instant Card Payout</option>
                  </select>
                </div>

                {withdrawNotice && (
                  <div className="rounded-xl px-3.5 py-2.5 text-xs border border-[var(--gold)]/50 bg-[var(--gold)]/12 text-[var(--text)] leading-relaxed">
                    <div>{withdrawNotice}</div>
                    {user.balance < minWithdrawalEur && (
                      <div className="flex flex-wrap gap-2 mt-2">
                        <button
                          type="button"
                          onClick={() => setView('games')}
                          className="px-2.5 py-1 rounded-lg bg-[var(--gold)] text-[#0a0a0c] font-semibold text-[11px] border-0 cursor-pointer"
                        >
                          {fr ? 'Aller aux Jeux' : 'Play Stage Games'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setView('overview')}
                          className="px-2.5 py-1 rounded-lg border border-[var(--line)] text-[var(--text)] bg-transparent text-[11px] cursor-pointer"
                        >
                          {fr ? 'Check-In Quotidien' : 'Daily Check-In'}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    value={withdrawDest}
                    onChange={(e) => setWithdrawDest(e.target.value)}
                    placeholder="IBAN / Beneficiary account reference"
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-[var(--bg)] border border-[var(--line)] text-sm outline-none focus:border-[var(--gold)]"
                  />
                  <button
                    type="submit"
                    disabled={submittingWithdraw || !onSubmitWithdrawal}
                    className={`px-5 py-2.5 rounded-xl text-xs font-semibold hover:opacity-90 disabled:opacity-45 cursor-pointer whitespace-nowrap inline-flex items-center justify-center gap-1.5 ${
                      user.balance >= minWithdrawalEur
                        ? 'bg-[var(--accent-green)] text-[#0a0a0c]'
                        : 'bg-[var(--gold)]/20 border border-[var(--gold)]/50 text-[var(--gold)]'
                    }`}
                  >
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>
                      {submittingWithdraw
                        ? 'Submitting…'
                        : user.balance >= minWithdrawalEur
                          ? 'Request Payout'
                          : fr
                            ? 'Vérifier mon éligibilité'
                            : 'Request Payout'}
                    </span>
                  </button>
                </div>

                {withdrawals.length > 0 && (
                  <div className="pt-3 border-t border-[var(--line)] space-y-1.5">
                    <div className="text-[10px] font-mono-num uppercase text-[var(--muted)]">
                      Recent Withdrawal Requests
                    </div>
                    {withdrawals.slice(0, 4).map((w) => (
                      <div key={w.id} className="flex justify-between items-center text-xs">
                        <span>
                          €{w.amountEur.toLocaleString('en-US')} · {w.method}
                        </span>
                        <span
                          className={`font-mono-num uppercase text-[10px] font-semibold ${
                            w.status === 'approved'
                              ? 'text-[var(--accent-green)]'
                              : w.status === 'rejected'
                                ? 'text-[#e06c75]'
                                : 'text-[var(--gold)]'
                          }`}
                        >
                          {w.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </form>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-7">
                <div className="flex justify-between items-center mb-6 text-sm text-[var(--muted)]">
                  <span>Portfolio Performance</span>
                  <div className="flex items-center gap-1 bg-[var(--bg-alt)] p-1 rounded-xl border border-[var(--line)]">
                    {(['1D', '1M', '1Y'] as ChartRange[]).map((rng) => (
                      <button
                        key={rng}
                        type="button"
                        onClick={() => setChartRange(rng)}
                        className={`px-3 py-1 text-xs rounded-lg cursor-pointer border-0 ${
                          chartRange === rng
                            ? 'bg-[var(--accent-green)] text-[#0a0a0c] font-semibold'
                            : 'bg-transparent text-[var(--muted)]'
                        }`}
                      >
                        {rng}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="h-[240px]">
                  <svg viewBox="0 0 500 200" className="w-full h-full">
                    <path
                      d={CHART_PATHS[chartRange]}
                      fill="none"
                      stroke="var(--accent-green)"
                      strokeWidth="3"
                    />
                  </svg>
                </div>
              </div>

              <div className="lg:col-span-1 bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-7">
                <div className="text-sm text-[var(--muted)] mb-5">My Portfolio</div>
                <div className="space-y-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-full bg-[var(--bg-alt)] border border-[var(--line)] flex items-center justify-center font-bold text-sm text-[var(--gold)]">
                      SE
                    </div>
                    <div className="flex-1">
                      <strong className="block text-sm">STAGE POOL</strong>
                      <span className="text-xs text-[var(--muted)]">Tour Reserve</span>
                    </div>
                    <div className="text-right font-mono-num text-xs">
                      <strong className="block">{formatMoney(user.balance * 0.6, currency, false)}</strong>
                      <span className="text-[var(--accent-green)]">+2.4%</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-full bg-[var(--bg-alt)] border border-[var(--line)] flex items-center justify-center font-bold text-sm text-[#a855f7]">
                      CH
                    </div>
                    <div className="flex-1">
                      <strong className="block text-sm">HELVETIA</strong>
                      <span className="text-xs text-[var(--muted)]">Artist Allocation</span>
                    </div>
                    <div className="text-right font-mono-num text-xs">
                      <strong className="block">{formatMoney(user.balance * 0.4, currency, false)}</strong>
                      <span className="text-[var(--accent-green)]">+1.8%</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Account Settings & Cloud Preferences */}
            {onUpdateProfile && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!profileName.trim()) return;
                  setSavingProfile(true);
                  try {
                    await onUpdateProfile({
                      name: profileName.trim(),
                      city: profileCity.trim(),
                      preferredLang: profileLang,
                      preferredCurrency: profileCurrency,
                    });
                  } finally {
                    setSavingProfile(false);
                  }
                }}
                className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-5 sm:p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-serif-display text-xl sm:text-2xl text-[var(--text)]">
                      {fr ? 'Paramètres du Compte' : 'Account Settings'}
                    </h3>
                    <p className="text-xs text-[var(--muted)] mt-1">
                      {fr
                        ? 'Vos informations et préférences sont enregistrées en continu sur tous vos appareils.'
                        : 'Your profile details and preferences stay synced across every device.'}
                    </p>
                  </div>
                  <div className="text-[11px] font-mono-num text-[var(--muted)]">
                    {user.email}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.06em] text-[var(--muted)] mb-1">
                      {fr ? 'Nom complet' : 'Full Name'}
                    </label>
                    <input
                      type="text"
                      required
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      className="w-full min-h-[42px] px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.06em] text-[var(--muted)] mb-1">
                      {fr ? 'Ville' : 'City'}
                    </label>
                    <input
                      type="text"
                      value={profileCity}
                      onChange={(e) => setProfileCity(e.target.value)}
                      placeholder="Paris / Bern"
                      className="w-full min-h-[42px] px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.06em] text-[var(--muted)] mb-1">
                      {fr ? 'Langue' : 'Language'}
                    </label>
                    <select
                      value={profileLang}
                      onChange={(e) => setProfileLang(e.target.value as Lang)}
                      className="w-full min-h-[42px] px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                    >
                      <option value="en">English</option>
                      <option value="fr">Français</option>
                      <option value="de">Deutsch</option>
                      <option value="it">Italiano</option>
                      <option value="es">Español</option>
                      <option value="pt">Português</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] uppercase tracking-[0.06em] text-[var(--muted)] mb-1">
                      {fr ? 'Devise' : 'Currency'}
                    </label>
                    <select
                      value={profileCurrency}
                      onChange={(e) => setProfileCurrency(e.target.value as DisplayCurrency)}
                      className="w-full min-h-[42px] px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                    >
                      <option value="EUR">EUR (€)</option>
                      <option value="CHF">CHF</option>
                      <option value="USD">USD ($)</option>
                      <option value="GBP">GBP (£)</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  {onRequestPasswordReset ? (
                    <button
                      type="button"
                      onClick={() => void onRequestPasswordReset(user.email)}
                      className="min-h-[40px] px-4 py-2 rounded-xl border border-[var(--line)] bg-transparent text-xs text-[var(--muted)] hover:text-[var(--gold)] hover:border-[var(--gold)]/50 cursor-pointer"
                    >
                      {fr ? 'Envoyer un lien de réinitialisation' : 'Send Password Reset Email'}
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="min-h-[40px] px-5 py-2 rounded-xl bg-[var(--gold)] text-[#0a0a0c] text-xs font-semibold border-0 cursor-pointer hover:opacity-90 disabled:opacity-50"
                  >
                    {savingProfile
                      ? fr
                        ? 'Enregistrement…'
                        : 'Saving…'
                      : fr
                        ? 'Enregistrer mes préférences'
                        : 'Save Account Settings'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </main>

      <BookingPassModal
        open={Boolean(selectedPassBooking)}
        lang={lang}
        currency={currency}
        booking={selectedPassBooking}
        onClose={() => setSelectedPassBooking(null)}
      />
    </div>
  );
};
