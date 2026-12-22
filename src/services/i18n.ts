import { DisplayCurrency, Lang } from '../types';

export interface LanguageMeta {
  code: Lang;
  native: string;
  short: string;
  flag: string;
}

export const SUPPORTED_LANGUAGES: LanguageMeta[] = [
  { code: 'fr', native: 'Français', short: 'FR', flag: '🇫🇷' },
  { code: 'en', native: 'English', short: 'EN', flag: '🇬🇧' },
  { code: 'de', native: 'Deutsch', short: 'DE', flag: '🇨🇭' },
  { code: 'it', native: 'Italiano', short: 'IT', flag: '🇮🇹' },
  { code: 'es', native: 'Español', short: 'ES', flag: '🇪🇸' },
  { code: 'pt', native: 'Português', short: 'PT', flag: '🇵🇹' },
];

export const CURRENCY_RATES: Record<DisplayCurrency, { symbol: string; rate: number }> = {
  EUR: { symbol: '€', rate: 1 },
  CHF: { symbol: 'CHF', rate: 0.96 },
  USD: { symbol: '$', rate: 1.09 },
  GBP: { symbol: '£', rate: 0.86 },
};

export function detectBrowserLanguage(): Lang {
  if (typeof navigator === 'undefined') return 'fr';
  const candidates = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const raw of candidates) {
    const base = raw?.toLowerCase().split('-')[0];
    if (
      base === 'fr' ||
      base === 'en' ||
      base === 'de' ||
      base === 'it' ||
      base === 'es' ||
      base === 'pt'
    ) {
      return base;
    }
  }
  return 'fr';
}

export function detectLocaleCurrency(): DisplayCurrency {
  // Platform primary currency standardized to EUR (€)
  return 'EUR';
}

export interface UIBundle {
  navBio: string;
  navGallery: string;
  navMusic: string;
  navTour: string;
  navVolunteer: string;
  navContact: string;
  loginCta: string;
  memberAreaCta: string;
  heroRole: string;
  heroLead: string;
  heroReserveCta: string;
  heroVolunteerCta: string;
  promoBadgeTitle: string;
  promoBadgeSub: string;
  promoBadgeCta: string;
  bioHeading: string;
  bioLead: string;
  bioOriginsTitle: string;
  bioOriginsBody: string;
  bioTodayTitle: string;
  bioTodayBody: string;
  galleryHeading: string;
  galleryLead: string;
  musicHeading: string;
  musicLead: string;
  tourHeading: string;
  tourLead: string;
  reserveBtn: string;
  contactHeading: string;
  contactLead: string;
  officialSiteLabel: string;
  ticketingLabel: string;
  footerSub: string;
  footerUnofficial: string;
  clientAccessLabel: string;
  overviewNav: string;
  arcadeNav: string;
  volunteerNav: string;
  portfolioNav: string;
  signOutNav: string;
  backToSiteNav: string;
  dailyBonusTitle: string;
  dailyBonusDesc: string;
  totalBalanceLabel: string;
  welcomeBannerTitle: string;
  pendingApprovalBanner: string;
  conciergeTitle: string;
  conciergeSub: string;
  conciergePlaceholder: string;
}

