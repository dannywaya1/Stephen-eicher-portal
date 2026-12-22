import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Calendar,
  CheckCircle2,
  Gift,
  Globe,
  HeartHandshake,
  Mail,
  MapPin,
  Moon,
  Package,
  RefreshCw,
  Send,
  Sparkles,
  Sun,
  Ticket,
  User,
} from 'lucide-react';
import { VolunteerTierShowcase } from './VolunteerTierShowcase';
import { SUPPORTED_LANGUAGES, getUI } from '../services/i18n';
import {
  PUBLIC_SUPPORT_EMAIL,
  PUBLIC_SUPPORT_PHONE,
  formatMoney,
  playFeverTrigger,
  playTapHarmonic,
  resolveMediaUrl,
} from '../services/refData';
import {
  BootstrapPublicData,
  CharityPartner,
  DisplayCurrency,
  Lang,
  NotificationDispatchSummary,
  PlatformConfig,
  SiteMediaSlots,
  SiteUser,
  ThemeMode,
  VolunteerApplication,
  VolunteerLeaderboardEntry,
  VolunteerPlan,
} from '../types';
import { AnimatedNumber } from './AnimatedNumber';

interface VolunteerPageProps {
  lang: Lang;
  currency: DisplayCurrency;
  theme: ThemeMode;
  muted: boolean;
  currentUser: SiteUser | null;
  charities: CharityPartner[];
  volunteerPlans: VolunteerPlan[];
  siteMedia?: SiteMediaSlots;
  volunteerLeaderboard?: VolunteerLeaderboardEntry[];
  communityImpact: BootstrapPublicData['communityImpact'];
  config?: PlatformConfig;
  onBackToSite: () => void;
  onRefreshLeaderboard?: () => Promise<void>;
  onSelectLang: (lang: Lang) => void;
  onToggleTheme: () => void;
  onOpenAuth: (initialTab?: 'login' | 'register') => void;
  onEnterDashboard: () => void;
  onSubmitVolunteer: (payload: {
    memberName: string;
    memberEmail: string;
    phone: string;
    city: string;
    planId: string;
    availability: string;
    skills: string;
    notes: string;
    contributionEur?: number;
  }) => Promise<{
    application: VolunteerApplication;
    notificationChannels?: NotificationDispatchSummary;
  } | null>;
}

const AVAILABILITY_OPTIONS = [
  '2026-12-15 · Olympia, Paris',
  '2027-02-19 · Alpilium, St. Rémy de Provence',
  '2027-02-20 · Zénith, Lille',
  '2027-03-14 · Casino Bern, Berne',
  '2027-04-09 · Auditorium Stravinski, Montreux',
];

