import React, { useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useReducedMotion,
  useScroll,
  useTransform,
} from 'framer-motion';
import {
  ArrowRight,
  BadgeCheck,
  Calendar,
  CheckCircle2,
  Gift,
  Globe,
  HeartHandshake,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Moon,
  Pause,
  Phone,
  Send,
  Sparkles,
  Sun,
  User,
  Volume2,
  X,
} from 'lucide-react';
import {
  COMMUNITY_STORIES,
  DISCOGRAPHY,
  HERO_BACKDROPS,
  PUBLIC_SUPPORT_EMAIL,
  PUBLIC_SUPPORT_PHONE,
  TOUR_DATES,
  buildGmailComposeUrl,
  buildManagementMailto,
  buildWhatsAppUrl,
  formatMoney,
  playTapHarmonic,
  resolveMediaUrl,
} from '../services/refData';
import { SUPPORTED_LANGUAGES, getUI } from '../services/i18n';
import {
  BootstrapPublicData,
  CmsContent,
  DisplayCurrency,
  GalleryItem,
  Lang,
  PlatformConfig,
  SiteMediaSlots,
  SiteUser,
  ThemeMode,
  TourDateItem,
  VolunteerLeaderboardEntry,
} from '../types';
import { Gallery3DCarousel } from './Gallery3DCarousel';
import { AnimatedNumber } from './AnimatedNumber';
import { SoundcheckVinylPlayer } from './SoundcheckVinylPlayer';
import { TourRouteMapCard } from './TourRouteMapCard';
import { PWAInstallButton, PushAlertToggle } from './PWAControls';

interface PublicSiteProps {
  lang: Lang;
  currency: DisplayCurrency;
  theme: ThemeMode;
  currentUser: SiteUser | null;
  gallery: GalleryItem[];
  siteMedia?: SiteMediaSlots;
  cmsContent?: CmsContent;
  tourDates?: TourDateItem[];
  volunteerLeaderboard?: VolunteerLeaderboardEntry[];
  config: PlatformConfig;
  communityImpact: BootstrapPublicData['communityImpact'];
  muted: boolean;
  pushSubscribed?: boolean;
  pushBusy?: boolean;
  onTogglePush?: () => void;
  onSelectLang: (lang: Lang) => void;
  onToggleTheme: () => void;
  onOpenAuth: (initialTab?: 'login' | 'register') => void;
  onEnterDashboard: () => void;
  onOpenVolunteerPage: () => void;
  onSelectTourDate: (tour: TourDateItem) => void;
  onOpenAdmin: () => void;
  onSubmitContact: (name: string, email: string, message: string) => void;
}