const FR: UIBundle = {
  navBio: 'Biographie',
  navGallery: 'Galerie',
  navMusic: 'Musique',
  navTour: 'Tournée',
  navVolunteer: 'Bénévolat',
  navContact: 'Contact',
  loginCta: 'Connexion',
  memberAreaCta: 'Espace Membre',
  heroRole: 'Chansonnier suisse · 1960–',
  heroLead:
    'Une carrière traversant la cold wave, l’expérimentation électronique et l’écriture acoustique intime. Multilingue, littéraire, toujours en tournée avec la même curiosité inlassable.',
  heroReserveCta: 'Réserver une date',
  heroVolunteerCta: 'Devenir Bénévole',
  promoBadgeTitle: 'Recevez €200 de dépôt de bienvenue',
  promoBadgeSub: 'Crédité automatiquement dès l’approbation de votre inscription.',
  promoBadgeCta: 'Rejoindre maintenant',
  bioHeading: 'Biographie',
  bioLead:
    'D’une enfance rebelle près de Berne aux scènes de l’Olympia — une vie façonnée par la musique, les langues et un refus délibéré de se fixer.',
  bioOriginsTitle: 'Origines & Grauzone',
  bioOriginsBody:
    'Stephan Eicher est né le 17 août 1960 à Münchenbuchsee, près de Berne, d’une mère alsacienne et d’un père yéniche violoniste de jazz et réparateur radio-télévision. Pionnier techno-punk avec son frère Martin au sein de Grauzone (« Eisbär », 1981), il lance sa carrière solo avec Chansons Bleues (1983) puis s’associe à Philippe Djian pour des classiques comme « Déjeuner en paix », « Combien de temps » et « Hemmige ».',
  bioTodayTitle: 'Aujourd’hui',
  bioTodayBody:
    'Chantant en français, allemand, suisse allemand, anglais, italien et romanche, Eicher cultive une empreinte légère entre hôtels et studios près de Montreux. Récompensé par le Grand Prix Suisse de Musique 2021 et porté par l’album Ode (2022), il poursuit une tournée acoustique européenne en 2026–2027.',
  galleryHeading: 'Coulisses & Grands Soirs',
  galleryLead:
    'Balances acoustiques, sessions alpines et nuits inoubliables capturés au fil de la tournée. Cliquez sur chaque image pour plonger au cœur du moment.',
  musicHeading: 'Musique & Discographie',
  musicLead:
    'De Grauzone aux sessions d’Engelberg et à Ode : écoutez les accords signatures et explorez chaque époque.',
  tourHeading: 'Tournée & Rencontres',
  tourLead:
    'Calendrier officiel 2026–2027. Sélectionnez un concert pour envoyer votre demande de réservation.',
  reserveBtn: 'Réserver',
  contactHeading: 'Parlons de Votre Prochaine Soirée',
  contactLead:
    'Réservations de concerts, rencontres en coulisses, missions bénévoles et demandes presse — notre équipe vous répond personnellement.',
  officialSiteLabel: 'Site officiel',
  ticketingLabel: 'Billetterie',
  footerSub: 'Récits de tournée, photographies de scène et prochains rendez-vous européens',
  footerUnofficial: 'Le Cercle Stephan Eicher — Tournée, Privilèges & Communauté',
  clientAccessLabel: 'Accès Client',
  overviewNav: 'Aperçu',
  arcadeNav: 'Jeux & Scène',
  volunteerNav: 'Bénévolat',
  portfolioNav: 'Portefeuille',
  signOutNav: 'Déconnexion',
  backToSiteNav: 'Retour au site',
  dailyBonusTitle: 'Studio Scénique Quotidien',
  dailyBonusDesc:
    'Enchaînez les frappes avec les multiplicateurs de cadence et boosters jusqu’à 2 000€ par jour !',
  totalBalanceLabel: 'Solde Total',
  welcomeBannerTitle: 'Recevez €200 de dépôt de bienvenue',
  pendingApprovalBanner:
    'Compte en attente d’approbation. Votre dépôt de bienvenue de €200 sera crédité automatiquement dès validation.',
  conciergeTitle: 'Conciergerie Live',
  conciergeSub: 'Assistance immédiate · Tournée, Réservations & Support',
  conciergePlaceholder: 'Écrivez votre message ou question sur la tournée…',
};

