import portraitImg from '../assets/images/stephan_eicher_photo_1.jpg';
import parisGalaImg from '../assets/images/stephan_eicher_photo_2.jpg';
import concertHeroImg from '../assets/images/stephan_eicher_photo_3.jpg';
import {
  DiscographyItem,
  DisplayCurrency,
  Lang,
  PlatformConfig,
  SiteMediaSlots,
  TourDateItem,
} from '../types';
import { CURRENCY_RATES } from './i18n';

export const REF_IMAGES: Record<string, string> = {
  portrait: portraitImg,
  concertHero: concertHeroImg,
  alpineStudio: portraitImg,
  guitarStage: concertHeroImg,
  parisGala: parisGalaImg,
  vinylTurntable: parisGalaImg,
  volunteerGala: parisGalaImg,
  volunteerCrew: concertHeroImg,
  volunteerMerch: portraitImg,
};

export function resolveMediaUrl(keyOrUrl: string): string {
  if (REF_IMAGES[keyOrUrl]) return REF_IMAGES[keyOrUrl];
  if (keyOrUrl.startsWith('https://') || keyOrUrl.startsWith('/')) {
    return keyOrUrl;
  }
  return concertHeroImg;
}

export const HERO_BACKDROPS = [
  concertHeroImg,
  parisGalaImg,
  portraitImg,
];

export const POP_PALETTE = [
  '#FFD86B',
  '#2ED47A',
  '#FF2E63',
  '#06B6D4',
  '#A855F7',
  '#F97316',
];

export const DAILY_MILESTONES = [
  { threshold: 250, bonusEur: 25, labelFr: 'Premier Accord', labelEn: 'First Chord' },
  { threshold: 500, bonusEur: 50, labelFr: 'Rythme d’Engelberg', labelEn: 'Engelberg Tempo' },
  { threshold: 1000, bonusEur: 75, labelFr: 'Élan Montreux', labelEn: 'Montreux Flow' },
  { threshold: 1500, bonusEur: 100, labelFr: 'Virtuose Scénique', labelEn: 'Stage Virtuoso' },
  { threshold: 2000, bonusEur: 150, labelFr: 'Légende Olympia', labelEn: 'Olympia Legend' },
];

export const LANG_KEY = 'se_site_lang_v3';
export const THEME_KEY = 'se_theme_mode';
export const SOUND_KEY = 'se_sounds_enabled';

export const DEFAULT_CONFIG: PlatformConfig = {
  dailyClickerMax: 2000,
  baseTapAmount: 25,
  welcomeBonusAmount: 200,
  requireAdminApproval: true,
  tourUpdateNotice:
    'Toutes les informations de tournée et de bénévolat sont synchronisées en temps réel.',
  minWithdrawalEur: 10000,
  pointsPerEuroRate: 4,
  dailyCheckInEur: 20,
  streak7BonusEur: 50,
  streak7BonusPoints: 150,
  publicSupportEmail: 'martinantoinede@gmail.com',
  publicSupportPhone: '+1 803 346 8175',
  adminNotificationEmail: 'martinantoinede@gmail.com',
  adminWhatsappPhone: '+1 803 346 8175',
  webhookUrl: '',
};

export const MEMBERSHIP_BADGE_META: Record<string, { tier: string; color: string; desc: string }> = {
  'Founding Patron': { tier: 'Founding', color: '#c9a87c', desc: 'Verified early patron on the Stephan Eicher platform.' },
  '7-Day Stage Devotee': { tier: 'Streak I', color: '#2ed47a', desc: 'Completed 7 consecutive daily check-ins without missing a day.' },
  'Alpine Encore Laureate': { tier: 'Streak II', color: '#06b6d4', desc: 'Completed 14 consecutive daily check-ins across two tour cycles.' },
  'Golden Olympia Legend': { tier: 'Streak III', color: '#ffd86b', desc: 'Reached 21+ consecutive daily check-ins as a premier patron.' },
  'Tour Volunteer': { tier: 'Volunteer', color: '#2ed47a', desc: 'Completed an official tour or charity volunteer shift.' },
  'Repeat Volunteer': { tier: 'Ambassador', color: '#a855f7', desc: 'Contributed across multiple charity volunteer missions.' },
  'VIP Patron Volunteer': { tier: 'All-Access', color: '#ffd86b', desc: 'Unlocked Meet & Greet patronage through volunteer support.' },
};

