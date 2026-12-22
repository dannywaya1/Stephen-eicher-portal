import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Send,
  Webhook,
  XCircle,
} from 'lucide-react';
import { Lang, PlatformConfig, WebhookLogEntry } from '../types';

interface AdminWebhookPanelProps {
  lang: Lang;
  config: PlatformConfig;
  logs: WebhookLogEntry[];
  loadingLogs: boolean;
  onSaveConfig: (next: PlatformConfig) => Promise<void>;
  onRefreshLogs: () => Promise<void>;
  onTestWebhook: (payload: { url?: string; secret?: string }) => Promise<{
    ok: boolean;
    statusCode: number;
    latencyMs: number;
    errorMessage: string;
  }>;
}

const EVENT_OPTIONS = [
  { id: 'booking', labelEn: 'Ticket Bookings & Issued Passes', labelFr: 'Réservations & Billets émis' },
  { id: 'volunteer', labelEn: 'Volunteer Apps & 3D Passes', labelFr: 'Bénévolat & Cartes 3D émises' },
  { id: 'withdrawal', labelEn: 'Withdrawal Requests', labelFr: 'Demandes de Retrait' },
  { id: 'member', labelEn: 'New Member Sign-Ups', labelFr: 'Nouvelles Inscriptions' },
  { id: 'message', labelEn: 'Support Messages & Alerts', labelFr: 'Messages Support & Alertes' },
];