export const PublicSite: React.FC<PublicSiteProps> = ({
  lang,
  currency,
  theme,
  currentUser,
  gallery,
  siteMedia,
  cmsContent,
  tourDates,
  config,
  communityImpact,
  muted,
  pushSubscribed = false,
  pushBusy = false,
  onTogglePush,
  onSelectLang,
  onToggleTheme,
  onOpenAuth,
  onEnterDashboard,
  onOpenVolunteerPage,
  onSelectTourDate,
  onOpenAdmin,
  onSubmitContact,
}) => {
  const activeTourDates = tourDates && tourDates.length > 0 ? tourDates : TOUR_DATES;
  const cms = cmsContent || {};
  const ui = getUI(lang);
  const fr = lang === 'fr';
  const prefersReduced = useReducedMotion();
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeTrackIdx, setActiveTrackIdx] = useState(3); // Default to Engelberg
  const [isVinylPlaying, setIsVinylPlaying] = useState(false);
  const [selectedTourId, setSelectedTourId] = useState('st-remy-alpilium');
  const [heroIdx, setHeroIdx] = useState(0);

  // Auto-disappearing interactive floating €200 welcome deposit banner (auto-hides after 7.5s, pauses on hover)
  const [promoVisible, setPromoVisible] = useState(true);
  const [promoPaused, setPromoPaused] = useState(false);

  // Contact form state
  const [contactName, setContactName] = useState(currentUser?.name || '');
  const [contactEmail, setContactEmail] = useState(currentUser?.email || '');
  const [contactTopic, setContactTopic] = useState('Olympia, Paris — Booking & VIP');
  const [contactMessage, setContactMessage] = useState('');
  const [contactError, setContactError] = useState('');
  const [contactSent, setContactSent] = useState(false);

  const publicSupportEmail = config.publicSupportEmail || PUBLIC_SUPPORT_EMAIL;
  const publicSupportPhone = config.publicSupportPhone || PUBLIC_SUPPORT_PHONE;

  const langMenuRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  const volunteerCardRef = useRef<HTMLElement>(null);
  const logoClickCountRef = useRef(0);
  const logoClickTimerRef = useRef<number | null>(null);

  const handleLogoTripleClick = (e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    logoClickCountRef.current += 1;
    if (logoClickTimerRef.current) {
      window.clearTimeout(logoClickTimerRef.current);
    }
    if (logoClickCountRef.current >= 3) {
      logoClickCountRef.current = 0;
      onOpenAdmin();
      return;
    }
    if (logoClickCountRef.current === 1) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    logoClickTimerRef.current = window.setTimeout(() => {
      logoClickCountRef.current = 0;
    }, 1500);
  };

  useEffect(() => {
    return () => {
      if (logoClickTimerRef.current) {
        window.clearTimeout(logoClickTimerRef.current);
      }
    };
  }, []);

  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const bgParallaxY = useTransform(scrollYProgress, [0, 1], ['0%', '22%']);
  const portraitParallaxY = useTransform(scrollYProgress, [0, 1], ['0%', '-12%']);

  const { scrollYProgress: volScroll } = useScroll({
    target: volunteerCardRef,
    offset: ['start end', 'end start'],
  });
  const volImageParallaxY = useTransform(volScroll, [0, 1], ['-6%', '6%']);
  const contentParallaxY = useTransform(scrollYProgress, [0, 1], ['0%', '10%']);

  useEffect(() => {
    if (currentUser) {
      setContactName((prev) => prev || currentUser.name);
      setContactEmail((prev) => prev || currentUser.email);
      setPromoVisible(false);
    }
  }, [currentUser]);

  // Auto-dismiss floating promo banner a few seconds after appearing so it does not disrupt browsing
  useEffect(() => {
    if (currentUser || !promoVisible || promoPaused) return;
    const hideTimer = window.setTimeout(() => {
      setPromoVisible(false);
    }, 7500);
    return () => window.clearTimeout(hideTimer);
  }, [currentUser, promoVisible, promoPaused]);

  const hasCustomHeroBanner = Boolean(
    siteMedia?.heroBanner && siteMedia.heroBanner !== 'concertHero'
  );

  // Reset hero backdrop frame immediately whenever admin updates banner
  useEffect(() => {
    setHeroIdx(0);
  }, [siteMedia?.heroBanner]);

  // Animated multi-image Hero backdrop cycle when default stage banner is active
  useEffect(() => {
    if (prefersReduced || hasCustomHeroBanner) return;
    const timer = window.setInterval(() => {
      setHeroIdx((idx) => (idx + 1) % HERO_BACKDROPS.length);
    }, 5200);
    return () => window.clearInterval(timer);
  }, [prefersReduced, hasCustomHeroBanner]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const handleSelectAlbum = (idx: number) => {
    playTapHarmonic(1, idx, muted);
    if (idx === activeTrackIdx && isVinylPlaying) {
      setIsVinylPlaying(false);
    } else {
      setActiveTrackIdx(idx);
      setIsVinylPlaying(true);
    }
  };

  const handleContactSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setContactError('');
    if (!contactName.trim() || !contactEmail.trim() || !contactMessage.trim()) {
      setContactError(
        fr
          ? 'Veuillez renseigner votre nom, email et message.'
          : 'Please enter your name, email, and message.'
      );
      return;
    }
    const cleanMsg = contactMessage.trim();
    const composed = `[${contactTopic}] ${cleanMsg}`;
    onSubmitContact(contactName.trim(), contactEmail.trim(), composed);
    setContactMessage('');
    setContactSent(true);
    window.setTimeout(() => setContactSent(false), 7000);
  };

  const resolvedGallery = gallery.map((g) => ({
    ...g,
    imageUrl: resolveMediaUrl(g.imageUrl),
  }));

  const dynamicHeroBackdrops = [
    ...(siteMedia?.heroBanner ? [resolveMediaUrl(siteMedia.heroBanner)] : []),
    ...HERO_BACKDROPS.filter(
      (src) => !siteMedia?.heroBanner || src !== resolveMediaUrl(siteMedia.heroBanner)
    ),
  ];
  const activeHeroBg = hasCustomHeroBanner
    ? resolveMediaUrl(siteMedia!.heroBanner)
    : dynamicHeroBackdrops[heroIdx % dynamicHeroBackdrops.length] || HERO_BACKDROPS[0];
  const heroPortraitSrc = siteMedia?.heroPortrait
    ? resolveMediaUrl(siteMedia.heroPortrait)
    : activeHeroBg;

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] relative">
      {/* Floating Rounded Navigation Card with Animated Rainbow Border */}
      <header className="fixed top-[max(0.75rem,env(safe-area-inset-top))] sm:top-4 inset-x-0 z-50 px-2.5 sm:px-6 pointer-events-none">
        <div className="floating-nav-pill pointer-events-auto max-w-[1180px] mx-auto px-3 sm:px-6 py-2 sm:py-2.5 flex items-center justify-between gap-2 sm:gap-4 xl:gap-8">
          {/* Zone 1: Single-line Brand Wordmark (3 clicks opens Management Desk) */}
          <a
            href="#"
            onClick={handleLogoTripleClick}
            className="font-serif-display text-[13px] sm:text-xl tracking-[0.04em] text-[var(--text)] no-underline whitespace-nowrap truncate min-w-0 shrink cursor-pointer select-none"
          >
            STEPHAN EICHER
          </a>

          {/* Zone 2: Clean Single-Line Nav Links */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-4 xl:gap-6 text-[0.84rem] font-medium text-[var(--muted)]"
          >
            <a
              href="#bio"
              className="hover:text-[var(--gold)] transition-colors whitespace-nowrap shrink-0 no-underline"
            >
              {ui.navBio}
            </a>
            <a
              href="#gallery"
              className="hover:text-[var(--gold)] transition-colors whitespace-nowrap shrink-0 no-underline"
            >
              {ui.navGallery}
            </a>
            <a
              href="#music"
              className="hover:text-[var(--gold)] transition-colors whitespace-nowrap shrink-0 no-underline"
            >
              {ui.navMusic}
            </a>
            <a
              href="#tour"
              className="hover:text-[var(--gold)] transition-colors whitespace-nowrap shrink-0 no-underline"
            >
              {ui.navTour}
            </a>
            <button
              type="button"
              onClick={onOpenVolunteerPage}
              className="hover:text-[var(--gold)] transition-colors whitespace-nowrap shrink-0 bg-transparent border-0 p-0 text-[var(--muted)] font-medium text-[0.84rem] cursor-pointer"
            >
              {ui.navVolunteer}
            </button>
          </nav>

          {/* Zone 3: Install + Push Alerts + Language Globe + Theme Toggle + Primary Action */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5">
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
            </div>

            <div ref={langMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setLangMenuOpen((o) => !o)}
                aria-label="Select language"
                className="lang-toggle-ring relative w-9 h-9 rounded-full border border-[var(--line)] bg-[var(--bg-card)] flex items-center justify-center cursor-pointer text-[var(--gold)] hover:border-[var(--gold)] transition-colors"
              >
                <Globe className="w-4 h-4" />
              </button>

              {langMenuOpen && (
                <div className="absolute right-0 top-full mt-2.5 w-44 rounded-2xl bg-[var(--bg-card)] border border-[var(--line)] shadow-2xl p-1.5 z-50">
                  {SUPPORTED_LANGUAGES.map((l) => {
                    const active = l.code === lang;
                    return (
                      <button
                        key={l.code}
                        type="button"
                        onClick={() => {
                          setLangMenuOpen(false);
                          if (l.code !== lang) onSelectLang(l.code);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs cursor-pointer border-0 transition-colors ${
                          active
                            ? 'bg-[var(--gold)] text-[#0a0a0c] font-semibold'
                            : 'bg-transparent text-[var(--text)] hover:bg-[var(--bg-alt)]'
                        }`}
                      >
                        <span>
                          {l.flag} {l.native}
                        </span>
                        <span className="font-mono-num opacity-75">{l.short}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="w-9 h-9 rounded-full border border-[var(--line)] bg-[var(--bg-card)] flex items-center justify-center cursor-pointer text-[var(--text)] hover:border-[var(--gold)] hover:text-[var(--gold)] transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => (currentUser ? onEnterDashboard() : onOpenAuth('login'))}
              className="px-3 sm:px-4 min-h-[36px] py-1.5 sm:py-2 rounded-full bg-[var(--gold)] text-[#0a0a0c] hover:bg-[var(--gold-soft)] hover:text-white font-semibold text-[11px] sm:text-xs tracking-[0.03em] border-0 cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              {currentUser ? ui.memberAreaCta : ui.loginCta}
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((o) => !o)}
              aria-label="Toggle menu"
              aria-expanded={mobileMenuOpen}
              className="lg:hidden w-9 h-9 rounded-full border border-[var(--line)] bg-[var(--bg-card)] flex items-center justify-center text-[var(--text)] cursor-pointer shrink-0"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer under Floating Header */}
        {mobileMenuOpen && (
          <div className="lg:hidden pointer-events-auto max-w-[1180px] mx-auto mt-2 rounded-2xl bg-[var(--bg-card)]/98 backdrop-blur-xl border border-[var(--line)] p-3 flex flex-col gap-1 shadow-2xl max-h-[calc(100dvh-5.5rem)] overflow-y-auto overscroll-contain">
            <a
              href="#bio"
              onClick={() => setMobileMenuOpen(false)}
              className="min-h-[44px] flex items-center px-3.5 py-2.5 rounded-xl text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-alt)] no-underline"
            >
              {ui.navBio}
            </a>
            <a
              href="#gallery"
              onClick={() => setMobileMenuOpen(false)}
              className="min-h-[44px] flex items-center px-3.5 py-2.5 rounded-xl text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-alt)] no-underline"
            >
              {ui.navGallery}
            </a>
            <a
              href="#music"
              onClick={() => setMobileMenuOpen(false)}
              className="min-h-[44px] flex items-center px-3.5 py-2.5 rounded-xl text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-alt)] no-underline"
            >
              {ui.navMusic}
            </a>
            <a
              href="#tour"
              onClick={() => setMobileMenuOpen(false)}
              className="min-h-[44px] flex items-center px-3.5 py-2.5 rounded-xl text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-alt)] no-underline"
            >
              {ui.navTour}
            </a>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenVolunteerPage();
              }}
              className="min-h-[44px] flex items-center px-3.5 py-2.5 rounded-xl text-sm text-left text-[var(--gold)] font-semibold hover:bg-[var(--bg-alt)] bg-transparent border-0 cursor-pointer"
            >
              {ui.navVolunteer}
            </button>
            <a
              href="#contact"
              onClick={() => setMobileMenuOpen(false)}
              className="min-h-[44px] flex items-center px-3.5 py-2.5 rounded-xl text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-alt)] no-underline"
            >
              {ui.navContact}
            </a>
            <div className="sm:hidden mt-2 pt-3 border-t border-[var(--line)] flex flex-wrap items-center gap-2 px-1">
              <PWAInstallButton lang={lang} variant="header" />
              {onTogglePush && (
                <PushAlertToggle
                  lang={lang}
                  isSubscribed={pushSubscribed}
                  busy={pushBusy}
                  onToggle={onTogglePush}
                />
              )}
            </div>
          </div>
        )}
      </header>

      {/* Animated Multi-Image Parallax 3D Hero Showcase */}
      <header
        ref={heroRef}
        className="relative min-h-[92vh] lg:min-h-screen flex items-center pt-28 pb-24 px-[5%] overflow-hidden bg-[#0a0a0c] text-[#f5f2ed]"
      >
        <motion.div
          aria-hidden="true"
          style={prefersReduced ? undefined : { y: bgParallaxY }}
          className="absolute inset-0 -top-12 -bottom-12 opacity-60"
        >
          <AnimatePresence mode="sync">
            <motion.img
              key={activeHeroBg}
              src={activeHeroBg}
              alt=""
              referrerPolicy="no-referrer"
              initial={prefersReduced ? { opacity: 0.6 } : { opacity: 0, scale: 1.07 }}
              animate={prefersReduced ? { opacity: 0.6 } : { opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.35, ease: 'easeInOut' }}
              className="absolute inset-0 w-full h-full object-cover object-[50%_18%]"
            />
          </AnimatePresence>
        </motion.div>

        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#0a0a0c] via-[#0a0a0c]/70 to-[#0a0a0c]/40"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(ellipse at 70% 35%, rgba(201,168,124,0.22) 0%, transparent 58%)',
          }}
        />

        <div className="relative z-10 max-w-[1180px] mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <motion.div
            style={prefersReduced ? undefined : { y: contentParallaxY }}
            initial={prefersReduced ? undefined : { opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.65, ease: 'easeOut' }}
            className="lg:col-span-7 flex flex-col justify-center"
          >
            <h1
              className="font-serif-display font-normal text-[#f5f2ed] tracking-[-0.03em] leading-[0.9] mb-4"
              style={{ fontSize: 'clamp(3.2rem, 7.5vw, 6.4rem)', textWrap: 'balance' }}
            >
              {cms.heroTitle || 'Stephan Eicher'}
            </h1>

            <div className="font-serif-display italic text-[#c9a87c] text-xl sm:text-2xl mb-5">
              {cms.heroRole || ui.heroRole}
            </div>

            <p className="max-w-[580px] text-[#d0ccc5] font-light text-base sm:text-lg leading-relaxed mb-8">
              {cms.heroLead || ui.heroLead}
            </p>

            {/* Hero Primary CTAs: Reserve + Volunteer (replaces Live Concierge button) */}
            <div className="flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={() => {
                  const target = document.getElementById('tour');
                  target?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="px-6 py-3 rounded-full bg-[#c9a87c] text-[#0a0a0c] hover:bg-[#e0c9a8] font-semibold text-sm inline-flex items-center gap-2 border-0 cursor-pointer transition-colors whitespace-nowrap"
              >
                <span>{ui.heroReserveCta}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onOpenVolunteerPage}
                className="px-5 py-3 rounded-full bg-white/10 backdrop-blur-md border border-white/25 text-[#f5f2ed] hover:border-[#2ed47a] hover:text-[#2ed47a] text-sm font-medium inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
              >
                <HeartHandshake className="w-4 h-4 text-[#2ed47a]" />
                <span>{ui.heroVolunteerCta}</span>
              </button>
            </div>

            {/* Interactive Backdrop Switcher Dots */}
            <div className="mt-8 flex items-center gap-2">
              {HERO_BACKDROPS.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  aria-label={`Stage scene ${idx + 1}`}
                  onClick={() => {
                    playTapHarmonic(1, idx, muted);
                    setHeroIdx(idx);
                  }}
                  className={`h-1.5 rounded-full border-0 cursor-pointer transition-all ${
                    heroIdx === idx
                      ? 'w-7 bg-[#c9a87c]'
                      : 'w-2 bg-white/30 hover:bg-white/60'
                  }`}
                />
              ))}
            </div>
          </motion.div>

          {/* Parallax 3D Portrait Card */}
          <motion.div
            style={prefersReduced ? undefined : { y: portraitParallaxY, perspective: 1100 }}
            whileHover={prefersReduced ? undefined : { rotateY: -6, rotateX: 4, scale: 1.02 }}
            transition={{ type: 'spring', stiffness: 200, damping: 20 }}
            className="lg:col-span-5 flex items-stretch"
          >
            <div className="w-full min-h-[340px] lg:h-full rounded-2xl overflow-hidden border border-[#c9a87c]/35 shadow-[0_30px_70px_rgba(0,0,0,0.65)] relative bg-[#15151b]">
              <img
                src={heroPortraitSrc}
                alt="Stephan Eicher stage showcase"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-top transition-all duration-700"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
              <div className="absolute inset-x-0 bottom-0 p-6">
                <div className="text-xs text-[#e0c9a8] tracking-[0.06em] uppercase">
                  {cms.heroPortraitBadge || 'Montreux · Bern · Paris'}
                </div>
                <div className="font-serif-display text-xl text-white mt-1">
                  {cms.heroPortraitCaption || 'Grand Prix Suisse de Musique'}
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </header>

      {/* Polished Interactive Floating Welcome Deposit Join Banner */}
      <AnimatePresence>
        {!currentUser && promoVisible && (
          <motion.aside
            aria-label="Welcome deposit promotion"
            onMouseEnter={() => setPromoPaused(true)}
            onMouseLeave={() => setPromoPaused(false)}
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 28, rotateX: 10 }}
            animate={
              prefersReduced
                ? { opacity: 1 }
                : {
                    opacity: 1,
                    y: 0,
                    rotateX: 0,
                    transition: { duration: 0.45, ease: 'easeOut' },
                  }
            }
            exit={{ opacity: 0, y: 24, scale: 0.94, transition: { duration: 0.3 } }}
            style={{ perspective: 900 }}
            className="fixed left-4 sm:left-6 bottom-4 sm:bottom-6 z-[310] w-[min(92vw,380px)] rounded-3xl border border-[#c9a87c]/60 bg-[#101015]/95 text-[#f5f2ed] backdrop-blur-2xl p-4 sm:p-5 shadow-[0_26px_64px_rgba(0,0,0,0.65)] overflow-hidden"
          >
            {/* Subtle top champagne gradient line */}
            <div
              aria-hidden="true"
              className="absolute top-0 inset-x-0 h-[2px] bg-gradient-to-r from-[#c9a87c] via-[#f5d79b] to-[#2ed47a]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-14 -right-14 w-36 h-36 rounded-full opacity-25 blur-2xl"
              style={{ background: 'radial-gradient(circle, #c9a87c, transparent 70%)' }}
            />

            <button
              type="button"
              onClick={() => setPromoVisible(false)}
              aria-label="Dismiss promotion"
              className="absolute top-3 right-3 w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-[#d0ccc5] flex items-center justify-center border-0 cursor-pointer transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>

            <div className="relative flex items-start gap-3.5 pr-6">
              <div
                className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 text-[#0a0a0c] shadow-[0_8px_22px_rgba(201,168,124,0.4)]"
                style={{ background: 'linear-gradient(135deg, #c9a87c, #f5d79b)' }}
              >
                <Gift className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="inline-flex items-center gap-1.5 text-[10px] font-mono-num uppercase tracking-[0.14em] text-[#2ed47a] font-semibold mb-1">
                  <Sparkles className="w-3 h-3" />
                  <span>{fr ? 'Cercle Officiel 2026–2027' : 'Official Member Circle'}</span>
                </div>
                <div className="font-serif-display text-lg text-[#f5f2ed] leading-snug">
                  {ui.promoBadgeTitle}
                </div>
                <p className="text-[11.5px] text-[#c7c2ba] mt-1 leading-relaxed">
                  {ui.promoBadgeSub}
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPromoVisible(false);
                      onOpenAuth('register');
                    }}
                    className="px-4 py-2 rounded-full bg-gradient-to-r from-[#2ed47a] to-[#5ef09f] text-[#0a0a0c] hover:opacity-95 font-semibold text-xs border-0 cursor-pointer inline-flex items-center gap-1.5 shadow-[0_8px_20px_rgba(46,212,122,0.28)] transition-opacity"
                  >
                    <span>{ui.promoBadgeCta}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPromoVisible(false);
                      onOpenAuth('login');
                    }}
                    className="px-3 py-2 rounded-full bg-white/8 hover:bg-white/15 border border-white/15 text-[#f5f2ed] text-[11px] font-medium cursor-pointer transition-colors"
                  >
                    {ui.loginCta}
                  </button>
                </div>
              </div>
            </div>

            {/* Subtle Auto-Dismiss Progress Track (Paused on Hover) */}
            {!prefersReduced && !promoPaused && (
              <motion.div
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: 8.5, ease: 'linear' }}
                style={{ originX: 0 }}
                className="absolute bottom-0 inset-x-0 h-[3px] bg-gradient-to-r from-[#2ed47a] via-[#c9a87c] to-[#f5d79b]"
              />
            )}
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Animated Key Highlights Band */}
      <section className="relative border-y border-[var(--line)] bg-[var(--bg-alt)] overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none opacity-45"
          style={{
            background:
              'radial-gradient(circle at 12% 50%, rgba(201,168,124,0.16), transparent 40%), radial-gradient(circle at 86% 50%, rgba(46,212,122,0.12), transparent 42%)',
          }}
        />
        <div className="relative max-w-[1180px] mx-auto px-[5%] py-10 sm:py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              key: 'welcome',
              value: config.welcomeBonusAmount,
              formatter: (v: number) => `+${formatMoney(v, currency, false)}`,
              label: ui.welcomeBannerTitle,
              accent: 'var(--gold)',
              barClass: 'from-[#c9a87c] to-[#ffd86b]',
              Icon: Gift,
            },
            {
              key: 'cap',
              value: config.dailyClickerMax,
              formatter: (v: number) => formatMoney(v, currency, false),
              label: fr ? 'Plafond quotidien du jeu' : 'Daily Clicker Cap',
              accent: 'var(--text)',
              barClass: 'from-[#06b6d4] to-[#c9a87c]',
              Icon: Sparkles,
            },
            {
              key: 'volunteers',
              value: communityImpact.activeVolunteers,
              formatter: (v: number) => `${Math.round(v)}+`,
              label: fr ? 'Bénévoles actifs de la communauté' : 'Active Community Volunteers',
              accent: 'var(--accent-green)',
              barClass: 'from-[#2ed47a] to-[#06b6d4]',
              Icon: HeartHandshake,
            },
            {
              key: 'dates',
              value: activeTourDates.length,
              formatter: (v: number) => String(Math.round(v)),
              label: fr ? 'Dates de tournée 2026–2027' : '2026–2027 Tour Dates',
              accent: 'var(--gold)',
              barClass: 'from-[#a855f7] to-[#c9a87c]',
              Icon: Calendar,
            },
          ].map((stat, idx) => {
            const StatIcon = stat.Icon;
            return (
              <motion.div
                key={stat.key}
                initial={prefersReduced ? undefined : { opacity: 0, y: 24, scale: 0.96 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{
                  duration: 0.55,
                  delay: idx * 0.08,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="stat-showcase-card liquid-glass rounded-2xl p-6 flex flex-col justify-between gap-4 border border-[var(--line)] hover:border-[var(--gold)]/55"
              >
                <div className="flex items-center justify-between gap-3">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center border border-[var(--line)] bg-[var(--bg-card)]/80"
                    style={{ color: stat.accent }}
                  >
                    <StatIcon className="w-4.5 h-4.5" />
                  </div>
                  <span
                    className="w-2 h-2 rounded-full opacity-80"
                    style={{ backgroundColor: stat.accent }}
                  />
                </div>
                <div>
                  <div
                    className="font-mono-num text-3xl sm:text-[2.1rem] font-semibold tracking-tight leading-none"
                    style={{ color: stat.accent }}
                  >
                    <AnimatedNumber
                      value={stat.value}
                      durationMs={1250 + idx * 140}
                      formatter={stat.formatter}
                    />
                  </div>
                  <div className="text-xs sm:text-[13px] text-[var(--muted)] mt-2.5 leading-snug">
                    {stat.label}
                  </div>
                </div>
                <div className="h-[2px] w-full rounded-full bg-[var(--line)] overflow-hidden">
                  <div
                    className={`stat-accent-bar h-full w-full bg-gradient-to-r ${stat.barClass}`}
                    style={{ animationDelay: `${idx * 0.45}s` }}
                  />
                </div>
              </motion.div>
            );
          })}
        </div>

        {/* Dedicated Flagship Join Membership Banner (Visible to Guests) */}
        {!currentUser && (
          <div className="relative max-w-[1180px] mx-auto px-[5%] pb-10">
            <motion.div
              initial={prefersReduced ? false : { opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.5 }}
              className="relative liquid-glass rounded-3xl border border-[var(--gold)]/45 p-6 sm:p-8 overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.28)]"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -top-24 -right-16 w-64 h-64 rounded-full opacity-25 blur-3xl"
                style={{ background: 'radial-gradient(circle, #c9a87c, transparent 70%)' }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-24 -left-16 w-64 h-64 rounded-full opacity-20 blur-3xl"
                style={{ background: 'radial-gradient(circle, #2ed47a, transparent 70%)' }}
              />

              <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
                <div className="space-y-3 max-w-[680px]">
                  <div className="inline-flex items-center gap-2 text-[11px] font-mono-num uppercase tracking-[0.14em] text-[var(--accent-green)] font-semibold">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {fr
                        ? `Offre d’entrée Cercle · +€${config.welcomeBonusAmount} crédités`
                        : `Member Circle Welcome · +€${config.welcomeBonusAmount} Welcome Deposit`}
                    </span>
                  </div>
                  <h2 className="font-serif-display text-2xl sm:text-3xl text-[var(--text)] leading-tight">
                    {ui.welcomeBannerTitle}
                  </h2>
                  <p className="text-sm text-[var(--muted)] font-light leading-relaxed">
                    {ui.promoBadgeSub}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs text-[var(--text)]/90">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent-green)]" />
                      <span>
                        {fr
                          ? `+€${config.welcomeBonusAmount} dès validation`
                          : `+€${config.welcomeBonusAmount} on approval`}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--gold)]" />
                      <span>
                        {fr
                          ? `Jusqu’à €${config.dailyClickerMax.toLocaleString('en-US')}/jour en jeu & check-in`
                          : `Up to €${config.dailyClickerMax.toLocaleString('en-US')}/day Stage Rewards`}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#06b6d4]" />
                      <span>
                        {fr ? 'Billets, reçus & pass 3D vérifiés' : 'Verified Tickets & 3D Passes'}
                      </span>
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register')}
                    className="px-6 py-3.5 rounded-full bg-gradient-to-r from-[var(--gold)] to-[#f0d29c] text-[#0a0a0c] font-semibold text-xs sm:text-sm inline-flex items-center gap-2 border-0 cursor-pointer shadow-[0_12px_28px_rgba(201,168,124,0.3)] hover:opacity-95 whitespace-nowrap"
                  >
                    <Gift className="w-4 h-4" />
                    <span>{ui.promoBadgeCta}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('login')}
                    className="px-5 py-3.5 rounded-full border border-[var(--line)] bg-[var(--bg-card)] text-[var(--text)] hover:border-[var(--gold)] text-xs sm:text-sm font-medium cursor-pointer transition-colors whitespace-nowrap"
                  >
                    {ui.loginCta}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </section>

      {/* 3D Floating Dynamic Gallery Carousel */}
      <motion.section
        id="gallery"
        initial={prefersReduced ? undefined : { opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ duration: 0.55 }}
        className="py-20 sm:py-24 px-[5%] max-w-[1180px] mx-auto"
      >
        <div className="mb-10 max-w-[680px]">
          <h2
            className="font-serif-display font-normal text-[var(--text)] mb-3"
            style={{ fontSize: 'clamp(2.1rem, 4vw, 3.2rem)' }}
          >
            {cms.galleryHeading || ui.galleryHeading}
          </h2>
          <p className="text-[var(--muted)] font-light leading-relaxed">
            {cms.galleryLead || ui.galleryLead}
          </p>
        </div>

        <Gallery3DCarousel items={resolvedGallery} lang={lang} />
      </motion.section>

      {/* Biography Section */}
      <motion.section
        id="bio"
        initial={prefersReduced ? undefined : { opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.55 }}
        className="py-20 sm:py-24 px-[5%] max-w-[1100px] mx-auto border-t border-[var(--line)]"
      >
        <h2
          className="font-serif-display font-normal text-[var(--text)] mb-5"
          style={{ fontSize: 'clamp(2.1rem, 4.2vw, 3.2rem)' }}
        >
          {cms.bioHeading || ui.bioHeading}
        </h2>
        <p className="text-lg sm:text-xl text-[var(--muted)] mb-10 max-w-[720px] leading-relaxed font-light">
          {cms.bioLead || ui.bioLead}
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
          <div>
            <h3 className="font-serif-display text-2xl text-[var(--gold)] mb-3">
              {cms.bioOriginsTitle || ui.bioOriginsTitle}
            </h3>
            <p className="text-[var(--text)]/85 font-light leading-[1.75]">
              {cms.bioOriginsBody || ui.bioOriginsBody}
            </p>
          </div>
          <div>
            <h3 className="font-serif-display text-2xl text-[var(--gold)] mb-3">
              {cms.bioTodayTitle || ui.bioTodayTitle}
            </h3>
            <p className="text-[var(--text)]/85 font-light leading-[1.75]">
              {cms.bioTodayBody || ui.bioTodayBody}
            </p>
          </div>
        </div>
      </motion.section>

      {/* Music Life & Discography */}
      <motion.section
        id="music"
        initial={prefersReduced ? undefined : { opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ duration: 0.55 }}
        className="py-20 sm:py-24 px-[5%] max-w-[1180px] mx-auto border-t border-[var(--line)]"
      >
        <div className="mb-10 max-w-[680px]">
          <h2
            className="font-serif-display font-normal text-[var(--text)] mb-3"
            style={{ fontSize: 'clamp(2.1rem, 4vw, 3.2rem)' }}
          >
            {ui.musicHeading}
          </h2>
          <p className="text-[var(--muted)] font-light">{ui.musicLead}</p>
        </div>

        <SoundcheckVinylPlayer
          items={DISCOGRAPHY}
          activeIndex={activeTrackIdx}
          isPlaying={isVinylPlaying}
          lang={lang}
          globalMuted={muted}
          onSelectTrack={(idx) => {
            setActiveTrackIdx(idx);
            setIsVinylPlaying(true);
          }}
          onPlayingChange={setIsVinylPlaying}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {DISCOGRAPHY.map((item, idx) => {
            const active = activeTrackIdx === idx && isVinylPlaying && !muted;
            const note =
              lang === 'de' ? item.noteDe : lang === 'fr' ? item.noteFr : item.noteEn;
            return (
              <motion.div
                key={item.title}
                initial={prefersReduced ? undefined : { opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.35, delay: idx * 0.04 }}
                whileHover={prefersReduced ? undefined : { y: -5, scale: 1.01 }}
                className={`bg-[var(--bg-card)] border rounded-2xl p-6 flex flex-col justify-between gap-4 transition-colors ${
                  active
                    ? 'border-[var(--gold)] shadow-[0_14px_34px_rgba(201,168,124,0.16)]'
                    : 'border-[var(--line)] hover:border-[var(--gold)]/60'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between text-xs text-[var(--muted)] mb-2">
                    <span className="font-mono-num text-[var(--gold)] font-semibold">
                      {item.year}
                    </span>
                    <span>{item.language}</span>
                  </div>
                  <h3 className="font-serif-display text-xl text-[var(--text)] mb-2">
                    {item.title}
                  </h3>
                  <p className="text-sm text-[var(--muted)] font-light leading-relaxed">{note}</p>
                </div>

                <button
                  type="button"
                  onClick={() => handleSelectAlbum(idx)}
                  className="inline-flex items-center gap-2 text-xs text-[var(--gold)] hover:opacity-80 transition-opacity cursor-pointer bg-transparent border-0 border-t border-[var(--line)] pt-3 w-full text-left"
                >
                  {active ? (
                    <Pause className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {active
                      ? fr
                        ? 'En lecture · Mettre en pause'
                        : 'Playing vinyl loop · Pause'
                      : fr
                        ? 'Écouter l’ambiance vinyle'
                        : 'Play soundcheck loop'}
                  </span>
                </button>
              </motion.div>
            );
          })}
        </div>
      </motion.section>

      {/* Volunteer & Charity Invitation Callout Card */}
      <motion.section
        ref={volunteerCardRef}
        initial={prefersReduced ? undefined : { opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.55 }}
        className="py-12 px-[5%] max-w-[1180px] mx-auto"
      >
        <div className="liquid-glass rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch hover:border-[var(--gold)]/45 transition-colors">
          <div className="lg:col-span-5 min-h-[260px] relative overflow-hidden">
            <motion.img
              style={prefersReduced ? undefined : { y: volImageParallaxY, scale: 1.12 }}
              src={resolveMediaUrl(siteMedia?.charitySpotlight || siteMedia?.volunteerBanner || 'volunteerGala')}
              alt="Stephan Eicher charity benefit evening"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-[50%_18%]"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
          </div>
          <div className="lg:col-span-7 p-7 sm:p-10 flex flex-col justify-center gap-4">
            <div className="text-xs uppercase tracking-[0.14em] text-[var(--accent-green)] font-semibold">
              {cms.volunteerEyebrow || (fr ? 'Action Caritative & Scène' : 'Stage Impact & Charity Partners')}
            </div>
            <h2 className="font-serif-display text-2xl sm:text-3xl text-[var(--text)]">
              {cms.volunteerHeading ||
                (fr
                  ? 'Rejoignez l’équipe Bénévole des Tournées & Galas'
                  : 'Volunteer on Tour, Support Charities & Earn Exclusive Passes')}
            </h2>
            <p className="text-sm text-[var(--muted)] font-light leading-relaxed">
              {cms.volunteerLead ||
                (fr
                  ? 'Choisissez un programme solidaire, accumulez plusieurs missions et recevez à chaque participation des points, du merchandising officiel, un accès backstage et des pass événements.'
                  : 'Choose a charity volunteer tier or custom pledge range, volunteer multiple times, and unlock collector merch, backstage soundchecks, and Meet & Greet passes after every mission.')}
            </p>
            <div>
              <button
                type="button"
                onClick={onOpenVolunteerPage}
                className="px-6 py-3 rounded-full bg-[var(--accent-green)] text-[#0a0a0c] hover:opacity-90 font-semibold text-xs border-0 cursor-pointer inline-flex items-center gap-2 transition-opacity"
              >
                <HeartHandshake className="w-4 h-4" />
                <span>{fr ? 'Explorer les missions Bénévoles' : 'Explore Volunteer Programs'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </motion.section>

      {/* Tour & Meet & Greet Reservations */}
      <motion.section
        id="tour"
        initial={prefersReduced ? undefined : { opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ duration: 0.55 }}
        className="py-20 sm:py-24 px-[5%] max-w-[1180px] mx-auto border-t border-[var(--line)]"
      >
        <div className="mb-10 max-w-[680px]">
          <h2
            className="font-serif-display font-normal text-[var(--text)] mb-3"
            style={{ fontSize: 'clamp(2.1rem, 4vw, 3.2rem)' }}
          >
            {cms.tourHeading || ui.tourHeading}
          </h2>
          <p className="text-[var(--muted)] font-light">{cms.tourLead || ui.tourLead}</p>
        </div>

        <TourRouteMapCard
          tourDates={activeTourDates}
          selectedId={selectedTourId}
          currency={currency}
          lang={lang}
          onSelectStop={setSelectedTourId}
          onReserve={onSelectTourDate}
        />

        <div className="space-y-3.5">
          {activeTourDates.map((t, idx) => {
            const highlighted = t.id === selectedTourId;
            return (
              <motion.div
                key={t.id}
                initial={prefersReduced ? undefined : { opacity: 0, x: -14 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.35, delay: idx * 0.06 }}
                whileHover={prefersReduced ? undefined : { x: 4 }}
                onClick={() => setSelectedTourId(t.id)}
                className={`bg-[var(--bg-card)] border rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 cursor-pointer transition-colors ${
                  highlighted
                    ? 'border-[var(--gold)]/75 shadow-[0_12px_32px_rgba(201,168,124,0.12)]'
                    : 'border-[var(--line)] hover:border-[var(--gold)]/60'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-7">
                  <span className="font-mono-num text-sm text-[var(--gold)] min-w-[110px]">
                    {t.date}
                  </span>
                  <div>
                    <strong className="font-serif-display text-lg text-[var(--text)] block leading-snug">
                      {t.venue}
                    </strong>
                    <span className="text-xs text-[var(--muted)]">
                      {t.tier} · {t.city}, {t.country} ·{' '}
                      <span className="font-mono-num">
                        {formatMoney(t.priceEur, currency, false)}
                      </span>
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectTourDate(t);
                  }}
                  className="px-5 py-2.5 rounded-full bg-[var(--gold)] text-[#0a0a0c] hover:bg-[var(--gold-soft)] hover:text-white font-semibold text-xs cursor-pointer border-0 transition-colors whitespace-nowrap shrink-0"
                >
                  {ui.reserveBtn}
                </button>
              </motion.div>
            );
          })}
        </div>
      </motion.section>

      {/* Verified Member & Volunteer Stories */}
      <motion.section
        initial={prefersReduced ? undefined : { opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.15 }}
        transition={{ duration: 0.55 }}
        className="py-16 sm:py-20 px-[5%] max-w-[1180px] mx-auto border-t border-[var(--line)]"
      >
        <div className="mb-10 max-w-[660px]">
          <div className="text-[11px] font-mono-num uppercase tracking-[0.14em] text-[var(--gold)] mb-2">
            {fr ? 'Voix du Cercle & Bénévoles' : 'Verified Member & Volunteer Voices'}
          </div>
          <h2
            className="font-serif-display font-normal text-[var(--text)] mb-3"
            style={{ fontSize: 'clamp(1.9rem, 3.6vw, 2.8rem)' }}
          >
            {fr ? 'Des rencontres qui restent en mémoire' : 'Stories from the Road & Backstage'}
          </h2>
          <p className="text-sm text-[var(--muted)] font-light leading-relaxed">
            {fr
              ? 'Découvrez les retours des membres et bénévoles qui accompagnent chaque étape entre la France et la Suisse.'
              : 'Highlights from dedicated fans and verified volunteers who help bring every evening between France and Switzerland to life.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {COMMUNITY_STORIES.map((story, idx) => (
            <motion.article
              key={story.id}
              initial={prefersReduced ? undefined : { opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.45, delay: idx * 0.08 }}
              whileHover={prefersReduced ? undefined : { y: -5 }}
              className="stat-showcase-card liquid-glass rounded-3xl p-6 border border-[var(--line)] hover:border-[var(--gold)]/55 flex flex-col justify-between gap-5"
            >
              <div className="flex items-center gap-3.5">
                <div
                  className="relative w-12 h-12 rounded-full flex items-center justify-center font-serif-display text-base font-semibold text-[#0a0a0c] shrink-0"
                  style={{
                    background: `linear-gradient(135deg, ${story.accent}, #f5f2ed)`,
                    boxShadow: `0 0 0 2px var(--bg-card), 0 0 0 3.5px ${story.accent}`,
                  }}
                >
                  {story.initials}
                  <span
                    className="absolute -bottom-0.5 -right-0.5 w-4.5 h-4.5 rounded-full bg-[var(--bg-card)] flex items-center justify-center"
                    aria-label="Verified member"
                  >
                    <BadgeCheck className="w-4 h-4 text-[var(--accent-green)]" />
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="font-serif-display text-lg text-[var(--text)] leading-tight truncate">
                    {story.name}
                  </div>
                  <div className="text-xs text-[var(--muted)] flex items-center gap-1 mt-0.5">
                    <MapPin className="w-3 h-3 text-[var(--gold)] shrink-0" />
                    <span className="truncate">{story.city}</span>
                  </div>
                </div>
              </div>

              <p className="text-sm text-[var(--text)]/85 font-light leading-relaxed italic">
                “{fr ? story.quoteFr : story.quoteEn}”
              </p>

              <div className="pt-3 border-t border-[var(--line)] flex items-center justify-between text-[11px] font-mono-num">
                <span style={{ color: story.accent }} className="font-semibold">
                  {story.tier}
                </span>
                <span className="text-[var(--muted)]">{story.missions}</span>
              </div>
            </motion.article>
          ))}
        </div>
      </motion.section>

      {/* Contact / Management & Booking */}
      <motion.section
        id="contact"
        initial={prefersReduced ? undefined : { opacity: 0, y: 24 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, amount: 0.12 }}
        transition={{ duration: 0.55 }}
        className="py-20 sm:py-24 px-[5%] max-w-[1180px] mx-auto border-t border-[var(--line)]"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 space-y-6">
            <div>
              <h2
                className="font-serif-display font-normal text-[var(--text)] mb-4"
                style={{ fontSize: 'clamp(2.1rem, 4vw, 3.2rem)' }}
              >
                {cms.contactHeading || ui.contactHeading}
              </h2>
              <p className="text-[var(--muted)] font-light leading-relaxed">
                {cms.contactLead || ui.contactLead}
              </p>
            </div>

            <div className="bg-[var(--bg-card)] border border-[var(--line)] p-6 sm:p-7 rounded-2xl space-y-5">
              <div>
                <strong className="text-[var(--text)] block text-sm mb-1">
                  {ui.officialSiteLabel}
                </strong>
                <a
                  href="https://www.stephan-eicher.com"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[var(--gold)] hover:underline text-sm"
                >
                  stephan-eicher.com
                </a>
              </div>

              <div>
                <strong className="text-[var(--text)] block text-sm mb-1">
                  {ui.ticketingLabel}
                </strong>
                <span className="text-sm text-[var(--muted)]">
                  Ticketcorner (Suisse) · Fnac Spectacles &amp; salles locales (France)
                </span>
              </div>

              <div className="pt-1 flex flex-wrap gap-2.5">
                <a
                  href={buildGmailComposeUrl(
                    lang === 'fr'
                      ? 'Demande Tournée & Support — Stephan Eicher'
                      : 'Tour & Support Inquiry — Stephan Eicher',
                    lang === 'fr'
                      ? 'Bonjour,\n\nJe souhaite contacter l’équipe Stephan Eicher.'
                      : 'Hello,\n\nI would like to reach out to the Stephan Eicher team.',
                    publicSupportEmail
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2.5 rounded-full border border-[var(--gold)] text-[var(--gold)] hover:bg-[var(--gold)] hover:text-[#0a0a0c] text-xs font-semibold inline-flex items-center gap-2 no-underline transition-colors"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{publicSupportEmail}</span>
                </a>
                <a
                  href={`tel:${publicSupportPhone.replace(/[^+\d]/g, '')}`}
                  className="px-4 py-2.5 rounded-full border border-[var(--line)] text-[var(--text)] hover:border-[var(--gold)] hover:text-[var(--gold)] text-xs font-medium inline-flex items-center gap-2 no-underline transition-colors"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>{publicSupportPhone}</span>
                </a>
                <a
                  href={buildWhatsAppUrl(
                    fr
                      ? 'Bonjour, je souhaite contacter le support Stephan Eicher.'
                      : 'Hello, I would like to reach the Stephan Eicher support desk.',
                    publicSupportPhone
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2.5 rounded-full border border-[#25D366]/55 bg-[#25D366]/12 text-[#25D366] hover:bg-[#25D366]/20 text-xs font-semibold inline-flex items-center gap-2 no-underline transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </a>
              </div>

              <p className="text-[var(--muted)] text-xs pt-3 border-t border-[var(--line)]">
                {config.tourUpdateNotice}
              </p>
            </div>
          </div>

          <motion.form
            onSubmit={handleContactSubmit}
            whileHover={prefersReduced ? undefined : { y: -2 }}
            className="lg:col-span-7 bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-6 sm:p-8 shadow-[0_20px_50px_rgba(0,0,0,0.18)] space-y-4"
          >
            <div className="font-serif-display text-2xl text-[var(--text)]">
              {fr ? 'Envoyez-nous un message' : 'Send Us a Message'}
            </div>

            {contactError && (
              <div className="px-3.5 py-2.5 rounded-xl text-xs bg-red-500/15 border border-red-500/40 text-red-400">
                {contactError}
              </div>
            )}

            {contactSent && (
              <div className="px-4 py-3 rounded-xl text-xs bg-[var(--accent-green)]/12 border border-[var(--accent-green)]/45 text-[var(--accent-green)]">
                <div className="flex items-center gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    {fr
                      ? 'Merci ! Votre message a bien été transmis directement à notre équipe Management.'
                      : 'Thank you! Your message has been delivered silently to our Management Desk.'}
                  </span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] uppercase tracking-[0.06em] text-[var(--muted)] mb-1.5">
                  {fr ? 'Nom complet' : 'Full Name'}
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder={fr ? 'Votre nom' : 'Your full name'}
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] uppercase tracking-[0.06em] text-[var(--muted)] mb-1.5">
                  Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="your.name@email.com"
                    className="w-full min-h-[44px] pl-10 pr-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-[0.06em] text-[var(--muted)] mb-1.5">
                {fr ? 'Sujet ou Ville de Tournée' : 'Subject or Tour City'}
              </label>
              <div className="relative">
                <MapPin className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  value={contactTopic}
                  onChange={(e) => setContactTopic(e.target.value)}
                  className="w-full min-h-[44px] pl-10 pr-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                >
                  <option value="Olympia, Paris — Booking & VIP">Olympia, Paris — Booking &amp; VIP</option>
                  <option value="Alpilium, St. Rémy de Provence — Récital">Alpilium, St. Rémy de Provence — Récital</option>
                  <option value="Zénith, Lille — Acoustique">Zénith, Lille — Acoustique</option>
                  <option value="Casino Bern — Résidence">Casino Bern — Résidence</option>
                  <option value="Montreux — Salon Privé & Meet">Montreux — Salon Privé &amp; Meet</option>
                  <option value="Press / General Management">Press / General Management</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] uppercase tracking-[0.06em] text-[var(--muted)] mb-1.5">
                {fr ? 'Votre message' : 'Message'}
              </label>
              <textarea
                rows={4}
                value={contactMessage}
                onChange={(e) => setContactMessage(e.target.value)}
                placeholder={
                  fr
                    ? 'Précisez votre demande de rencontre, places ou questions...'
                    : 'Share your concert reservation, meet & greet, or management question...'
                }
                className="w-full p-3.5 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)] resize-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="submit"
                className="min-h-[44px] px-6 py-2.5 rounded-full bg-[var(--gold)] text-[#0a0a0c] hover:bg-[var(--gold-soft)] hover:text-white font-semibold text-xs border-0 cursor-pointer inline-flex items-center gap-2 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{fr ? 'Envoyer la demande' : 'Send Request'}</span>
              </button>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                <a
                  href={buildGmailComposeUrl(
                    `[Stephan Eicher] ${contactTopic}`,
                    `From: ${contactName} (${contactEmail})\n\n${contactMessage}`,
                    publicSupportEmail
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[var(--muted)] hover:text-[var(--gold)] no-underline inline-flex items-center gap-1"
                >
                  <Mail className="w-3.5 h-3.5" />
                  <span>{fr ? 'Gmail →' : 'Gmail →'}</span>
                </a>
                <a
                  href={buildWhatsAppUrl(
                    `[Stephan Eicher · ${contactTopic}]\nFrom: ${contactName || 'Guest'} (${contactEmail || 'N/A'})\n\n${contactMessage || 'Hello, I have an inquiry.'}`,
                    publicSupportPhone
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#25D366] hover:underline no-underline inline-flex items-center gap-1 font-medium"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp →</span>
                </a>
              </div>
            </div>
          </motion.form>
        </div>
      </motion.section>

      {/* Footer with Client Access */}
      <footer className="border-t border-[var(--line)] bg-[var(--bg-alt)]">
        <div className="max-w-[1180px] mx-auto px-[5%] py-14 grid grid-cols-1 md:grid-cols-3 gap-10">
          <div>
            <button
              type="button"
              onClick={handleLogoTripleClick}
              className="font-serif-display text-2xl tracking-[0.04em] text-[var(--text)] mb-2 bg-transparent border-0 p-0 cursor-pointer text-left select-none"
            >
              STEPHAN EICHER
            </button>
            <p className="text-sm text-[var(--muted)] font-light leading-relaxed max-w-[320px]">
              {ui.footerSub}. {ui.footerUnofficial}.
            </p>
          </div>

          <div>
            <div className="text-xs uppercase tracking-[0.12em] text-[var(--gold)] font-semibold mb-3">
              Navigation
            </div>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <a
                href="#bio"
                className="text-[var(--muted)] hover:text-[var(--gold)] no-underline transition-colors"
              >
                {ui.navBio}
              </a>
              <a
                href="#gallery"
                className="text-[var(--muted)] hover:text-[var(--gold)] no-underline transition-colors"
              >
                {ui.navGallery}
              </a>
              <a
                href="#music"
                className="text-[var(--muted)] hover:text-[var(--gold)] no-underline transition-colors"
              >
                {ui.navMusic}
              </a>
              <a
                href="#tour"
                className="text-[var(--muted)] hover:text-[var(--gold)] no-underline transition-colors"
              >
                {ui.navTour}
              </a>
              <button
                type="button"
                onClick={onOpenVolunteerPage}
                className="text-left text-[var(--muted)] hover:text-[var(--gold)] bg-transparent border-0 p-0 text-sm cursor-pointer transition-colors"
              >
                {ui.navVolunteer}
              </button>
              <a
                href="#contact"
                className="text-[var(--muted)] hover:text-[var(--gold)] no-underline transition-colors"
              >
                {ui.navContact}
              </a>
            </div>
          </div>

          <div>
            <div className="text-xs uppercase tracking-[0.12em] text-[var(--gold)] font-semibold mb-3">
              Management &amp; Access
            </div>
            <div className="space-y-2.5 text-sm text-[var(--muted)]">
              <div>
                <a
                  href="https://www.stephan-eicher.com"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[var(--text)] hover:text-[var(--gold)] no-underline"
                >
                  stephan-eicher.com
                </a>
              </div>
              <div>
                <a
                  href={buildManagementMailto(lang, undefined, publicSupportEmail)}
                  className="text-[var(--muted)] hover:text-[var(--gold)] no-underline"
                >
                  {publicSupportEmail}
                </a>
              </div>
              <div>
                <a
                  href={`tel:${publicSupportPhone.replace(/[^+\d]/g, '')}`}
                  className="text-[var(--muted)] hover:text-[var(--gold)] no-underline"
                >
                  {publicSupportPhone}
                </a>
                <span className="mx-2 text-[var(--line)]">·</span>
                <a
                  href={buildWhatsAppUrl(
                    'Hello, I would like assistance regarding Stephan Eicher Tour.',
                    publicSupportPhone
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#25D366] hover:underline no-underline"
                >
                  WhatsApp
                </a>
              </div>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="px-3.5 py-1.5 rounded-full border border-[var(--line)] text-xs text-[var(--muted)] hover:border-[var(--gold)] hover:text-[var(--text)] bg-transparent cursor-pointer transition-colors"
                >
                  {ui.clientAccessLabel}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-[var(--line)] px-[5%] py-5 text-center text-xs text-[var(--muted)]">
          Stephan Eicher · Bern · Montreux · Paris · {new Date().getFullYear()}
        </div>
      </footer>
    </div>
  );
};