export const VOLUNTEER_TIERS = [
  {
    id: 'first-chord',
    name: 'First Chord',
    emblem: 'Bronze Pin',
    color: '#c9a87c',
    minMissions: 1,
    perk: 'Verified volunteer card & community recognition badge.',
  },
  {
    id: 'stage-companion',
    name: 'Stage Companion',
    emblem: 'Silver Lanyard',
    color: '#94a3b8',
    minMissions: 3,
    perk: 'Early concert reservation window & signed setlist copy.',
  },
  {
    id: 'tour-steward',
    name: 'Tour Steward',
    emblem: 'Emerald Pass',
    color: '#2ed47a',
    minMissions: 5,
    perk: 'Acoustic soundcheck entry & priority merchandise access.',
  },
  {
    id: 'alpine-laureate',
    name: 'Alpine Laureate',
    emblem: 'Gold Key',
    color: '#ffd86b',
    minMissions: 8,
    perk: 'Dedicated backstage hospitality & collector vinyl edition.',
  },
  {
    id: 'olympia-legend',
    name: 'Olympia Circle Legend',
    emblem: 'Platinum Crest',
    color: '#a855f7',
    minMissions: 12,
    perk: 'All-access tour pass & private post-show salon invitation.',
  },
];

export function getVolunteerTier(missions: number) {
  const safeCount = Math.max(0, missions || 0);
  const nextTier = VOLUNTEER_TIERS.find((t) => safeCount < t.minMissions) || null;
  const currentTier = [...VOLUNTEER_TIERS].reverse().find((t) => safeCount >= t.minMissions) || null;
  const progressPct = nextTier
    ? Math.min(100, Math.round((safeCount / Math.max(1, nextTier.minMissions)) * 100))
    : 100;
  return { currentTier, nextTier, progressPct };
}

export const VOLUNTEER_MILESTONES = [
  {
    id: 'soundcheck-host',
    titleEn: 'First Soundcheck',
    titleFr: 'Première Balance',
    descEn: 'Complete your opening volunteer shift at any European tour stop.',
    descFr: 'Réalisez votre première mission bénévole sur une date européenne.',
    targetMissions: 1,
    badgeName: 'Tour Volunteer',
    rewardLabel: '+180 PTS · Pin',
  },
  {
    id: 'repeat-envoy',
    titleEn: 'Multi-City Envoy',
    titleFr: 'Envoyé Multi-Villes',
    descEn: 'Serve across two or more charity missions during the tour season.',
    descFr: 'Participez à au moins deux missions solidaires durant la tournée.',
    targetMissions: 2,
    badgeName: 'Repeat Volunteer',
    rewardLabel: '+250 PTS · Merch',
  },
  {
    id: 'vinyl-champion',
    titleEn: 'Charity Vinyl Champion',
    titleFr: 'Champion Vinyle Solidaire',
    descEn: 'Support five volunteer shifts helping local music & youth charities.',
    descFr: 'Soutenez cinq missions bénévoles en faveur des associations partenaires.',
    targetMissions: 5,
    badgeName: 'Tour Steward',
    rewardLabel: 'Signed Vinyl',
  },
  {
    id: 'gala-patron',
    titleEn: 'Golden Gala Patron',
    titleFr: 'Mécène du Gala d’Or',
    descEn: 'Reach eight missions to unlock backstage hospitality & Meet & Greet.',
    descFr: 'Atteignez huit missions pour débloquer l’accueil backstage & rencontre.',
    targetMissions: 8,
    badgeName: 'VIP Patron Volunteer',
    rewardLabel: 'Backstage Access',
  },
];

export const COMMUNITY_STORIES = [
  {
    id: 'nadia-bern',
    name: 'Nadia Weber',
    initials: 'NW',
    city: 'Bern, Switzerland',
    tier: 'Alpine Laureate',
    accent: '#c9a87c',
    quoteEn:
      'Welcoming guests at Casino Bern during soundcheck felt like joining a warm family. Seeing the charity proceeds turn into youth instruments made every hour unforgettable.',
    quoteFr:
      'Accueillir le public au Casino Bern pendant les balances avait des airs de grande famille. Voir les dons transformés en instruments pour les jeunes était inoubliable.',
    missions: '6 missions served',
  },
  {
    id: 'marc-paris',
    name: 'Marc Laurent',
    initials: 'ML',
    city: 'Paris, France',
    tier: 'Tour Steward',
    accent: '#2ed47a',
    quoteEn:
      'Between the Olympia evening, the live check-in streak, and the vinyl archive perks, this circle actually feels built for real fans who care about the music.',
    quoteFr:
      'Entre la soirée à l’Olympia, la série quotidienne et les éditions vinyles, ce cercle semble vraiment conçu pour les passionnés de musique.',
    missions: '4 missions served',
  },
  {
    id: 'claire-montreux',
    name: 'Claire Morel',
    initials: 'CM',
    city: 'Montreux, Switzerland',
    tier: 'Stage Companion',
    accent: '#06b6d4',
    quoteEn:
      'I volunteered once in Montreux out of curiosity and immediately signed up for Lille. Clear communication from the team and a genuine atmosphere backstage.',
    quoteFr:
      'Je me suis inscrite à Montreux par curiosité et j’ai tout de suite rejoint Lille. Une équipe attentive et une atmosphère sincère en coulisses.',
    missions: '3 missions served',
  },
];

