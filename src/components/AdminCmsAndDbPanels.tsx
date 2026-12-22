import React, { useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Database,
  Download,
  Edit3,
  FileText,
  HardDrive,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { CmsContent, DatabaseStats, Lang, TourDateItem } from '../types';
import { AnimatedNumber } from './AnimatedNumber';

interface AdminCmsPanelProps {
  lang: Lang;
  cmsContent: CmsContent;
  tourDates: TourDateItem[];
  onSaveCms: (updates: CmsContent) => Promise<void>;
  onResetCms: () => Promise<void>;
  onSaveTourDate: (tour: Partial<TourDateItem> & { sortOrder?: number }) => Promise<void>;
  onDeleteTourDate: (id: string) => Promise<void>;
}

const CMS_GROUPS: {
  id: string;
  titleEn: string;
  titleFr: string;
  fields: {
    key: keyof CmsContent;
    label: string;
    placeholder: string;
    multiline?: boolean;
  }[];
}[] = [
  {
    id: 'hero',
    titleEn: 'Hero Banner & Portrait Copy',
    titleFr: 'Bannière Principale & Portrait',
    fields: [
      { key: 'heroTitle', label: 'Hero Title', placeholder: 'Stephan Eicher' },
      { key: 'heroRole', label: 'Hero Subtitle / Role', placeholder: 'Swiss Singer-Songwriter · Grand Prix de Musique' },
      { key: 'heroLead', label: 'Hero Intro Paragraph', placeholder: 'Default localized lead paragraph…', multiline: true },
      { key: 'heroPortraitBadge', label: 'Portrait Card Eyebrow', placeholder: 'Montreux · Bern · Paris' },
      { key: 'heroPortraitCaption', label: 'Portrait Card Title', placeholder: 'Grand Prix Suisse de Musique' },
    ],
  },
  {
    id: 'gallery-bio',
    titleEn: 'Gallery & Artist Story',
    titleFr: 'Galerie 3D & Biographie',
    fields: [
      { key: 'galleryHeading', label: 'Gallery Section Heading', placeholder: 'Behind the Curtain & On Stage' },
      { key: 'galleryLead', label: 'Gallery Section Lead', placeholder: 'Live archive highlights…', multiline: true },
      { key: 'bioHeading', label: 'Biography Heading', placeholder: 'Default biography heading…' },
      { key: 'bioLead', label: 'Biography Intro', placeholder: 'Default biography intro…', multiline: true },
      { key: 'bioOriginsTitle', label: 'Origins Column Heading', placeholder: 'Origins & Grauzone' },
      { key: 'bioOriginsBody', label: 'Origins Column Body', placeholder: 'Default origins copy…', multiline: true },
      { key: 'bioTodayTitle', label: 'Today Column Heading', placeholder: 'Today & Stage Craft' },
      { key: 'bioTodayBody', label: 'Today Column Body', placeholder: 'Default today copy…', multiline: true },
    ],
  },
  {
    id: 'volunteer-tour-contact',
    titleEn: 'Volunteer Spotlight, Tour & Contact',
    titleFr: 'Bénévolat, Tournée & Contact',
    fields: [
      { key: 'volunteerEyebrow', label: 'Volunteer Eyebrow', placeholder: 'Stage Impact & Charity Partners' },
      { key: 'volunteerHeading', label: 'Volunteer Spotlight Heading', placeholder: 'Volunteer on Tour, Support Charities & Earn Exclusive Passes' },
      { key: 'volunteerLead', label: 'Volunteer Spotlight Description', placeholder: 'Choose a charity volunteer tier…', multiline: true },
      { key: 'tourHeading', label: 'Tour Section Heading', placeholder: 'Upcoming Tour Dates' },
      { key: 'tourLead', label: 'Tour Section Subtitle', placeholder: 'Reserve your evening across France & Switzerland…', multiline: true },
      { key: 'contactHeading', label: 'Contact Section Heading', placeholder: "Let's Plan Your Evening" },
      { key: 'contactLead', label: 'Contact Section Lead', placeholder: 'Reach our concert desk directly…', multiline: true },
      { key: 'footerTagline', label: 'Footer Note', placeholder: 'Official Tour & Member Hub' },
    ],
  },
];

export const AdminCmsPanel: React.FC<AdminCmsPanelProps> = ({
  lang,
  cmsContent,
  tourDates,
  onSaveCms,
  onResetCms,
  onSaveTourDate,
  onDeleteTourDate,
}) => {
  const fr = lang === 'fr';
  const [draft, setDraft] = useState<CmsContent>(cmsContent);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  const [tourForm, setTourForm] = useState<Partial<TourDateItem> & { sortOrder?: number }>({
    id: '',
    date: '2027-05-18',
    venue: '',
    city: '',
    country: 'France',
    tier: 'Tournée Acoustique',
    priceEur: 120,
    sortOrder: tourDates.length + 1,
  });
  const [tourSaving, setTourSaving] = useState(false);

  useEffect(() => {
    setDraft(cmsContent);
  }, [cmsContent]);

  const handleSaveCmsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    try {
      await onSaveCms(draft);
      setSavedMsg(fr ? 'Contenu publié en direct ✓' : 'Live site content updated ✓');
      window.setTimeout(() => setSavedMsg(''), 3000);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTourSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tourForm.date || !tourForm.venue?.trim() || !tourForm.city?.trim()) return;
    setTourSaving(true);
    try {
      await onSaveTourDate({
        ...tourForm,
        id: tourForm.id?.trim() || undefined,
        venue: tourForm.venue.trim(),
        city: tourForm.city.trim(),
      });
      setTourForm({
        id: '',
        date: '2027-05-18',
        venue: '',
        city: '',
        country: 'France',
        tier: 'Tournée Acoustique',
        priceEur: 120,
        sortOrder: tourDates.length + 2,
      });
    } finally {
      setTourSaving(false);
    }
  };

  const filledCount = Object.values(draft).filter((v) => typeof v === 'string' && v.trim()).length;

  return (
    <div className="space-y-6">
      {/* Editorial Content & Copy CMS */}
      <form
        onSubmit={handleSaveCmsSubmit}
        className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-5 sm:p-6 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[var(--gold)]">
              <FileText className="w-5 h-5" />
              <h3 className="font-serif-display text-xl sm:text-2xl text-[var(--text)]">
                {fr ? 'Textes & Contenu en Direct' : 'Site Copy & Live Content'}
              </h3>
            </div>
            <p className="text-xs text-[var(--muted)] mt-1">
              {fr
                ? 'Chaque modification met instantanément à jour la page publique. Laissez un champ vide pour garder la traduction par défaut.'
                : 'Any saved text updates the public website instantly. Leave a field blank to keep its default multilingual translation.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1 rounded-full border border-[var(--line)] bg-[var(--bg-alt)] text-[11px] font-mono-num text-[var(--gold)]">
              {filledCount} custom override(s)
            </span>
            <button
              type="button"
              onClick={async () => {
                await onResetCms();
                setSavedMsg(fr ? 'Textes réinitialisés ✓' : 'Reset to defaults ✓');
                window.setTimeout(() => setSavedMsg(''), 3000);
              }}
              className="px-3 py-2 rounded-xl border border-[var(--line)] bg-transparent text-xs text-[var(--muted)] hover:text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{fr ? 'Réinitialiser' : 'Reset Defaults'}</span>
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold text-xs border-0 inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90 disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Publishing…' : fr ? 'Publier en direct' : 'Save & Publish Live'}</span>
            </button>
          </div>
        </div>

        {savedMsg && (
          <div className="px-3.5 py-2 rounded-xl bg-[var(--accent-green)]/12 border border-[var(--accent-green)]/40 text-[var(--accent-green)] text-xs inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            <span>{savedMsg}</span>
          </div>
        )}

        <div className="space-y-6">
          {CMS_GROUPS.map((group) => (
            <div key={group.id} className="space-y-3 border-t border-[var(--line)] pt-5 first:border-t-0 first:pt-0">
              <h4 className="text-xs font-mono-num uppercase tracking-[0.14em] text-[var(--gold)]">
                {fr ? group.titleFr : group.titleEn}
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {group.fields.map((field) => (
                  <div key={field.key} className={field.multiline ? 'md:col-span-2' : ''}>
                    <label className="block text-xs text-[var(--muted)] mb-1">{field.label}</label>
                    {field.multiline ? (
                      <textarea
                        rows={2}
                        value={draft[field.key] || ''}
                        onChange={(e) => setDraft((prev) => ({ ...prev, [field.key]: e.target.value }))}
                        placeholder={field.placeholder}
                        className="w-full px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)] resize-y"
                      />
                    ) : (
                      <input
                        type="text"
                        value={draft[field.key] || ''}
                        onChange={(e) => setDraft((prev) => ({ ...prev, [field.key]: e.target.value }))}
                        placeholder={field.placeholder}
                        className="w-full px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-sm text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </form>

      {/* Tour Dates CRUD Manager */}
      <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[var(--accent-green)]">
            <Calendar className="w-5 h-5" />
            <h3 className="font-serif-display text-xl text-[var(--text)]">
              {fr ? 'Dates de Tournée (Sync Live)' : 'Tour Dates & Pricing Manager'}
            </h3>
          </div>
          <span className="text-xs font-mono-num text-[var(--muted)]">
            {tourDates.length} active stops
          </span>
        </div>

        <form
          onSubmit={handleSaveTourSubmit}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end bg-[var(--bg-alt)] border border-[var(--line)] rounded-2xl p-4"
        >
          <div>
            <label className="block text-[11px] text-[var(--muted)] mb-1">Date</label>
            <input
              type="date"
              required
              value={tourForm.date || ''}
              onChange={(e) => setTourForm({ ...tourForm, date: e.target.value })}
              className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--muted)] mb-1">Venue</label>
            <input
              type="text"
              required
              placeholder="Salle Pleyel, Paris"
              value={tourForm.venue || ''}
              onChange={(e) => setTourForm({ ...tourForm, venue: e.target.value })}
              className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--muted)] mb-1">City</label>
            <input
              type="text"
              required
              placeholder="Paris"
              value={tourForm.city || ''}
              onChange={(e) => setTourForm({ ...tourForm, city: e.target.value })}
              className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--muted)] mb-1">Experience Tier</label>
            <input
              type="text"
              placeholder="Tournée Acoustique"
              value={tourForm.tier || ''}
              onChange={(e) => setTourForm({ ...tourForm, tier: e.target.value })}
              className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs text-[var(--text)]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-[var(--muted)] mb-1">Price (€)</label>
            <input
              type="number"
              min={0}
              value={tourForm.priceEur ?? 120}
              onChange={(e) => setTourForm({ ...tourForm, priceEur: Number(e.target.value) || 0 })}
              className="w-full px-3 py-2 bg-[var(--bg-card)] border border-[var(--line)] rounded-xl text-xs font-mono-num text-[var(--text)]"
            />
          </div>
          <button
            type="submit"
            disabled={tourSaving}
            className="min-h-[38px] px-4 py-2 rounded-xl bg-[var(--accent-green)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer hover:opacity-90"
          >
            {tourForm.id ? 'Update Stop' : '+ Add Stop'}
          </button>
        </form>

        <div className="space-y-2.5">
          {tourDates.map((stop, idx) => (
            <div
              key={stop.id}
              className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)]"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono-num text-xs text-[var(--gold)]">{stop.date}</span>
                  <strong className="text-sm text-[var(--text)]">{stop.venue}</strong>
                  <span className="text-xs font-mono-num text-[var(--accent-green)]">
                    €{stop.priceEur}
                  </span>
                </div>
                <div className="text-xs text-[var(--muted)]">
                  {stop.tier} · {stop.city}, {stop.country}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTourForm({ ...stop, sortOrder: idx + 1 })}
                  className="px-3 py-1.5 rounded-lg border border-[var(--gold)]/45 text-[var(--gold)] bg-transparent text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <Edit3 className="w-3 h-3" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onDeleteTourDate(stop.id)}
                  className="px-3 py-1.5 rounded-lg border border-[var(--line)] text-[var(--muted)] hover:text-red-400 bg-transparent text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

interface AdminDatabasePanelProps {
  lang: Lang;
  stats: DatabaseStats | null;
  loading: boolean;
  cloudAdminConnected?: boolean;
  cloudStatus?: {
    state: string;
    projectId: string;
    databaseId: string;
    message: string;
  };
  onConnectCloudAdmin?: () => Promise<void>;
  onSyncCloudShowcase?: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onExportJson: () => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export const AdminDatabasePanel: React.FC<AdminDatabasePanelProps> = ({
  lang,
  stats,
  loading,
  cloudAdminConnected = false,
  cloudStatus,
  onConnectCloudAdmin,
  onSyncCloudShowcase,
  onRefresh,
  onExportJson,
}) => {
  const fr = lang === 'fr';
  const [exporting, setExporting] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);
  const [connecting, setConnecting] = useState(false);

  const cloudOnline = cloudStatus?.state === 'connected';

  return (
    <div className="space-y-6">
      {/* Cloud Firestore & Multi-Device Persistence Card */}
      <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                  cloudAdminConnected
                    ? 'text-[var(--accent-green)]'
                    : cloudOnline
                      ? 'text-[var(--gold)]'
                      : 'text-[var(--muted)]'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    cloudAdminConnected
                      ? 'bg-[var(--accent-green)]'
                      : cloudOnline
                        ? 'bg-[var(--gold)]'
                        : 'bg-amber-400'
                  }`}
                />
                {cloudAdminConnected
                  ? fr
                    ? 'Cloud Firestore Admin Actif'
                    : 'Cloud Firestore Admin Active'
                  : cloudOnline
                    ? fr
                      ? 'Cloud Firestore Prêt (Connectez Google)'
                      : 'Cloud Firestore Online'
                    : fr
                      ? 'Mode local actif (reconnexion automatique)'
                      : 'Local Backup Mode Active'}
              </span>
            </div>
            <h3 className="font-serif-display text-xl sm:text-2xl text-[var(--text)]">
              {fr ? 'Base Cloud & Synchronisation Multi-Appareils' : 'Cloud Database & Cross-Device Sync'}
            </h3>
            <p className="text-xs text-[var(--muted)] leading-relaxed max-w-2xl">
              {cloudAdminConnected
                ? fr
                  ? 'Tous les comptes membres, réservations, retraits et réglages sont synchronisés en temps réel entre tous les appareils et rafraîchissements.'
                  : 'All member profiles, registrations, bookings, withdrawals, and settings stay safely synced across every device and browser refresh.'
                : fr
                  ? 'Connectez votre compte Google Admin vérifié pour gérer directement tous les membres Cloud Firestore et synchroniser les données publiques.'
                  : 'Connect your verified Google Admin account to manage Cloud Firestore member accounts directly and publish showcase updates across all devices.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!cloudAdminConnected && onConnectCloudAdmin && (
              <button
                type="button"
                disabled={connecting}
                onClick={async () => {
                  setConnecting(true);
                  try {
                    await onConnectCloudAdmin();
                  } catch {
                    // Errors are surfaced via toast notification
                  } finally {
                    setConnecting(false);
                  }
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold text-xs border-0 inline-flex items-center gap-2 cursor-pointer hover:opacity-90 disabled:opacity-50"
              >
                <Database className="w-3.5 h-3.5" />
                <span>
                  {connecting
                    ? fr
                      ? 'Connexion…'
                      : 'Connecting…'
                    : fr
                      ? 'Connecter Cloud Admin'
                      : 'Connect Cloud Admin'}
                </span>
              </button>
            )}
            {cloudAdminConnected && onSyncCloudShowcase && (
              <button
                type="button"
                disabled={syncingCloud}
                onClick={async () => {
                  setSyncingCloud(true);
                  try {
                    await onSyncCloudShowcase();
                  } catch {
                    // Errors are surfaced via toast notification
                  } finally {
                    setSyncingCloud(false);
                  }
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[var(--gold)]/55 text-[var(--gold)] bg-transparent font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--gold)]/10 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingCloud ? 'animate-spin' : ''}`} />
                <span>
                  {syncingCloud
                    ? fr
                      ? 'Synchronisation…'
                      : 'Syncing…'
                    : fr
                      ? 'Publier vers le Cloud'
                      : 'Sync Showcase to Cloud'}
                </span>
              </button>
            )}
          </div>
        </div>

        {cloudStatus && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[var(--line)]">
            <div className="rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] px-3.5 py-2.5 min-w-0">
              <div className="text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
                Firebase Project
              </div>
              <div className="text-xs font-mono-num text-[var(--text)] truncate mt-0.5">
                {cloudStatus.projectId || '—'}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] px-3.5 py-2.5 min-w-0">
              <div className="text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
                Firestore Database ID
              </div>
              <div className="text-xs font-mono-num text-[var(--text)] truncate mt-0.5">
                {cloudStatus.databaseId || '—'}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] px-3.5 py-2.5 min-w-0">
              <div className="text-[10px] uppercase tracking-[0.08em] text-[var(--muted)]">
                Persistence Strategy
              </div>
              <div className="text-xs font-medium text-[var(--accent-green)] truncate mt-0.5">
                Cloud Firestore + Offline Cache
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-[#06B6D4]">
              <Database className="w-5 h-5" />
              <h3 className="font-serif-display text-xl sm:text-2xl text-[var(--text)]">
                {fr ? 'Stockage Plateforme & Sauvegardes' : 'Platform Storage & Backups'}
              </h3>
            </div>
            <p className="text-xs text-[var(--muted)] mt-1">
              {fr
                ? 'Suivi en temps réel du stockage, de la bibliothèque média et export de sauvegarde complète.'
                : 'Live record counts, media capacity, and instant JSON archive exports.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void onRefresh()}
              className="min-h-[38px] px-3.5 py-2 rounded-xl border border-[var(--line)] bg-transparent text-xs text-[var(--text)] hover:border-[var(--gold)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{fr ? 'Actualiser' : 'Refresh Stats'}</span>
            </button>
            <button
              type="button"
              disabled={exporting}
              onClick={async () => {
                setExporting(true);
                try {
                  await onExportJson();
                } finally {
                  setExporting(false);
                }
              }}
              className="min-h-[38px] px-4 py-2 rounded-xl bg-[var(--accent-green)] text-[#0a0a0c] font-semibold text-xs border-0 inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{exporting ? 'Exporting…' : fr ? 'Exporter Sauvegarde' : 'Export Platform Backup'}</span>
            </button>
          </div>
        </div>

        {/* Storage & Memory KPI Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-4">
            <div className="text-xs text-[var(--muted)] flex items-center gap-1.5 mb-1">
              <Database className="w-3.5 h-3.5 text-[var(--accent-green)]" />
              <span>Platform Data Store</span>
            </div>
            <div className="text-2xl font-mono-num text-[var(--text)] font-semibold">
              {stats ? formatBytes(stats.dbSizeBytes) : '—'}
            </div>
            <div className="text-[11px] font-mono-num text-[var(--accent-green)] mt-0.5">
              Status: Active & Synced
            </div>
          </div>
          <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-4">
            <div className="text-xs text-[var(--muted)] flex items-center gap-1.5 mb-1">
              <HardDrive className="w-3.5 h-3.5 text-[var(--gold)]" />
              <span>Media Asset Library</span>
            </div>
            <div className="text-2xl font-mono-num text-[var(--text)] font-semibold">
              {stats ? formatBytes(stats.dbMediaBytes ?? stats.uploadsSizeBytes) : '—'}
            </div>
            <div className="text-[11px] font-mono-num text-[var(--gold)] mt-0.5">
              {stats
                ? `${stats.dbMediaCount ?? stats.uploadsCount} stored visuals ready`
                : '—'}
            </div>
          </div>
          <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-4">
            <div className="text-xs text-[var(--muted)] mb-1">Active Memory</div>
            <div className="text-2xl font-mono-num text-[#06B6D4] font-semibold">
              {stats?.memoryRssBytes ? formatBytes(stats.memoryRssBytes) : '—'}
            </div>
            <div className="text-[11px] font-mono-num text-[var(--muted)] mt-0.5">
              {stats?.memoryHeapUsedBytes
                ? `In Use: ${formatBytes(stats.memoryHeapUsedBytes)}`
                : 'Healthy runtime'}
            </div>
          </div>
          <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-4">
            <div className="text-xs text-[var(--muted)] mb-1">Total Tracked Records</div>
            <div className="text-2xl font-mono-num text-[var(--text)] font-semibold">
              <AnimatedNumber value={stats ? stats.tables.reduce((a, b) => a + b.count, 0) : 0} />
            </div>
            <div className="text-[11px] text-[var(--muted)] mt-0.5">
              {stats ? `Across ${stats.tables.length} platform modules` : 'Loading…'}
            </div>
          </div>
        </div>

        {/* Table Row Counts */}
        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {stats.tables.map((t) => (
              <div
                key={t.table}
                className="rounded-xl border border-[var(--line)] bg-[var(--bg-alt)] px-3.5 py-3"
              >
                <div className="text-[11px] text-[var(--muted)] truncate">{t.label}</div>
                <div className="text-xl font-mono-num text-[var(--text)] font-semibold mt-0.5">
                  <AnimatedNumber value={t.count} />
                </div>
                <div className="text-[10px] font-mono-num text-[var(--muted)] truncate">Active Module</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Financial Ledger Audit Stream */}
      {stats && stats.recentLedger.length > 0 && (
        <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-5 sm:p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="font-serif-display text-xl text-[var(--text)]">
              {fr ? 'Journal Financier Récent' : 'Recent Account Ledger Entries'}
            </h4>
            <span className="text-xs font-mono-num text-[var(--muted)]">
              Latest {stats.recentLedger.length}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] text-left text-[var(--muted)]">
                  <th className="py-2 font-medium">Member</th>
                  <th className="py-2 font-medium">Description</th>
                  <th className="py-2 font-medium">Type</th>
                  <th className="py-2 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {stats.recentLedger.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-2.5 text-[var(--text)]">{entry.userEmail}</td>
                    <td className="py-2.5 text-[var(--muted)]">{entry.label}</td>
                    <td className="py-2.5 font-mono-num uppercase text-[10px] text-[var(--gold)]">
                      {entry.kind}
                    </td>
                    <td
                      className={`py-2.5 font-mono-num text-right font-semibold ${
                        entry.amount < 0 ? 'text-red-400' : 'text-[var(--accent-green)]'
                      }`}
                    >
                      {entry.amount < 0 ? '' : '+'}€{entry.amount.toLocaleString('en-US')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
