import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Calendar, CheckCircle2, MessageCircle, Send, ShieldCheck, X } from 'lucide-react';
import { getUI } from '../services/i18n';
import { Lang, SiteUser, SupportChatMessage } from '../types';

interface SupportBubbleWidgetProps {
  lang: Lang;
  open: boolean;
  onToggleOpen: (next?: boolean) => void;
  currentUser: SiteUser | null;
  messages: SupportChatMessage[];
  supportEmail?: string;
  supportPhone?: string;
  onSendUserMessage: (
    senderName: string,
    senderEmail: string,
    message: string,
    isDirectDesk?: boolean
  ) => void;
  onReceiveAssistantReply: (targetEmail: string, targetName: string, replyText: string) => void;
  onMarkUserRead: (targetEmail: string) => void;
  onQuickReserve?: () => void;
}

const QUICK_PROMPTS: Record<Lang, string[]> = {
  fr: [
    'Prochaine date à Paris ?',
    'Comment recevoir le bonus ?',
    'Comment fonctionne le Wallet ?',
  ],
  en: [
    'Next concert in Paris?',
    'How does member approval work?',
    'How does the Circle Wallet work?',
  ],
  de: [
    'Nächstes Konzert in Bern oder Paris?',
    'Wie funktioniert der Bonus?',
    'Wie funktioniert das Wallet?',
  ],
  it: [
    'Prossimo concerto a Parigi?',
    'Come funziona il bonus?',
    'Come funziona il Wallet?',
  ],
  es: [
    '¿Próximo concierto en París?',
    '¿Cómo funciona el bono?',
    '¿Cómo funciona el Wallet?',
  ],
  pt: [
    'Próximo concerto em Paris?',
    'Como funciona o bônus?',
    'Como funciona a carteira?',
  ],
};

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export const SupportBubbleWidget: React.FC<SupportBubbleWidgetProps> = ({
  lang,
  open,
  onToggleOpen,
  currentUser,
  messages,
  onSendUserMessage,
  onReceiveAssistantReply,
  onMarkUserRead,
  onQuickReserve,
}) => {
  const ui = getUI(lang);
  const fr = lang === 'fr';
  const prefersReduced = useReducedMotion();
  const [tab, setTab] = useState<'concierge' | 'direct'>('concierge');
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamingPreview, setStreamingPreview] = useState('');
  const [errorNote, setErrorNote] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  const [name, setName] = useState(currentUser?.name || '');
  const [email, setEmail] = useState(currentUser?.email || '');
  const [msg, setMsg] = useState('');
  const [directStatus, setDirectStatus] = useState('');

  const activeEmail = (currentUser?.email || email || 'guest@stephaneicher.club').toLowerCase();
  const activeName = currentUser?.name || name || (fr ? 'Visiteur' : 'Guest');

  const threadMessages = useMemo(
    () =>
      messages
        .filter((m) => m.senderEmail.toLowerCase() === activeEmail)
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    [messages, activeEmail]
  );

  const unreadCount = useMemo(
    () =>
      messages.filter(
        (m) =>
          m.senderEmail.toLowerCase() === activeEmail &&
          m.senderRole !== 'user' &&
          !m.readByUser
      ).length,
    [messages, activeEmail]
  );

  const onMarkUserReadRef = useRef(onMarkUserRead);
  onMarkUserReadRef.current = onMarkUserRead;

  useEffect(() => {
    if (open && unreadCount > 0) {
      onMarkUserReadRef.current(activeEmail);
    }
  }, [open, unreadCount, activeEmail]);

  useEffect(() => {
    if (currentUser) {
      setName(currentUser.name);
      setEmail(currentUser.email);
    }
  }, [currentUser]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [threadMessages.length, streamingPreview, open]);

  const sendLiveMessage = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || streaming) return;

    setErrorNote('');
    setInput('');
    onSendUserMessage(activeName, activeEmail, clean, false);
    setStreaming(true);
    setStreamingPreview('');

    try {
      const ctx = currentUser
        ? `Signed in member: ${currentUser.name} (${currentUser.email}), Approved: ${currentUser.approved}, Balance: ${currentUser.balance} EUR.`
        : 'Visitor on landing showcase.';

      const priorHistory = threadMessages.slice(-6).map((m) => ({
        role: m.senderRole === 'user' ? 'user' : 'model',
        text: m.message,
      }));

      const response = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: clean,
          lang,
          contextSummary: ctx,
          history: priorHistory,
        }),
      });

      if (!response.ok) {
        const errBody = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(errBody.error || `Unable to connect (${response.status})`);
      }

      const reader = response.body?.getReader();
      if (!reader) throw new Error('Connection closed.');

      const decoder = new TextDecoder();
      let buffer = '';
      let fullReply = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';

        for (const ev of events) {
          const line = ev.trim();
          if (!line.startsWith('data:')) continue;
          const payloadStr = line.slice(5).trim();
          if (!payloadStr) continue;
          const payload = JSON.parse(payloadStr) as {
            delta?: string;
            done?: boolean;
            error?: string;
          };
          if (payload.error) {
            throw new Error(payload.error);
          }
          if (payload.delta) {
            fullReply += payload.delta;
            setStreamingPreview(fullReply);
          }
        }
      }

      if (fullReply.trim()) {
        onReceiveAssistantReply(activeEmail, activeName, fullReply.trim());
      }
    } catch {
      setErrorNote(
        fr
          ? 'Votre message a bien été enregistré pour réponse rapide de notre équipe.'
          : 'Your message is saved — our Tour Team will reply shortly.'
      );
    } finally {
      setStreaming(false);
      setStreamingPreview('');
    }
  };

  const handleDirectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !msg.trim()) return;
    onSendUserMessage(name.trim(), email.trim(), msg.trim(), true);
    setMsg('');
    setDirectStatus(
      fr ? 'Message envoyé à l’équipe Management ✓' : 'Message delivered to Management ✓'
    );
    window.setTimeout(() => setDirectStatus(''), 3200);
  };

  return (
    <div className="fixed right-4 sm:right-7 bottom-20 md:bottom-7 z-[320]">
      <AnimatePresence>
        {open && (
          <motion.div
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 18, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.94 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26 }}
            className="mb-3 w-[calc(100vw-32px)] sm:w-[392px] rounded-3xl bg-[var(--bg-card)]/95 backdrop-blur-xl border border-[var(--line)] shadow-[0_26px_70px_rgba(0,0,0,0.5)] overflow-hidden flex flex-col"
          >
            {/* Modern Conversational Header */}
            <div className="px-4 py-3.5 bg-[var(--bg-alt)]/85 border-b border-[var(--line)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-[var(--gold)] text-[#0a0a0c] flex items-center justify-center shrink-0 font-serif-display font-bold text-sm shadow-sm">
                  SE
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--text)] leading-tight truncate">
                    {ui.conciergeTitle}
                  </div>
                  <div className="text-[11px] text-[var(--muted)] leading-tight mt-0.5 truncate">
                    {fr ? 'Équipe Tournée & Support Cercle' : 'Tour Desk & Member Support'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onToggleOpen(false)}
                aria-label="Close Concierge Chat"
                className="w-8 h-8 rounded-xl bg-transparent border border-transparent hover:border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Clean Segmented Tabs */}
            <div className="p-1.5 bg-[var(--bg-alt)]/50 border-b border-[var(--line)] grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setTab('concierge')}
                className={`py-1.5 rounded-xl text-xs font-medium cursor-pointer border-0 transition-all ${
                  tab === 'concierge'
                    ? 'bg-[var(--bg-card)] text-[var(--text)] font-semibold shadow-sm border border-[var(--line)]'
                    : 'bg-transparent text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {fr ? 'Messages' : 'Messages'}
              </button>
              <button
                type="button"
                onClick={() => setTab('direct')}
                className={`py-1.5 rounded-xl text-xs font-medium cursor-pointer border-0 transition-all ${
                  tab === 'direct'
                    ? 'bg-[var(--bg-card)] text-[var(--text)] font-semibold shadow-sm border border-[var(--line)]'
                    : 'bg-transparent text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {fr ? 'Nouvelle Demande' : 'Direct Request'}
              </button>
            </div>

            {tab === 'concierge' ? (
              <>
                <div
                  ref={scrollRef}
                  className="px-4 py-4 h-[290px] overflow-y-auto space-y-3.5 text-xs sm:text-[13px] bg-[var(--bg)]/35"
                >
                  {/* Welcome Greeting Bubble */}
                  <div className="flex items-end gap-2">
                    <div className="w-6 h-6 rounded-full bg-[var(--gold)]/20 border border-[var(--gold)]/40 text-[var(--gold)] flex items-center justify-center text-[10px] font-bold shrink-0">
                      SE
                    </div>
                    <div className="max-w-[82%] space-y-1">
                      <div className="rounded-2xl rounded-bl-sm px-3.5 py-2.5 bg-[var(--bg-card)] border border-[var(--line)] text-[var(--text)] leading-relaxed shadow-sm">
                        {fr
                          ? 'Bonjour — bienvenue sur le support Stephan Eicher Circle. Posez vos questions sur les concerts, votre Wallet ou vos pass.'
                          : 'Hello — welcome to Stephan Eicher Circle support. Ask anything about tour dates, your Wallet, or concert passes.'}
                      </div>
                    </div>
                  </div>

                  {threadMessages.map((turn) => {
                    const isUser = turn.senderRole === 'user';
                    const isAdmin = turn.senderRole === 'admin';
                    return (
                      <div
                        key={turn.id}
                        className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                      >
                        {!isUser && (
                          <div className="flex items-center gap-1.5 text-[10px] font-medium text-[var(--muted)] mb-1 px-1">
                            {isAdmin && (
                              <ShieldCheck className="w-3 h-3 text-[var(--accent-green)]" />
                            )}
                            <span className={isAdmin ? 'text-[var(--accent-green)] font-semibold' : ''}>
                              {isAdmin
                                ? fr ? 'Équipe Management' : 'Management Team'
                                : fr ? 'Assistant Cercle' : 'Circle Desk'}
                            </span>
                            {turn.createdAt && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono-num">{formatMessageTime(turn.createdAt)}</span>
                              </>
                            )}
                          </div>
                        )}

                        <div
                          className={`max-w-[84%] rounded-2xl px-3.5 py-2.5 leading-relaxed whitespace-pre-wrap shadow-sm ${
                            isUser
                              ? 'bg-[var(--gold)] text-[#0a0a0c] font-medium rounded-br-sm'
                              : isAdmin
                                ? 'bg-[var(--accent-green)]/12 border border-[var(--accent-green)]/35 text-[var(--text)] rounded-bl-sm'
                                : 'bg-[var(--bg-card)] border border-[var(--line)] text-[var(--text)] rounded-bl-sm'
                          }`}
                        >
                          {turn.message}
                        </div>

                        {isUser && turn.createdAt && (
                          <span className="text-[10px] font-mono-num text-[var(--muted)] mt-1 px-1">
                            {formatMessageTime(turn.createdAt)}
                          </span>
                        )}
                      </div>
                    );
                  })}

                  {streaming && (
                    <div className="flex items-end gap-2">
                      <div className="w-6 h-6 rounded-full bg-[var(--gold)]/20 border border-[var(--gold)]/40 text-[var(--gold)] flex items-center justify-center text-[10px] font-bold shrink-0">
                        SE
                      </div>
                      <div className="max-w-[82%] rounded-2xl rounded-bl-sm px-3.5 py-2.5 bg-[var(--bg-card)] border border-[var(--line)] text-[var(--text)] leading-relaxed shadow-sm">
                        {streamingPreview || (
                          <span className="text-[var(--muted)]">
                            {fr ? 'Rédaction en cours…' : 'Typing response…'}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {errorNote && (
                    <div className="p-3 rounded-2xl bg-[var(--gold)]/12 border border-[var(--gold)]/35 text-xs text-[var(--text)]">
                      {errorNote}
                    </div>
                  )}
                </div>

                {/* Compact Suggested Quick Replies */}
                <div className="px-3.5 py-2 border-t border-[var(--line)]/60 flex items-center gap-1.5 overflow-x-auto bg-[var(--bg-alt)]/35">
                  {(QUICK_PROMPTS[lang] || QUICK_PROMPTS.en).map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={streaming}
                      onClick={() => void sendLiveMessage(q)}
                      className="px-2.5 py-1 rounded-full bg-[var(--bg-card)] border border-[var(--line)] hover:border-[var(--gold)] text-[11px] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {q}
                    </button>
                  ))}
                  {onQuickReserve && (
                    <button
                      type="button"
                      onClick={onQuickReserve}
                      className="px-2.5 py-1 rounded-full bg-[var(--gold)]/15 border border-[var(--gold)]/40 text-[11px] font-medium text-[var(--gold)] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Calendar className="w-3 h-3" />
                      <span>{ui.reserveBtn}</span>
                    </button>
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendLiveMessage(input);
                  }}
                  className="p-3 bg-[var(--bg-card)] border-t border-[var(--line)] flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder={ui.conciergePlaceholder}
                    disabled={streaming}
                    className="flex-1 bg-[var(--bg-alt)] border border-[var(--line)] rounded-full px-4 py-2 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                  />
                  <button
                    type="submit"
                    disabled={streaming || !input.trim()}
                    aria-label="Send message"
                    className="w-9 h-9 rounded-full bg-[var(--gold)] text-[#0a0a0c] flex items-center justify-center border-0 cursor-pointer disabled:opacity-45 shrink-0 transition hover:opacity-90"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </>
            ) : (
              <form onSubmit={handleDirectSubmit} className="p-4 space-y-3">
                <p className="text-xs text-[var(--muted)] leading-relaxed">
                  {fr
                    ? 'Envoyez une demande privée à notre équipe. Vous recevrez la réponse directement dans ce fil de discussion.'
                    : 'Send a private note to our Tour Management team. Replies appear right inside this thread.'}
                </p>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={fr ? 'Votre nom' : 'Your name'}
                  required
                  className="w-full bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl px-3.5 py-2.5 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="your.name@email.com"
                  required
                  className="w-full bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl px-3.5 py-2.5 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--gold)]"
                />
                <textarea
                  rows={4}
                  value={msg}
                  onChange={(e) => setMsg(e.target.value)}
                  placeholder={
                    fr ? 'Votre demande au management…' : 'How can our management team assist?'
                  }
                  required
                  className="w-full bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl px-3.5 py-2.5 text-xs text-[var(--text)] focus:outline-none focus:border-[var(--gold)] resize-none"
                />
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer inline-flex items-center justify-center gap-2 hover:opacity-90 transition"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{fr ? 'Envoyer la demande' : 'Send Direct Message'}</span>
                </button>
                {directStatus && (
                  <div className="flex items-center justify-center gap-1.5 text-xs text-[var(--accent-green)] font-medium pt-1">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{directStatus}</span>
                  </div>
                )}
              </form>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Interactive Floating Animated Chat Bubble with Unread Badge */}
      <div className="flex justify-end">
        <motion.button
          type="button"
          onClick={() => onToggleOpen()}
          aria-label="Open Live Chat Bubble"
          animate={
            prefersReduced
              ? undefined
              : {
                  y: [0, -5, 0],
                  transition: { duration: 2.8, repeat: Infinity, ease: 'easeInOut' },
                }
          }
          whileHover={prefersReduced ? undefined : { scale: 1.08 }}
          whileTap={{ scale: 0.94 }}
          className="relative w-14 h-14 rounded-full border-2 border-[#e0c9a8]/80 text-[#0a0a0c] shadow-[0_14px_34px_rgba(201,168,124,0.45)] cursor-pointer flex items-center justify-center"
          style={{ background: 'linear-gradient(135deg, #c9a87c, #f2dbb5)' }}
        >
          {open ? <X className="w-6 h-6" /> : <MessageCircle className="w-6 h-6" />}

          {unreadCount > 0 && !open && (
            <motion.span
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              className="absolute -top-1.5 -right-1.5 min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#ff2e63] text-white font-mono-num text-[11px] font-bold flex items-center justify-center shadow-lg border-2 border-[var(--bg)]"
            >
              {unreadCount}
            </motion.span>
          )}
        </motion.button>
      </div>
    </div>
  );
};