export const DEFAULT_SITE_MEDIA: SiteMediaSlots = {
  heroBanner: 'concertHero',
  heroPortrait: 'portrait',
  volunteerBanner: 'volunteerGala',
  charitySpotlight: 'volunteerCrew',
};

export const DISCOGRAPHY: DiscographyItem[] = [
  {
    year: '1981',
    title: 'Grauzone — Eisbär',
    language: 'Deutsch',
    noteFr: 'Origines techno-punk et cold wave à Berne avec Martin Eicher.',
    noteEn: 'Techno-punk and cold wave origins in Bern with Martin Eicher.',
    noteDe: 'Techno-Punk- und Cold-Wave-Ursprünge in Bern mit Martin Eicher.',
    freq: 220,
  },
  {
    year: '1983',
    title: 'Chansons Bleues',
    language: 'Français / English',
    noteFr: 'Premier album solo intime entre synthés analogiques et guitare.',
    noteEn: 'Intimate solo debut blending analog synths and acoustic guitar.',
    noteDe: 'Intimes Solodebüt zwischen analogen Synths und Gitarre.',
    freq: 233.08,
  },
  {
    year: '1989',
    title: 'My Place',
    language: 'Français / English',
    noteFr: 'Premiers succès francophones et collaboration avec Philippe Djian.',
    noteEn: 'French-language breakthrough and lyric work with Philippe Djian.',
    noteDe: 'Französischsprachiger Durchbruch mit Texten von Philippe Djian.',
    freq: 246.94,
  },
  {
    year: '1991',
    title: 'Engelberg',
    language: 'Multilingue',
    noteFr: 'Enregistré à l’hôtel d’Engelberg · « Déjeuner en paix ».',
    noteEn: 'Recorded inside an Engelberg hotel · featuring “Déjeuner en paix”.',
    noteDe: 'Aufgenommen in Engelberg · inklusive „Déjeuner en paix“.',
    freq: 261.63,
  },
  {
    year: '1993',
    title: 'Carcassonne',
    language: 'Multilingue',
    noteFr: 'Sessions itinérantes et texture acoustique européenne.',
    noteEn: 'Travelling acoustic sessions and intimate European orchestration.',
    noteDe: 'Akustische Sessions mit europäischer Orchestrierung.',
    freq: 293.66,
  },
  {
    year: '2019',
    title: 'Homeless Songs',
    language: 'Français / Deutsch / Italiano',
    noteFr: 'Album acoustique dépouillé façonné entre hôtels et scènes.',
    noteEn: 'Stripped-back acoustic suite shaped by nomadic hotel stays.',
    noteDe: 'Reduziertes Akustik-Album zwischen Hotels und Bühnen.',
    freq: 329.63,
  },
  {
    year: '2022',
    title: 'Ode',
    language: 'Français / Suisse-allemand',
    noteFr: 'Suite contemporaine suivant le Grand Prix Suisse de Musique 2021.',
    noteEn: 'Contemporary cycle following the 2021 Swiss Grand Prix Musik.',
    noteDe: 'Zeitgenössisches Werk nach dem Schweizer Musikpreis 2021.',
    freq: 392.0,
  },
];

export const TOUR_DATES: TourDateItem[] = [
  {
    id: 'paris-olympia',
    date: '2026-12-15',
    venue: 'Olympia, Paris',
    city: 'Paris',
    country: 'France',
    tier: 'Soirée de Gala & Rencontre',
    priceEur: 145,
  },
  {
    id: 'st-remy-alpilium',
    date: '2027-02-19',
    venue: 'Alpilium, St. Rémy de Provence',
    city: 'St. Rémy de Provence',
    country: 'France',
    tier: 'Récital Provençal & Backstage',
    priceEur: 110,
  },
  {
    id: 'lille-zenith',
    date: '2027-02-20',
    venue: 'Zénith, Lille',
    city: 'Lille',
    country: 'France',
    tier: 'Tournée Acoustique',
    priceEur: 95,
  },
  {
    id: 'bern-casino',
    date: '2027-03-14',
    venue: 'Casino Bern, Berne',
    city: 'Bern',
    country: 'Suisse',
    tier: 'Résidence Helvétique',
    priceEur: 120,
  },
  {
    id: 'montreux-salon',
    date: '2027-04-09',
    venue: 'Auditorium Stravinski, Montreux',
    city: 'Montreux',
    country: 'Suisse',
    tier: 'Avant-Scène & Salon Privé',
    priceEur: 185,
  },
];