const EN: UIBundle = {
  navBio: 'Biography',
  navGallery: 'Gallery',
  navMusic: 'Music Life',
  navTour: 'Tour',
  navVolunteer: 'Volunteer',
  navContact: 'Contact',
  loginCta: 'Log in',
  memberAreaCta: 'Member Studio',
  heroRole: 'Swiss Chansonnier · 1960–',
  heroLead:
    'A career spanning cold wave, electronic experimentation and intimate acoustic songwriting. Multilingual, literary, and still touring with the same restless curiosity.',
  heroReserveCta: 'Reserve a Concert',
  heroVolunteerCta: 'Volunteer',
  promoBadgeTitle: 'Get €200 welcome deposit when you join',
  promoBadgeSub: 'Automatically credited to your account once approved by our team.',
  promoBadgeCta: 'Join & Get €200',
  bioHeading: 'Biography',
  bioLead:
    'From a rebellious childhood near Bern to the stages of the Olympia and beyond — a life shaped by music, languages and a deliberate refusal to settle.',
  bioOriginsTitle: 'Origins & Grauzone',
  bioOriginsBody:
    'Born 17 August 1960 in Münchenbuchsee near Bern to an Alsatian mother and a Yenish jazz violinist and radio-TV technician father, Stephan Eicher co-founded pioneering techno-punk band Grauzone (“Eisbär”, 1981) with his brother Martin. Following his solo debut Chansons Bleues (1983), his collaboration with Philippe Djian produced enduring anthems including “Déjeuner en paix”, “Combien de temps” and “Hemmige”.',
  bioTodayTitle: 'Today',
  bioTodayBody:
    'Singing across French, German, Swiss German, English, Italian and Romansh, Eicher maintains a nomadic studio life between hotels and Montreux. Honored with the 2021 Swiss Grand Prix Musik and celebrating Ode (2022), he continues his intimate European tour across 2026–2027.',
  galleryHeading: 'Behind the Curtain & On Stage',
  galleryLead:
    'Intimate soundchecks, Alpine studio afternoons, and unforgettable nights from the road — updated straight from the tour. Select any frame to step closer.',
  musicHeading: 'Music Life & Discography',
  musicLead:
    'From Grauzone and Engelberg to Ode: preview signature chord voicings and explore every musical chapter.',
  tourHeading: 'Tour & Meet & Greet',
  tourLead:
    '2026–2027 European schedule. Select a concert hall to submit your reservation request.',
  reserveBtn: 'Reserve',
  contactHeading: 'Let’s Plan Your Evening',
  contactLead:
    'Concert reservations, backstage meet & greets, volunteer opportunities, and press inquiries — our team responds personally and promptly.',
  officialSiteLabel: 'Official website',
  ticketingLabel: 'Ticketing',
  footerSub: 'Stories from the road, live photography, and upcoming European evenings',
  footerUnofficial: 'The Official Stephan Eicher Circle — Tours, Rewards & Community',
  clientAccessLabel: 'Client Access',
  overviewNav: 'Overview',
  arcadeNav: 'Stage Games',
  volunteerNav: 'Volunteer',
  portfolioNav: 'Portfolio',
  signOutNav: 'Sign Out',
  backToSiteNav: 'Back to Site',
  dailyBonusTitle: 'Daily Stage Clicker',
  dailyBonusDesc:
    'Tap at high cadence with boosters and speed multipliers to earn up to 2,000€ per day!',
  totalBalanceLabel: 'Total Balance',
  welcomeBannerTitle: 'Get €200 welcome deposit when you join',
  pendingApprovalBanner:
    'Account pending approval. Your €200 welcome deposit will be credited automatically once approved.',
  conciergeTitle: 'Live Concierge',
  conciergeSub: 'Instant Assistance · Tour, Volunteer & Member Desk',
  conciergePlaceholder: 'Type your question or request for management…',
};

const DE: UIBundle = {
  ...EN,
  navBio: 'Biografie',
  navGallery: 'Galerie',
  navMusic: 'Musik',
  navTour: 'Tournee',
  navVolunteer: 'Freiwillige',
  navContact: 'Kontakt',
  loginCta: 'Anmelden',
  memberAreaCta: 'Mitgliederbereich',
  heroRole: 'Schweizer Chansonnier · 1960–',
  heroReserveCta: 'Konzert reservieren',
  heroVolunteerCta: 'Volunteer',
  promoBadgeTitle: 'Erhalten Sie €200 Willkommenseinzahlung',
  promoBadgeCta: 'Jetzt beitreten',
  bioHeading: 'Biografie',
  bioOriginsTitle: 'Herkunft & Kindheit',
  bioTodayTitle: 'Heute',
  galleryHeading: 'Hinter den Kulissen & Auf der Bühne',
  musicHeading: 'Musik & Diskografie',
  tourHeading: 'Tournee & Begegnungen',
  reserveBtn: 'Reservieren',
  contactHeading: 'Management & Buchung',
  clientAccessLabel: 'Client Access',
  overviewNav: 'Übersicht',
  arcadeNav: 'Bühnenspiele',
  volunteerNav: 'Volunteer',
  portfolioNav: 'Portfolio',
  signOutNav: 'Abmelden',
  backToSiteNav: 'Zurück zur Website',
  dailyBonusTitle: 'Täglicher Bühnen-Klicker',
  dailyBonusDesc: 'Tippen Sie mit Boostern und Multiplikatoren bis zu 2.000€ täglich!',
  totalBalanceLabel: 'Gesamtsaldo',
  welcomeBannerTitle: 'Erhalten Sie €200 Willkommenseinzahlung',
  conciergeTitle: 'Live-Concierge',
  conciergePlaceholder: 'Schreiben Sie Ihre Frage oder Buchungsanfrage…',
};

