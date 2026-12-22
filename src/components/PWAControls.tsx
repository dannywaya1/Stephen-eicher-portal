import React, { useState } from 'react';
import { Bell, BellOff, Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { Lang } from '../types';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWA';
import { useAccessibleModal } from '../hooks/useAccessibleModal';

interface PWAInstallButtonProps {
  lang?: Lang;
  compact?: boolean;
  variant?: 'header' | 'wallet';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  lang = 'en',
  compact = false,
  variant = 'header',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  useAccessibleModal(showGuideModal, () => setShowGuideModal(false));
  const fr = lang === 'fr';

  if (isInstalled) {
    if (variant === 'wallet') {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-green)]/30 bg-[var(--accent-green)]/10 px-3 py-2 text-xs font-semibold text-[var(--accent-green)] whitespace-nowrap">
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
          {fr ? 'Application installée' : 'App Installed'}
        </span>
      );
    }
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted && isIOS) {
        setShowGuideModal(true);
      }
      return;
    }
    setShowGuideModal(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          void handleClick();
        }}
        title={fr ? "Installer l'application" : 'Install App on Your Device'}
        className={
          variant === 'wallet'
            ? 'inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--gold)]/45 bg-[var(--gold)]/12 px-4 py-2.5 text-xs font-semibold text-[var(--gold)] hover:bg-[var(--gold)] hover:text-[#0a0a0c] transition whitespace-nowrap shrink-0 cursor-pointer'
            : compact
              ? 'inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--bg-alt)]/75 px-2.5 py-2 text-[11px] font-semibold text-[var(--text)] hover:border-[var(--gold)] hover:text-[var(--gold)] transition whitespace-nowrap shrink-0 cursor-pointer'
              : 'inline-flex items-center justify-center gap-1.5 rounded-full border border-[var(--gold)]/35 bg-[var(--gold)]/10 px-3 py-1.5 text-[11px] font-semibold text-[var(--gold)] hover:bg-[var(--gold)] hover:text-[#0a0a0c] transition whitespace-nowrap shrink-0 cursor-pointer'
        }
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className={compact ? 'hidden sm:inline' : ''}>
          {isIOS
            ? fr
              ? 'Installer'
              : 'Install'
            : fr
              ? "Installer l'app"
              : 'Install App'}
        </span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowGuideModal(false);
          }}
        >
          <div className="w-full max-w-sm max-h-[92dvh] overflow-y-auto overscroll-contain rounded-2xl border border-[var(--line)] bg-[var(--bg-card)] p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Stephan Eicher Circle"
                  className="w-11 h-11 rounded-xl border border-[var(--line)]"
                />
                <div>
                  <h3 id="pwa-install-guide-title" className="font-serif-display text-lg font-semibold text-[var(--text)]">
                    {fr ? 'Installer Stephan Eicher Circle' : 'Install Stephan Eicher Circle'}
                  </h3>
                  <p className="text-xs text-[var(--muted)]">
                    {fr ? 'Accès instantané & mode hors ligne' : 'Home screen access & offline support'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--bg-alt)] cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-sm text-[var(--text)] leading-relaxed">
                <li className="flex items-start gap-2.5 rounded-xl bg-[var(--bg-alt)]/70 p-3 border border-[var(--line)]">
                  <Share className="w-4 h-4 text-[var(--gold)] shrink-0 mt-0.5" />
                  <span>
                    {fr
                      ? 'Appuyez sur le bouton Partager dans la barre Safari.'
                      : 'Tap the Share icon in your Safari toolbar.'}
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl bg-[var(--bg-alt)]/70 p-3 border border-[var(--line)]">
                  <Download className="w-4 h-4 text-[var(--gold)] shrink-0 mt-0.5" />
                  <span>
                    {fr
                      ? "Faites défiler et touchez « Sur l'écran d'accueil »."
                      : 'Scroll down and tap "Add to Home Screen".'}
                  </span>
                </li>
              </ol>
            ) : (
              <div className="space-y-2.5 text-sm text-[var(--text)] leading-relaxed">
                <div className="rounded-xl bg-[var(--bg-alt)]/70 p-3 border border-[var(--line)]">
                  {fr
                    ? "Sur Chrome ou Edge : cliquez sur l'icône d'installation dans la barre d'adresse ou ouvrez le menu du navigateur et sélectionnez « Installer l'application »."
                    : 'On Chrome, Edge, or Android: open the browser menu (or address bar install icon) and select "Install app" or "Add to Home screen".'}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full py-2.5 rounded-xl bg-[var(--gold)] text-[#0a0a0c] text-xs font-semibold hover:opacity-90 transition cursor-pointer"
            >
              {fr ? 'Compris' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};

interface PushAlertToggleProps {
  isSubscribed: boolean;
  busy?: boolean;
  onToggle: () => void;
  lang?: Lang;
  compact?: boolean;
}

export const PushAlertToggle: React.FC<PushAlertToggleProps> = ({
  isSubscribed,
  busy = false,
  onToggle,
  lang = 'en',
  compact = false,
}) => {
  const fr = lang === 'fr';
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onToggle}
      title={
        isSubscribed
          ? fr
            ? 'Alertes Push activées — cliquer pour gérer'
            : 'Push Alerts active — click to pause'
          : fr
            ? 'Activer les alertes Push'
            : 'Enable Push Alerts'
      }
      className={`inline-flex items-center justify-center gap-1.5 rounded-full border transition whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
        compact ? 'px-2.5 py-2 text-[11px]' : 'px-3 py-1.5 text-[11px]'
      } font-semibold ${
        isSubscribed
          ? 'border-[var(--accent-green)]/45 bg-[var(--accent-green)]/12 text-[var(--accent-green)]'
          : 'border-[var(--line)] bg-[var(--bg-alt)]/75 text-[var(--text)] hover:border-[var(--gold)] hover:text-[var(--gold)]'
      }`}
    >
      {isSubscribed ? (
        <Bell className="w-3.5 h-3.5 shrink-0" />
      ) : (
        <BellOff className="w-3.5 h-3.5 shrink-0 text-[var(--muted)]" />
      )}
      <span className={compact ? 'hidden sm:inline' : ''}>
        {busy
          ? '...'
          : isSubscribed
            ? fr
              ? 'Alertes actives'
              : 'Alerts On'
            : fr
              ? 'Alertes'
              : 'Alerts'}
      </span>
    </button>
  );
};

export const OfflineIndicator: React.FC<{ lang?: Lang }> = ({ lang = 'en' }) => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;
  const fr = lang === 'fr';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-[95] flex items-center gap-2 rounded-xl border border-[var(--warning)]/45 bg-[var(--bg-card)]/95 backdrop-blur-md px-3.5 py-2 text-xs font-semibold text-[var(--text)] shadow-xl"
    >
      <WifiOff className="w-3.5 h-3.5 text-[var(--warning)] shrink-0" />
      <span>
        {fr
          ? 'Mode hors ligne — Données enregistrées affichées'
          : 'Offline Mode — Showing saved Circle data'}
      </span>
    </div>
  );
};