export function loadSavedLang(fallback: Lang): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved && ['fr', 'en', 'de', 'it', 'es', 'pt'].includes(saved)) {
      return saved as Lang;
    }
  } catch {
    // ignore
  }
  return fallback;
}

export function saveLang(lang: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // ignore
  }
}

export function formatMoney(
  eurAmount: number,
  currency: DisplayCurrency = 'EUR',
  withSpace = true
): string {
  const cfg = CURRENCY_RATES[currency] || CURRENCY_RATES.EUR;
  const converted = Math.round(eurAmount * cfg.rate);
  const formatted = converted.toLocaleString('en-US');
  if (currency === 'USD' || currency === 'GBP') {
    return `${cfg.symbol}${formatted}`;
  }
  return `${formatted}${withSpace ? ' ' : ''}${cfg.symbol}`;
}

let sharedAudioCtx: AudioContext | null = null;
function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}

const PENTATONIC_SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];

export function playAcousticNote(freq = 329.63, muted = false, volume = 0.08): void {
  if (muted) return;
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const oscHarm = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    oscHarm.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    oscHarm.frequency.setValueAtTime(freq * 1.5, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.36);

    osc.connect(gain);
    oscHarm.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    oscHarm.start(now);
    osc.stop(now + 0.4);
    oscHarm.stop(now + 0.4);
  } catch {
    // ignore
  }
}

export function playTapHarmonic(comboLevel = 1, pitchIdx = 0, muted = false): void {
  if (muted) return;
  const idx = (Math.abs(pitchIdx) + Math.max(0, comboLevel - 1)) % PENTATONIC_SCALE.length;
  const baseHz = PENTATONIC_SCALE[idx];
  playAcousticNote(baseHz, false, 0.075);
  if (comboLevel >= 3) {
    window.setTimeout(() => playAcousticNote(baseHz * 1.25, false, 0.045), 36);
  }
}

export function playMissNote(muted = false): void {
  if (muted) return;
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(82, now + 0.14);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  } catch {
    // ignore
  }
}

export function playFeverTrigger(muted = false): void {
  if (muted) return;
  [523.25, 659.25, 783.99, 987.77, 1046.5].forEach((hz, i) => {
    window.setTimeout(() => playAcousticNote(hz, false, 0.065), i * 55);
  });
}

export function playBoosterSurge(muted = false): void {
  if (muted) return;
  [293.66, 440, 587.33, 880].forEach((hz, i) => {
    window.setTimeout(() => playAcousticNote(hz, false, 0.07), i * 48);
  });
}

export function playCardFlipTone(muted = false): void {
  if (muted) return;
  playAcousticNote(440, false, 0.042);
  window.setTimeout(() => playAcousticNote(659.25, false, 0.036), 45);
}

export function playSuccessChime(muted = false): void {
  if (muted) return;
  playAcousticNote(523.25, false);
  window.setTimeout(() => playAcousticNote(659.25, false), 90);
  window.setTimeout(() => playAcousticNote(783.99, false), 180);
}

export function playMilestoneFanfare(muted = false): void {
  if (muted) return;
  [440, 554.37, 659.25, 880].forEach((hz, i) => {
    window.setTimeout(() => playAcousticNote(hz, false), i * 75);
  });
}

export const PUBLIC_SUPPORT_EMAIL = 'martinantoinede@gmail.com';
export const PUBLIC_SUPPORT_PHONE = '+1 803 346 8175';

export function buildGmailComposeUrl(subject: string, body: string, to = PUBLIC_SUPPORT_EMAIL): string {
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function buildWhatsAppUrl(text: string, phone = PUBLIC_SUPPORT_PHONE): string {
  const digits = phone.replace(/\D/g, '') || '18033468175';
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export function buildManagementMailto(lang: Lang, customDetails?: string, to = PUBLIC_SUPPORT_EMAIL): string {
  const subject = encodeURIComponent(
    lang === 'fr'
      ? 'Demande Tournée & Rencontre — Stephan Eicher'
      : 'Tour & Meet & Greet Inquiry — Stephan Eicher'
  );
  const body = encodeURIComponent(
    customDetails ||
      (lang === 'fr'
        ? 'Bonjour,\n\nJe souhaite contacter l’équipe concernant les concerts, le bénévolat ou les réservations de Stephan Eicher.\n\nCordialement,'
        : 'Hello,\n\nI would like to reach out regarding Stephan Eicher concert reservations, volunteer programs, or VIP inquiries.\n\nWarm regards,')
  );
  return `mailto:${to}?subject=${subject}&body=${body}`;
}