export const VolunteerPage: React.FC<VolunteerPageProps> = ({
  lang,
  currency,
  theme,
  muted,
  currentUser,
  charities,
  volunteerPlans,
  siteMedia,
  volunteerLeaderboard = [],
  communityImpact,
  config,
  onBackToSite,
  onRefreshLeaderboard,
  onSelectLang,
  onToggleTheme,
  onOpenAuth,
  onEnterDashboard,
  onSubmitVolunteer,
}) => {
  const ui = getUI(lang);
  const fr = lang === 'fr';
  const prefersReduced = useReducedMotion();
  const publicSupportEmail = config?.publicSupportEmail || PUBLIC_SUPPORT_EMAIL;
  const publicSupportPhone = config?.publicSupportPhone || PUBLIC_SUPPORT_PHONE;
  const [langMenuOpen, setLangMenuOpen] = useState(false);

  const [selectedPlanId, setSelectedPlanId] = useState<string>(
    volunteerPlans[0]?.id || ''
  );
  const [memberName, setMemberName] = useState(currentUser?.name || '');
  const [memberEmail, setMemberEmail] = useState(currentUser?.email || '');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState(currentUser?.city || 'Paris');
  const [availability, setAvailability] = useState(AVAILABILITY_OPTIONS[0]);
  const [skills, setSkills] = useState('');
  const [notes, setNotes] = useState('');
  const [contributionEur, setContributionEur] = useState<number>(150);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [submittedRecord, setSubmittedRecord] = useState<VolunteerApplication | null>(null);
  const [dispatchInfo, setDispatchInfo] = useState<NotificationDispatchSummary | null>(null);

  const formSectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!selectedPlanId && volunteerPlans.length > 0) {
      setSelectedPlanId(volunteerPlans[0].id);
    }
  }, [volunteerPlans, selectedPlanId]);

  useEffect(() => {
    if (currentUser) {
      setMemberName((prev) => prev || currentUser.name);
      setMemberEmail((prev) => prev || currentUser.email);
      setCity((prev) => prev || currentUser.city);
    }
  }, [currentUser]);

  const activePlan =
    volunteerPlans.find((p) => p.id === selectedPlanId) || volunteerPlans[0] || null;

  const choosePlanAndScroll = (planId: string) => {
    const idx = Math.max(0, volunteerPlans.findIndex((p) => p.id === planId));
    playTapHarmonic(2, idx, muted);
    setSelectedPlanId(planId);
    setSubmittedRecord(null);
    formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (!memberName.trim() || !memberEmail.trim() || !activePlan) {
      setFormError(
        fr
          ? 'Veuillez renseigner votre nom, email et choisir un programme.'
          : 'Please complete your name, email, and select a volunteer plan.'
      );
      return;
    }

    setSubmitting(true);
    try {
      const saved = await onSubmitVolunteer({
        memberName: memberName.trim(),
        memberEmail: memberEmail.trim(),
        phone: phone.trim(),
        city: city.trim() || 'Europe',
        planId: activePlan.id,
        availability,
        skills: skills.trim() || (fr ? 'Accueil & logistique concert' : 'Guest & Stage Support'),
        notes: notes.trim(),
        contributionEur,
      });
      if (saved) {
        playFeverTrigger(muted);
        setSubmittedRecord(saved.application);
        setDispatchInfo(saved.notificationChannels || null);
        setNotes('');
        setSkills('');
      }
    } catch (err: unknown) {
      setFormError(
        err instanceof Error
          ? err.message
          : fr
            ? 'Erreur lors de l’envoi de votre candidature.'
            : 'Unable to submit volunteer registration.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const gmailSubject = submittedRecord
    ? `Volunteer Submission #${submittedRecord.id} — ${submittedRecord.planTitle} (${submittedRecord.memberName})`
    : `Volunteer Program Inquiry — Stephan Eicher`;

  const gmailBody = submittedRecord
    ? [
        `Stephan Eicher Tour & Charity Volunteer Submission`,
        `---------------------------------------------`,
        `Application ID: #${submittedRecord.id}`,
        `Volunteer Name: ${submittedRecord.memberName}`,
        `Member Email: ${submittedRecord.memberEmail}`,
        `Phone: ${submittedRecord.phone || 'Not provided'}`,
        `City: ${submittedRecord.city}`,
        `Selected Plan: ${submittedRecord.planTitle}`,
        `Charity Partner: ${submittedRecord.charityName}`,
        `Tour Stop / Availability: ${submittedRecord.availability}`,
        `Skills & Experience: ${submittedRecord.skills}`,
        `Notes: ${submittedRecord.notes || 'None'}`,
        `Rewards Granted:`,
        `- Credit Bonus: ${submittedRecord.rewardEur} EUR`,
        `- Stage Points: +${submittedRecord.rewardPoints} PTS`,
        `- Merchandise: ${submittedRecord.merchReward}`,
        `- Exclusive Access: ${submittedRecord.accessReward}`,
        `- Event Pass: ${submittedRecord.passReward}`,
      ].join('\n')
    : '';

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      {/* Top Navigation */}
      <header className="sticky top-0 z-[180] bg-[var(--bg)]/95 backdrop-blur-xl border-b border-[var(--line)] px-3 sm:px-[5%] py-2.5 sm:py-3">
        <div className="max-w-[1220px] mx-auto flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackToSite}
              className="min-h-[36px] px-2.5 sm:px-3.5 py-1.5 sm:py-2 rounded-full border border-[var(--line)] bg-[var(--bg-card)] text-xs text-[var(--text)] hover:border-[var(--gold)] hover:text-[var(--gold)] inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">{ui.backToSiteNav}</span>
              <span className="sm:hidden">{fr ? 'Retour' : 'Back'}</span>
            </button>
            <div className="hidden md:flex items-center gap-2 font-serif-display text-lg whitespace-nowrap shrink-0">
              <span>STEPHAN</span>
              <span className="text-[var(--gold)]">VOLUNTEERS</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Language Globe Icon (No Text) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setLangMenuOpen((o) => !o)}
                aria-label="Language selector"
                className="lang-toggle-ring w-9 h-9 rounded-full border border-[var(--line)] bg-[var(--bg-card)] text-[var(--gold)] flex items-center justify-center cursor-pointer"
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
              onClick={onToggleTheme}
              aria-label="Toggle color theme"
              className="w-9 h-9 rounded-full border border-[var(--line)] bg-[var(--bg-card)] text-[var(--text)] hover:border-[var(--gold)] flex items-center justify-center cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {currentUser ? (
              <button
                type="button"
                onClick={onEnterDashboard}
                className="min-h-[36px] px-3 sm:px-4 py-1.5 sm:py-2 rounded-full bg-[var(--gold)] text-[#0a0a0c] text-[11px] sm:text-xs font-semibold inline-flex items-center gap-1.5 border-0 cursor-pointer hover:opacity-95 whitespace-nowrap shrink-0"
              >
                <User className="w-3.5 h-3.5 shrink-0" />
                <span>{ui.memberAreaCta}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenAuth('register')}
                className="min-h-[36px] px-3 sm:px-4 py-1.5 sm:py-2 rounded-full bg-[var(--gold)] text-[#0a0a0c] text-[11px] sm:text-xs font-semibold border-0 cursor-pointer hover:opacity-95 whitespace-nowrap shrink-0"
              >
                <span className="hidden sm:inline">{ui.loginCta} / +€200</span>
                <span className="sm:hidden">{ui.loginCta}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative py-16 sm:py-24 px-[5%] border-b border-[var(--line)] overflow-hidden">
        <div className="absolute inset-0 pointer-events-none">
          <img
            src={resolveMediaUrl(siteMedia?.volunteerBanner || 'volunteerGala')}
            alt="Stephan Eicher Charity & Stage Volunteer Program"
            className="w-full h-full object-cover object-[50%_18%] opacity-28"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[var(--bg)]/85 via-[var(--bg)]/82 to-[var(--bg)]" />
        </div>

        <div className="relative z-10 max-w-[1220px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="lg:col-span-7 space-y-5"
          >
            <div className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-[var(--accent-green)] font-semibold">
              <HeartHandshake className="w-4 h-4" />
              <span>
                {fr
                  ? 'Programme Bénévolat & Solidarité Tournée 2026–2027'
                  : '2026–2027 Tour Charity & Volunteer Desk'}
              </span>
            </div>

            <h1 className="font-serif-display text-4xl sm:text-5xl lg:text-6xl font-normal leading-[1.08] text-[var(--text)]">
              {fr
                ? 'Engagez-vous en coulisses, soutenez des causes réelles'
                : 'Volunteer Backstage, Power Real Cultural Charities'}
            </h1>

            <p className="text-[var(--muted)] text-base sm:text-lg max-w-[610px] leading-relaxed">
              {fr
                ? 'Rejoignez l’équipe bénévole sur les dates en France et en Suisse. Vous pouvez participer plusieurs fois sur différents plans et cumuler à chaque mission des primes en euros, points, merchandising officiel, accès privés et laissez-passer concerts.'
                : 'Join our volunteer teams across European concerts. Members can volunteer multiple times across different missions—unlocking cumulative cash credits, stage points, official merchandise, exclusive backstage access, and event passes on every completed application.'}
            </p>

            <div className="flex flex-wrap gap-3.5 pt-2">
              <button
                type="button"
                onClick={() =>
                  formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }
                className="px-6 py-3.5 rounded-full bg-[var(--gold)] text-[#0a0a0c] font-semibold text-sm inline-flex items-center gap-2 border-0 cursor-pointer hover:opacity-95"
              >
                <span>{fr ? 'Choisir un plan & postuler' : 'Choose a Plan & Apply'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {!currentUser && (
                <button
                  type="button"
                  onClick={() => onOpenAuth('register')}
                  className="px-6 py-3.5 rounded-full border border-[var(--accent-green)]/55 bg-[var(--accent-green)]/12 text-[var(--accent-green)] font-semibold text-sm cursor-pointer hover:bg-[var(--accent-green)]/20"
                >
                  {ui.promoBadgeTitle}
                </button>
              )}
            </div>
          </motion.div>

          {/* Animated Community KPI Grid */}
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.1 }}
            className="lg:col-span-5 grid grid-cols-2 gap-4"
          >
            <div className="bg-[var(--bg-card)]/90 backdrop-blur-md border border-[var(--line)] rounded-2xl p-5">
              <div className="text-[11px] uppercase tracking-[0.1em] text-[var(--muted)] mb-1">
                {fr ? 'Bénévoles Actifs' : 'Active Volunteers'}
              </div>
              <div className="text-3xl font-mono-num text-[var(--gold)] font-bold">
                <AnimatedNumber value={communityImpact.activeVolunteers} />+
              </div>
            </div>
            <div className="bg-[var(--bg-card)]/90 backdrop-blur-md border border-[var(--line)] rounded-2xl p-5">
              <div className="text-[11px] uppercase tracking-[0.1em] text-[var(--muted)] mb-1">
                {fr ? 'Missions Validées' : 'Missions Completed'}
              </div>
              <div className="text-3xl font-mono-num text-[var(--accent-green)] font-bold">
                <AnimatedNumber value={communityImpact.missionsCompleted} />
              </div>
            </div>
            <div className="bg-[var(--bg-card)]/90 backdrop-blur-md border border-[var(--line)] rounded-2xl p-5">
              <div className="text-[11px] uppercase tracking-[0.1em] text-[var(--muted)] mb-1">
                {fr ? 'Associations Partenaires' : 'Partner Charities'}
              </div>
              <div className="text-3xl font-mono-num text-[var(--text)] font-bold">
                <AnimatedNumber value={communityImpact.partnerCharities} />
              </div>
            </div>
            <div className="bg-[var(--bg-card)]/90 backdrop-blur-md border border-[var(--line)] rounded-2xl p-5">
              <div className="text-[11px] uppercase tracking-[0.1em] text-[var(--muted)] mb-1">
                {fr ? 'Heures Solidaires' : 'Impact Hours'}
              </div>
              <div className="text-3xl font-mono-num text-[#a855f7] font-bold">
                <AnimatedNumber value={communityImpact.hoursServed} />h
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Reward Stack & Repeat Participation Showcase */}
      <section className="py-16 px-[5%] bg-[var(--bg-alt)] border-b border-[var(--line)]">
        <div className="max-w-[1220px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, x: -20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            className="lg:col-span-6 grid grid-cols-2 gap-4"
          >
            <img
              src={resolveMediaUrl('volunteerCrew')}
              alt="Stage Volunteer Coordination"
              loading="lazy"
              decoding="async"
              className="w-full h-56 sm:h-64 object-cover object-top rounded-2xl border border-[var(--line)]"
            />
            <img
              src={resolveMediaUrl('volunteerMerch')}
              alt="Volunteer Official Merchandise and Event Passes"
              loading="lazy"
              decoding="async"
              className="w-full h-56 sm:h-64 object-cover object-top rounded-2xl border border-[var(--line)] mt-6"
            />
          </motion.div>

          <motion.div
            initial={prefersReduced ? false : { opacity: 0, x: 20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            className="lg:col-span-6 space-y-5"
          >
            <div className="text-xs uppercase tracking-[0.14em] text-[var(--gold)] font-semibold">
              {fr ? 'Avantages Cumulatifs À Chaque Mission' : 'Cumulative Member Rewards'}
            </div>
            <h2 className="font-serif-display text-3xl sm:text-4xl font-normal text-[var(--text)]">
              {fr
                ? 'Participez plusieurs fois, débloquez tout l’écosystème'
                : 'Volunteer Multiple Times, Stack Every Pass & Collectible'}
            </h2>
            <p className="text-sm sm:text-base text-[var(--muted)] leading-relaxed">
              {fr
                ? 'Chaque nouvelle candidature bénévole enrichit automatiquement votre tableau de bord membre dès son envoi :'
                : 'Every approved volunteer shift stacks directly onto your Member Dashboard—you are never limited to a single participation:'}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-4 flex items-start gap-3">
                <Gift className="w-5 h-5 text-[var(--accent-green)] shrink-0 mt-0.5" />
                <div>
                  <strong className="block text-sm text-[var(--text)]">
                    {fr ? 'Crédits & Points Scéniques' : 'Cash Deposits & Stage Points'}
                  </strong>
                  <span className="text-xs text-[var(--muted)]">
                    {fr ? 'Jusqu’à 200€ + 300 PTS par mission' : 'Up to 200€ + 300 PTS per shift'}
                  </span>
                </div>
              </div>
              <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-4 flex items-start gap-3">
                <Package className="w-5 h-5 text-[var(--gold)] shrink-0 mt-0.5" />
                <div>
                  <strong className="block text-sm text-[var(--text)]">
                    {fr ? 'Merchandising Officiel' : 'Official Merchandise'}
                  </strong>
                  <span className="text-xs text-[var(--muted)]">
                    {fr ? 'Vinyles numérotés, affiches & vestes' : 'Signed vinyls, jackets & tour prints'}
                  </span>
                </div>
              </div>
              <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-4 flex items-start gap-3">
                <Award className="w-5 h-5 text-[#a855f7] shrink-0 mt-0.5" />
                <div>
                  <strong className="block text-sm text-[var(--text)]">
                    {fr ? 'Accès Exclusifs' : 'Exclusive Backstage Access'}
                  </strong>
                  <span className="text-xs text-[var(--muted)]">
                    {fr ? 'Balances acoustiques & salons privés' : 'Private soundchecks & green room'}
                  </span>
                </div>
              </div>
              <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-4 flex items-start gap-3">
                <Ticket className="w-5 h-5 text-[#06B6D4] shrink-0 mt-0.5" />
                <div>
                  <strong className="block text-sm text-[var(--text)]">
                    {fr ? 'Laissez-passer Événements' : 'Priority Event Passes'}
                  </strong>
                  <span className="text-xs text-[var(--muted)]">
                    {fr ? 'Olympia, Montreux, Casino Bern' : 'Olympia Paris, Montreux & Bern'}
                  </span>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Charity Partners Grid */}
      <section className="py-16 px-[5%] border-b border-[var(--line)]">
        <div className="max-w-[1220px] mx-auto space-y-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="text-xs uppercase tracking-[0.14em] text-[var(--accent-green)] font-semibold mb-1">
                {fr ? 'Fondations & Associations' : 'Verified Partner Charities'}
              </div>
              <h2 className="font-serif-display text-3xl sm:text-4xl font-normal text-[var(--text)]">
                {fr ? 'Nos causes culturelles et solidaires' : 'Charities Supported by Every Tour Stop'}
              </h2>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {charities.map((charity, idx) => (
              <motion.article
                key={charity.id}
                initial={prefersReduced ? false : { opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ delay: idx * 0.08 }}
                className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl overflow-hidden flex flex-col hover:border-[var(--gold)]/60 transition-colors"
              >
                <img
                  src={resolveMediaUrl(charity.imageUrl)}
                  alt={charity.name}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-44 object-cover object-top"
                  referrerPolicy="no-referrer"
                />
                <div className="p-6 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center justify-between text-xs text-[var(--gold)] font-mono-num mb-1.5">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" />
                        {charity.city}
                      </span>
                      <span className="text-[var(--accent-green)] font-semibold">
                        {charity.impactStat}
                      </span>
                    </div>
                    <h3 className="font-serif-display text-xl text-[var(--text)]">{charity.name}</h3>
                    <div className="text-xs text-[var(--gold)] mt-0.5">{charity.cause}</div>
                    <p className="text-xs text-[var(--muted)] mt-2.5 leading-relaxed">
                      {charity.description}
                    </p>
                  </div>
                </div>
              </motion.article>
            ))}
          </div>
        </div>
      </section>

      {/* Selectable Volunteer Plans */}
      <section className="py-16 px-[5%] bg-[var(--bg-alt)] border-b border-[var(--line)]">
        <div className="max-w-[1220px] mx-auto space-y-8">
          <div>
            <div className="text-xs uppercase tracking-[0.14em] text-[var(--gold)] font-semibold mb-1">
              {fr ? 'Programmes Disponibles' : 'Selectable Volunteer Tiers'}
            </div>
            <h2 className="font-serif-display text-3xl sm:text-4xl font-normal text-[var(--text)]">
              {fr ? 'Choisissez votre plan bénévole' : 'Select Your Volunteer Mission Plan'}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {volunteerPlans.map((plan) => {
              const selected = activePlan?.id === plan.id;
              return (
                <motion.div
                  key={plan.id}
                  whileHover={prefersReduced ? undefined : { y: -4 }}
                  className={`rounded-3xl p-7 border flex flex-col justify-between gap-6 transition-all ${
                    selected
                      ? 'bg-[var(--bg-card)] border-[var(--gold)] shadow-[0_18px_48px_rgba(201,168,124,0.18)]'
                      : 'bg-[var(--bg-card)] border-[var(--line)] hover:border-[var(--gold)]/55'
                  }`}
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold uppercase tracking-[0.08em] text-[var(--gold)]">
                        {plan.badge}
                      </span>
                      <span className="font-mono-num text-[var(--muted)]">{plan.hoursLabel}</span>
                    </div>

                    <div>
                      <h3 className="font-serif-display text-2xl text-[var(--text)]">{plan.title}</h3>
                      <div className="text-xs text-[var(--accent-green)] mt-1">
                        {fr ? 'Partenaire' : 'Charity'}: {plan.charityName}
                      </div>
                    </div>

                    <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
                      {plan.description}
                    </p>

                    <div className="pt-3 border-t border-[var(--line)] space-y-2 text-xs">
                      <div className="flex justify-between">
                        <span className="text-[var(--muted)]">{fr ? 'Crédit Compte' : 'Deposit Reward'}</span>
                        <strong className="font-mono-num text-[var(--accent-green)]">
                          +{formatMoney(plan.rewardEur, currency, false)}
                        </strong>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[var(--muted)]">Stage Points</span>
                        <strong className="font-mono-num text-[var(--gold)]">+{plan.rewardPoints} PTS</strong>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-[var(--muted)]">{fr ? 'Merch' : 'Merchandise'}</span>
                        <span className="text-right text-[var(--text)] font-medium">{plan.merchReward}</span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-[var(--muted)]">{fr ? 'Accès' : 'Exclusive Access'}</span>
                        <span className="text-right text-[var(--text)] font-medium">{plan.accessReward}</span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-[var(--muted)]">{fr ? 'Pass' : 'Event Pass'}</span>
                        <span className="text-right text-[#06B6D4] font-medium">{plan.passReward}</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => choosePlanAndScroll(plan.id)}
                    className={`w-full py-3 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[var(--gold)] text-[#0a0a0c] border-[var(--gold)]'
                        : 'bg-[var(--bg-alt)] text-[var(--text)] border-[var(--line)] hover:border-[var(--gold)]'
                    }`}
                  >
                    {selected
                      ? fr
                        ? 'Plan sélectionné — Remplir ci-dessous ↓'
                        : 'Selected — Complete Form Below ↓'
                      : fr
                        ? 'Choisir ce programme'
                        : 'Select This Plan'}
                  </button>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Volunteer Tier Badges, Milestones & Live Leaderboard */}
      <section className="py-16 px-[5%] border-b border-[var(--line)]">
        <div className="max-w-[1220px] mx-auto space-y-12">
          <VolunteerTierShowcase lang={lang} currentUser={currentUser} />

          {volunteerLeaderboard.length > 0 && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <div className="text-xs uppercase tracking-[0.14em] text-[var(--gold)] font-semibold mb-1">
                    {fr ? 'Classement Solidaire en Direct' : 'Live Community Leaderboard'}
                  </div>
                  <h2 className="font-serif-display text-3xl sm:text-4xl font-normal text-[var(--text)]">
                    {fr ? 'Meilleurs Bénévoles & Ambassadeurs' : 'Top Tour Volunteers & Tier Leaders'}
                  </h2>
                </div>
                {onRefreshLeaderboard && (
                  <button
                    type="button"
                    onClick={() => void onRefreshLeaderboard()}
                    className="px-4 py-2 rounded-full border border-[var(--line)] bg-[var(--bg-card)] text-xs text-[var(--text)] hover:border-[var(--gold)] hover:text-[var(--gold)] inline-flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{fr ? 'Actualiser' : 'Refresh Rankings'}</span>
                  </button>
                )}
              </div>

              <div className="liquid-glass rounded-3xl overflow-hidden overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--line)] text-left text-[11px] font-mono-num uppercase text-[var(--muted)]">
                      <th className="px-5 py-3.5">Rank</th>
                      <th className="px-5 py-3.5">Volunteer</th>
                      <th className="px-5 py-3.5">Tier Badge</th>
                      <th className="px-5 py-3.5 text-right">Missions</th>
                      <th className="px-5 py-3.5 text-right">Contribution</th>
                      <th className="px-5 py-3.5 text-right">Points</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)] text-sm">
                    {volunteerLeaderboard.map((entry) => {
                      const isSelf =
                        Boolean(currentUser) &&
                        entry.memberName.toLowerCase() === currentUser!.name.toLowerCase();
                      return (
                      <tr
                        key={`${entry.rank}-${entry.memberName}`}
                        className={`transition-colors ${
                          isSelf ? 'bg-[var(--gold)]/10' : 'hover:bg-[var(--bg-alt)]/50'
                        }`}
                      >
                        <td className="px-5 py-3.5 font-mono-num font-bold text-[var(--gold)]">
                          #{entry.rank}
                        </td>
                        <td className="px-5 py-3.5">
                          <strong className="text-[var(--text)]">
                            {entry.memberName}
                            {isSelf ? (fr ? ' (Vous)' : ' (You)') : ''}
                          </strong>
                          <span className="block text-xs text-[var(--muted)]">{entry.city}</span>
                        </td>
                        <td className="px-5 py-3.5 text-xs text-[var(--accent-green)] font-semibold">
                          {entry.badge}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono-num">
                          {entry.missions} {entry.missions === 1 ? 'mission' : 'missions'}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono-num text-[var(--gold)]">
                          €{entry.totalContributionEur.toLocaleString('en-US')}
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono-num text-[#06b6d4]">
                          {entry.totalPoints} PTS
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Interactive Volunteer Application Form */}
      <section ref={formSectionRef} id="volunteer-apply" className="py-16 px-[5%]">
        <div className="max-w-[920px] mx-auto bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl p-7 sm:p-10 shadow-2xl space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--line)] pb-5">
            <div>
              <div className="text-xs uppercase tracking-[0.12em] text-[var(--accent-green)] font-semibold mb-1">
                {fr ? 'Enregistrement Multi-Missions' : 'Multi-Mission Volunteer Application'}
              </div>
              <h2 className="font-serif-display text-3xl text-[var(--text)]">
                {fr ? 'Compléter & Soumettre le Formulaire' : 'Complete & Submit Your Form'}
              </h2>
              <p className="text-xs sm:text-sm text-[var(--muted)] mt-1">
                {fr
                  ? 'Votre inscription est transmise instantanément à notre équipe et crédite vos avantages membre dès la soumission.'
                  : 'Submitting notifies our tour team right away and credits signed-in member rewards automatically.'}
              </p>
            </div>
            {activePlan && (
              <div className="px-4 py-2.5 rounded-2xl bg-[var(--gold)]/12 border border-[var(--gold)]/45 text-xs">
                <div className="text-[var(--gold)] font-semibold">{activePlan.title}</div>
                <div className="text-[var(--accent-green)] font-mono-num">
                  +{formatMoney(activePlan.rewardEur, currency, false)} · +{activePlan.rewardPoints} PTS
                </div>
              </div>
            )}
          </div>

          {submittedRecord ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              className="space-y-6"
            >
              <div className="p-6 rounded-2xl bg-[var(--accent-green)]/12 border border-[var(--accent-green)]/50 space-y-3">
                <div className="flex items-center gap-2.5 text-[var(--accent-green)] font-semibold text-base">
                  <CheckCircle2 className="w-5 h-5" />
                  <span>
                    {fr
                      ? `Formulaire soumis (#${submittedRecord.id}) — notre équipe est informée !`
                      : `Form Submitted (#${submittedRecord.id}) — Our Team Has Been Notified!`}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[var(--text)] leading-relaxed">
                  {currentUser
                    ? fr
                      ? `Vos récompenses (+${submittedRecord.rewardEur}€, +${submittedRecord.rewardPoints} PTS, « ${submittedRecord.merchReward} », « ${submittedRecord.passReward} ») ont été ajoutées à votre Espace Membre.`
                      : `Your rewards (+${submittedRecord.rewardEur}€, +${submittedRecord.rewardPoints} PTS, "${submittedRecord.merchReward}", "${submittedRecord.passReward}") have been added to your Member Dashboard.`
                    : fr
                      ? `Votre dossier est enregistré. Connectez-vous ou créez un compte avec ${submittedRecord.memberEmail} pour consulter vos avantages.`
                      : `Your submission is confirmed. Sign in with ${submittedRecord.memberEmail} to view your earned perks.`}
                </p>
              </div>

              {/* Clean Confirmation & Support Contact */}
              <div className="p-6 rounded-2xl bg-[var(--bg-alt)] border border-[var(--gold)]/45 space-y-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--gold)]">
                  <Mail className="w-4 h-4" />
                  <span>
                    {fr
                      ? 'Notifications transmises automatiquement'
                      : 'Team Notified Across Connected Channels'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                  <span className="text-[var(--accent-green)] font-semibold">
                    {fr ? 'Bureau Tournée · Reçu' : 'Tour Desk · Received'}
                  </span>
                  <span aria-hidden="true" className="text-[var(--muted)]">·</span>
                  <span className="text-[var(--text)]">
                    {fr ? 'Transmission silencieuse · ' : 'Silent Notification · '}
                    <strong className="text-[var(--gold)]">
                      {fr ? 'Envoyée automatiquement' : 'Delivered to Management'}
                    </strong>
                  </span>
                </div>
                <p className="text-xs text-[var(--muted)]">
                  {fr
                    ? 'Votre candidature est enregistrée. Vous recevrez votre carte d’accès 3D dès validation par notre équipe.'
                    : 'Your application is saved cleanly. Once approved by Management, your interactive 3D Volunteer Access Card will appear automatically in your Circle Wallet & Passes.'}
                </p>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => setSubmittedRecord(null)}
                  className="px-5 py-3 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] hover:border-[var(--accent-green)] text-xs sm:text-sm font-semibold text-[var(--text)] cursor-pointer"
                >
                  + {fr ? 'Participer à une autre mission bénévole' : 'Volunteer for Another Mission'}
                </button>
                {currentUser && (
                  <button
                    type="button"
                    onClick={onEnterDashboard}
                    className="px-5 py-3 rounded-xl bg-[var(--accent-green)] text-[#0a0a0c] font-semibold text-xs sm:text-sm border-0 cursor-pointer"
                  >
                    {fr ? 'Voir mes récompenses dans le Dashboard →' : 'View My Rewards in Dashboard →'}
                  </button>
                )}
              </div>
            </motion.div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {formError && (
                <div className="px-4 py-3 rounded-xl bg-red-500/15 border border-red-500/45 text-xs text-red-300">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] uppercase tracking-[0.08em] text-[var(--muted)] mb-1.5">
                    {fr ? 'Nom complet' : 'Full Name'}
                  </label>
                  <input
                    type="text"
                    required
                    value={memberName}
                    onChange={(e) => setMemberName(e.target.value)}
                    placeholder={fr ? 'Claire Moreau' : 'Claire Moreau'}
                    className="w-full min-h-[44px] px-3.5 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] uppercase tracking-[0.08em] text-[var(--muted)] mb-1.5">
                    {fr ? 'Adresse Email' : 'Email Address'}
                  </label>
                  <input
                    type="email"
                    required
                    value={memberEmail}
                    onChange={(e) => setMemberEmail(e.target.value)}
                    placeholder="votre.nom@email.com"
                    className="w-full min-h-[44px] px-3.5 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] uppercase tracking-[0.08em] text-[var(--muted)] mb-1.5">
                    {fr ? 'Programme choisi' : 'Volunteer Plan'}
                  </label>
                  <select
                    value={selectedPlanId}
                    onChange={(e) => setSelectedPlanId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                  >
                    {volunteerPlans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title} (+{p.rewardEur}€)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] uppercase tracking-[0.08em] text-[var(--muted)] mb-1.5">
                    {fr ? 'Ville de résidence' : 'City'}
                  </label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Paris / Berne"
                    className="w-full min-h-[44px] px-3.5 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] uppercase tracking-[0.08em] text-[var(--muted)] mb-1.5">
                    {fr ? 'Téléphone' : 'Phone'}
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+41 / +33"
                    className="w-full min-h-[44px] px-3.5 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] uppercase tracking-[0.08em] text-[var(--muted)] mb-1.5">
                    {fr ? 'Date & Ville de mission' : 'Concert Stop / Availability'}
                  </label>
                  <div className="relative">
                    <Calendar className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      value={availability}
                      onChange={(e) => setAvailability(e.target.value)}
                      className="w-full min-h-[44px] pl-9 pr-3 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                    >
                      {AVAILABILITY_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] uppercase tracking-[0.08em] text-[var(--muted)] mb-1.5">
                    {fr ? 'Compétences / Langues' : 'Skills & Languages'}
                  </label>
                  <input
                    type="text"
                    value={skills}
                    onChange={(e) => setSkills(e.target.value)}
                    placeholder={
                      fr ? 'Accueil bilingue FR/DE, son, organisation…' : 'FR/EN hospitality, audio, coordination…'
                    }
                    className="w-full min-h-[44px] px-3.5 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                  />
                </div>
              </div>

              {/* Custom Contribution Amount Range Selector */}
              <div className="liquid-glass-subtle rounded-2xl p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[var(--text)]">
                      {fr
                        ? 'Contribution Personnalisée (Montant Libre €)'
                        : 'Optional Contribution Range (€ — Stacks Extra Rewards)'}
                    </div>
                    <p className="text-[11px] text-[var(--muted)] mt-0.5">
                      €100+ unlocks Tour Poster &amp; Early Soundcheck · €250+ unlocks{' '}
                      <strong className="text-[var(--gold)]">Meet &amp; Greet Access</strong> · €500+ unlocks Signed Vinyl Box &amp; VIP Front-Row Pass
                    </p>
                  </div>
                  <div className="font-mono-num text-lg font-bold text-[var(--gold)]">
                    €{contributionEur.toLocaleString('en-US')}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {[0, 25, 75, 150, 300, 500, 1000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setContributionEur(amt)}
                      className={`px-3 py-1 rounded-full text-xs font-mono-num border cursor-pointer transition-colors ${
                        contributionEur === amt
                          ? 'bg-[var(--gold)] text-[#0a0a0c] border-[var(--gold)] font-semibold'
                          : 'bg-transparent text-[var(--text)] border-[var(--line)] hover:border-[var(--gold)]'
                      }`}
                    >
                      {amt === 0 ? 'Shift Only' : `€${amt}`}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={0}
                    max={2000}
                    step={25}
                    value={Math.min(2000, contributionEur)}
                    onChange={(e) => setContributionEur(Number(e.target.value))}
                    className="flex-1 accent-[#c9a87c]"
                  />
                  <input
                    type="number"
                    min={0}
                    max={50000}
                    value={contributionEur}
                    onChange={(e) => setContributionEur(Math.max(0, Math.min(50000, Number(e.target.value) || 0)))}
                    className="w-28 px-3 py-1.5 rounded-xl bg-[var(--bg)] border border-[var(--line)] text-sm font-mono-num text-right"
                  />
                </div>

                {activePlan && (
                  <div className="text-[11px] font-mono-num text-[var(--accent-green)] flex flex-wrap gap-3">
                    <span>
                      Est. Credit: +€{activePlan.rewardEur + Math.round(contributionEur * 0.25)}
                    </span>
                    <span>
                      Est. Points: +{activePlan.rewardPoints + Math.round(contributionEur * 2.5)} PTS
                    </span>
                    {contributionEur >= 250 && (
                      <span className="text-[var(--gold)] font-semibold">
                        ★ Meet &amp; Greet Access Unlocked
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] uppercase tracking-[0.08em] text-[var(--muted)] mb-1.5">
                  {fr ? 'Motivations / Disponibilités complémentaires' : 'Motivation & Availability Notes'}
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={
                    fr
                      ? 'Précisez vos motivations ou préférences de poste bénévole…'
                      : 'Tell us how you would like to contribute during the concert or charity gala…'
                  }
                  className="w-full px-3.5 py-2.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)] resize-none"
                />
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
                  <Sparkles className="w-4 h-4 text-[var(--gold)]" />
                  <span>
                    {fr
                      ? 'Notre équipe est avertie immédiatement dès votre soumission.'
                      : 'Our team is notified right away and replies promptly.'}
                  </span>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="px-7 py-3.5 rounded-full bg-[var(--gold)] text-[#0a0a0c] font-semibold text-sm inline-flex items-center gap-2 border-0 cursor-pointer hover:opacity-95 disabled:opacity-50 transition-transform hover:-translate-y-0.5"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {submitting
                      ? fr
                        ? 'Envoi en cours…'
                        : 'Submitting…'
                      : fr
                        ? 'Soumettre le formulaire'
                        : 'Submit Form'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </div>
  );
};