const IT: UIBundle = {
  ...EN,
  navBio: 'Biografia',
  navGallery: 'Galleria',
  navMusic: 'Musica',
  navTour: 'Tour',
  navVolunteer: 'Volontariato',
  navContact: 'Contatti',
  loginCta: 'Accedi',
  memberAreaCta: 'Area Membri',
  heroRole: 'Cantautore svizzero · 1960–',
  heroReserveCta: 'Prenota un concerto',
  heroVolunteerCta: 'Volunteer',
  promoBadgeTitle: 'Ottieni €200 di deposito di benvenuto',
  promoBadgeCta: 'Unisciti ora',
  bioHeading: 'Biografia',
  galleryHeading: 'Dietro le Quinte & Sul Palco',
  musicHeading: 'Musica & Discografia',
  tourHeading: 'Tour & Incontri',
  reserveBtn: 'Prenota',
  contactHeading: 'Management & Prenotazioni',
  clientAccessLabel: 'Client Access',
  overviewNav: 'Panoramica',
  arcadeNav: 'Giochi Stage',
  volunteerNav: 'Volontariato',
  portfolioNav: 'Portafoglio',
  signOutNav: 'Esci',
  backToSiteNav: 'Torna al sito',
  dailyBonusTitle: 'Studio Quotidiano',
  totalBalanceLabel: 'Saldo Totale',
  welcomeBannerTitle: 'Ottieni €200 di deposito di benvenuto',
  conciergeTitle: 'Concierge Live',
};

const ES: UIBundle = {
  ...EN,
  navBio: 'Biografía',
  navGallery: 'Galería',
  navMusic: 'Música',
  navTour: 'Gira',
  navVolunteer: 'Voluntariado',
  navContact: 'Contacto',
  loginCta: 'Iniciar sesión',
  memberAreaCta: 'Área de Miembros',
  heroRole: 'Cantautor suizo · 1960–',
  heroReserveCta: 'Reservar concierto',
  heroVolunteerCta: 'Volunteer',
  promoBadgeTitle: 'Obtén €200 de depósito de bienvenida al unirte',
  promoBadgeCta: 'Únete ahora',
  bioHeading: 'Biografía',
  galleryHeading: 'Entre Bastidores y en Escena',
  musicHeading: 'Música y Discografía',
  tourHeading: 'Gira y Encuentros',
  reserveBtn: 'Reservar',
  contactHeading: 'Management y Reservas',
  clientAccessLabel: 'Client Access',
  overviewNav: 'Resumen',
  arcadeNav: 'Juegos',
  volunteerNav: 'Voluntariado',
  portfolioNav: 'Portafolio',
  signOutNav: 'Cerrar sesión',
  backToSiteNav: 'Volver al sitio',
  dailyBonusTitle: 'Estudio Diario',
  totalBalanceLabel: 'Saldo Total',
  welcomeBannerTitle: 'Obtén €200 de depósito de bienvenida al unirte',
  conciergeTitle: 'Concierge en Vivo',
};

const PT: UIBundle = {
  ...EN,
  navBio: 'Biografia',
  navGallery: 'Galeria',
  navMusic: 'Música',
  navTour: 'Turnê',
  navVolunteer: 'Voluntariado',
  navContact: 'Contato',
  loginCta: 'Entrar',
  memberAreaCta: 'Área de Membros',
  heroRole: 'Chansonnier suíço · 1960–',
  heroReserveCta: 'Reservar concerto',
  heroVolunteerCta: 'Volunteer',
  promoBadgeTitle: 'Receba €200 de depósito de boas-vindas',
  promoBadgeCta: 'Cadastrar agora',
  bioHeading: 'Biografia',
  galleryHeading: 'Bastidores & Grandes Noites',
  musicHeading: 'Música e Discografia',
  tourHeading: 'Turnê e Encontros',
  reserveBtn: 'Reservar',
  contactHeading: 'Management e Reservas',
  clientAccessLabel: 'Client Access',
  overviewNav: 'Visão Geral',
  arcadeNav: 'Jogos',
  volunteerNav: 'Voluntariado',
  portfolioNav: 'Portfólio',
  signOutNav: 'Sair',
  backToSiteNav: 'Voltar ao site',
  dailyBonusTitle: 'Estúdio Diário',
  totalBalanceLabel: 'Saldo Total',
  welcomeBannerTitle: 'Receba €200 de depósito de boas-vindas',
  conciergeTitle: 'Concierge ao Vivo',
};

const DICTIONARIES: Record<Lang, UIBundle> = { fr: FR, en: EN, de: DE, it: IT, es: ES, pt: PT };

export function getUI(lang: Lang): UIBundle {
  return DICTIONARIES[lang] || FR;
}