export const AdminWebhookPanel: React.FC<AdminWebhookPanelProps> = ({
  lang,
  config,
  logs,
  loadingLogs,
  onSaveConfig,
  onRefreshLogs,
  onTestWebhook,
}) => {
  const fr = lang === 'fr';
  const [enabled, setEnabled] = useState(config.webhookEnabled !== false);
  const [url, setUrl] = useState(config.webhookUrl || '');
  const [secret, setSecret] = useState(config.webhookSecret || '');
  const [events, setEvents] = useState<string[]>(
    config.webhookEvents && config.webhookEvents.length > 0
      ? config.webhookEvents
      : ['booking', 'volunteer', 'withdrawal', 'member', 'message']
  );
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setEnabled(config.webhookEnabled !== false);
    setUrl(config.webhookUrl || '');
    setSecret(config.webhookSecret || '');
    if (config.webhookEvents && config.webhookEvents.length > 0) {
      setEvents(config.webhookEvents);
    }
  }, [config]);

  const isHttpsValid = url.trim() === '' || url.trim().startsWith('https://');

  const toggleEvent = (id: string) => {
    setEvents((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const generateSecret = () => {
    const bytes = new Uint8Array(18);
    window.crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    setSecret(`se_wh_${hex}`);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isHttpsValid) {
      setFeedback({ ok: false, text: 'Webhook URL must begin with https://' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveConfig({
        ...config,
        webhookUrl: url.trim(),
        webhookEnabled: enabled,
        webhookEvents: events,
        webhookSecret: secret.trim(),
      });
      setFeedback({
        ok: true,
        text: fr ? 'Paramètres d’automatisation enregistrés ✓' : 'Automation settings saved & active ✓',
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to save automation settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (!url.trim().startsWith('https://')) {
      setFeedback({ ok: false, text: 'Enter a valid public https:// destination URL before testing.' });
      return;
    }
    setTesting(true);
    setFeedback(null);
    try {
      const res = await onTestWebhook({ url: url.trim(), secret: secret.trim() });
      setFeedback({
        ok: res.ok,
        text: res.ok
          ? `Test delivered · HTTP ${res.statusCode} · ${res.latencyMs}ms`
          : `Test failed (${res.errorMessage || `HTTP ${res.statusCode}`}) · ${res.latencyMs}ms`,
      });
      await onRefreshLogs();
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Test request failed.',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSave}
        className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-4">
          <div>
            <div className="flex items-center gap-2 text-[#06B6D4]">
              <Webhook className="w-5 h-5" />
              <h3 className="font-serif-display text-xl sm:text-2xl text-[var(--text)]">
                {fr ? 'Automatisations en Direct' : 'Platform Automations'}
              </h3>
            </div>
            <p className="text-xs text-[var(--muted)] mt-1">
              {fr
                ? 'Connectez Slack, Discord, Zapier, Make ou n8n pour recevoir les événements en temps réel.'
                : 'Connect Slack, Discord, Zapier, Make, or n8n to receive real-time activity alerts.'}
            </p>
          </div>
          <label className="inline-flex items-center gap-2.5 text-xs font-semibold cursor-pointer select-none px-3.5 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg-alt)]">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            <span className={enabled ? 'text-[var(--accent-green)]' : 'text-[var(--muted)]'}>
              {enabled ? 'Active' : 'Paused'}
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-[var(--muted)] mb-1">
              Automation Destination URL (HTTPS)
            </label>
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://hooks.slack.com/services/... or Zapier / Make URL"
              className={`w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-alt)] border text-sm text-[var(--text)] ${
                isHttpsValid ? 'border-[var(--line)]' : 'border-red-500/70'
              }`}
            />
            {!isHttpsValid && (
              <div className="text-[11px] text-red-400 mt-1">
                Only public https:// URLs are permitted.
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs text-[var(--muted)] mb-1">
              Signing Key (Optional)
            </label>
            <div className="flex gap-2">
              <input
                type="password"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                placeholder="Optional signing key"
                className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] text-sm font-mono-num text-[var(--text)]"
              />
              <button
                type="button"
                onClick={generateSecret}
                className="shrink-0 px-3 py-2 rounded-xl border border-[var(--line)] bg-[var(--bg-alt)] text-xs text-[var(--text)] hover:border-[var(--gold)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 text-[var(--gold)]" />
                <span>Generate</span>
              </button>
            </div>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-[var(--text)]">
            {fr ? 'Événements Déclencheurs' : 'Trigger Events'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {EVENT_OPTIONS.map((ev) => {
              const checked = events.includes(ev.id);
              return (
                <label
                  key={ev.id}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                    checked
                      ? 'border-[var(--accent-green)]/50 bg-[var(--accent-green)]/10 text-[var(--text)]'
                      : 'border-[var(--line)] bg-[var(--bg-alt)] text-[var(--muted)]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleEvent(ev.id)}
                  />
                  <span>{fr ? ev.labelFr : ev.labelEn}</span>
                </label>
              );
            })}
          </div>
        </div>

        {feedback && (
          <div
            className={`px-3.5 py-2.5 rounded-xl text-xs font-medium border flex items-center gap-2 ${
              feedback.ok
                ? 'border-[var(--accent-green)]/45 bg-[var(--accent-green)]/10 text-[var(--accent-green)]'
                : 'border-red-500/45 bg-red-500/10 text-red-400'
            }`}
          >
            {feedback.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <XCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={saving || !isHttpsValid}
            className="px-5 py-2.5 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer hover:opacity-90 disabled:opacity-50"
          >
            {saving ? 'Saving…' : fr ? 'Enregistrer Automatisation' : 'Save Automation Settings'}
          </button>
          <button
            type="button"
            disabled={testing || !url.trim()}
            onClick={() => void handleTest()}
            className="px-4 py-2.5 rounded-xl border border-[var(--gold)]/55 text-[var(--gold)] bg-transparent text-xs font-semibold cursor-pointer hover:bg-[var(--gold)]/10 inline-flex items-center gap-1.5 disabled:opacity-45"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{testing ? 'Sending Test…' : 'Send Test Delivery'}</span>
          </button>
        </div>
      </form>

      {/* Delivery Logs */}
      <div className="bg-[var(--bg-card)] border border-[var(--line)] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="font-serif-display text-lg text-[var(--text)]">
              {fr ? 'Historique des Envois Automatisés' : 'Recent Automation Deliveries'}
            </h4>
            <p className="text-xs text-[var(--muted)]">
              Last {logs.length} delivery attempts recorded in platform history.
            </p>
          </div>
          <button
            type="button"
            disabled={loadingLogs}
            onClick={() => void onRefreshLogs()}
            className="px-3 py-1.5 rounded-xl border border-[var(--line)] bg-transparent text-xs text-[var(--text)] hover:border-[var(--gold)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {logs.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--muted)]">
            No automation deliveries recorded yet. Add an HTTPS destination above and send a test alert.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] text-left text-[var(--muted)]">
                  <th className="py-2.5 font-medium">Event</th>
                  <th className="py-2.5 font-medium">Host</th>
                  <th className="py-2.5 font-medium">Status</th>
                  <th className="py-2.5 font-medium">Speed</th>
                  <th className="py-2.5 font-medium">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 font-mono-num text-[var(--text)]">{log.eventKind}</td>
                    <td className="py-2.5 text-[var(--muted)]">{log.targetHost}</td>
                    <td className="py-2.5 font-mono-num">
                      {log.ok ? (
                        <span className="text-[var(--accent-green)] font-semibold">
                          OK · {log.statusCode}
                        </span>
                      ) : (
                        <span className="text-red-400 font-semibold">
                          {log.errorMessage || `FAIL · ${log.statusCode}`}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 font-mono-num text-[var(--muted)]">{log.latencyMs}ms</td>
                    <td className="py-2.5 font-mono-num text-[var(--muted)]">
                      {log.createdAt.slice(0, 19).replace('T', ' ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
