import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Calendar,
  CreditCard,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  ShieldCheck,
  Sparkles,
  Ticket,
  Trophy,
  User,
  X,
  Zap,
} from 'lucide-react';
import {
  PUBLIC_SUPPORT_EMAIL,
  PUBLIC_SUPPORT_PHONE,
  REF_IMAGES,
  TOUR_DATES,
} from '../services/refData';
import * as api from '../services/api';
import { Lang, TourDateItem } from '../types';
import { useAccessibleModal } from '../hooks/useAccessibleModal';

interface AuthModalProps {
  open: boolean;
  initialTab?: 'login' | 'register';
  lang: Lang;
  supportEmail?: string;
  supportPhone?: string;
  onClose: () => void;
  onLoginSubmit: (email: string, password: string) => Promise<{ ok: boolean; error?: string; pending?: boolean }>;
  onRegisterSubmit: (
    name: string,
    email: string,
    password: string,
    city: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onGoogleSignIn?: () => Promise<{ ok: boolean; error?: string; pending?: boolean }>;
  onPasswordResetEmail?: (email: string) => Promise<{ ok: boolean; message?: string; error?: string }>;
  onOpenAdminDesk?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialTab = 'login',
  lang,
  supportEmail = PUBLIC_SUPPORT_EMAIL,
  supportPhone = PUBLIC_SUPPORT_PHONE,
  onClose,
  onLoginSubmit,
  onRegisterSubmit,
  onGoogleSignIn,
  onPasswordResetEmail,
  onOpenAdminDesk,
}) => {
  const fr = lang === 'fr';
  const prefersReduced = useReducedMotion();
  const [tab, setTab] = useState<'login' | 'register' | 'forgot'>(initialTab);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [showLoginPass, setShowLoginPass] = useState(false);

  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regCity, setRegCity] = useState('');
  const [regPass, setRegPass] = useState('');
  const [showRegPass, setShowRegPass] = useState(false);

  // Password recovery state
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotStep, setForgotStep] = useState<'request' | 'verify'>('request');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryNewPass, setRecoveryNewPass] = useState('');
  const [showRecoveryPass, setShowRecoveryPass] = useState(false);

  const [busy, setBusy] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'err' | 'ok' | 'warn';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setFeedback(null);
      setBusy(false);
      setForgotStep('request');
      setRecoveryCode('');
      setRecoveryNewPass('');
    }
  }, [open, initialTab]);

  useAccessibleModal(open, onClose);

  if (!open) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!loginEmail.trim() || !loginPass.trim()) {
      setFeedback({
        type: 'err',
        text: fr ? 'Veuillez saisir votre email et mot de passe.' : 'Please enter your email and password.',
      });
      return;
    }
    setBusy(true);
    const res = await onLoginSubmit(loginEmail.trim(), loginPass.trim());
    setBusy(false);
    if (!res.ok) {
      setFeedback({
        type: res.pending ? 'warn' : 'err',
        text: res.error || (fr ? 'Identifiants invalides.' : 'Invalid email or password.'),
      });
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const name = regName.trim();
    const email = regEmail.trim();
    const city = regCity.trim() || 'Paris';
    const pass = regPass.trim();

    if (!name || !email || pass.length < 6) {
      setFeedback({
        type: 'err',
        text: fr
          ? 'Veuillez renseigner votre nom, un email valide et un mot de passe (6+ caractères).'
          : 'Please enter your name, a valid email, and a password with at least 6 characters.',
      });
      return;
    }

    setBusy(true);
    const res = await onRegisterSubmit(name, email, pass, city);
    setBusy(false);
    if (!res.ok) {
      setFeedback({
        type: 'err',
        text: res.error || (fr ? 'Inscription impossible.' : 'Registration failed.'),
      });
      return;
    }
    setRegName('');
    setRegEmail('');
    setRegCity('');
    setRegPass('');
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const cleanEmail = forgotEmail.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setFeedback({
        type: 'err',
        text: fr ? 'Veuillez saisir une adresse email valide.' : 'Please enter a valid email address.',
      });
      return;
    }
    setBusy(true);
    try {
      if (onPasswordResetEmail) {
        const res = await onPasswordResetEmail(cleanEmail);
        if (!res.ok) {
          throw new Error(res.error || 'Unable to send reset email.');
        }
        setFeedback({
          type: 'ok',
          text:
            res.message ||
            (fr
              ? 'Un lien de réinitialisation a été envoyé à votre adresse email.'
              : 'We have sent a password reset link to your email address. Please check your inbox.'),
        });
        return;
      }
      const res = await api.requestPasswordReset(cleanEmail);
      setForgotStep('verify');
      setFeedback({
        type: 'ok',
        text: res.message,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to send password reset email.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!/^\d{6}$/.test(recoveryCode.trim())) {
      setFeedback({
        type: 'err',
        text: fr ? 'Saisissez le code à 6 chiffres.' : 'Enter the 6-digit recovery code.',
      });
      return;
    }
    if (recoveryNewPass.trim().length < 6) {
      setFeedback({
        type: 'err',
        text: fr ? 'Le nouveau mot de passe doit contenir au moins 6 caractères.' : 'New password must be at least 6 characters.',
      });
      return;
    }
    setBusy(true);
    try {
      const res = await api.confirmPasswordReset({
        email: forgotEmail.trim(),
        code: recoveryCode.trim(),
        newPassword: recoveryNewPass.trim(),
      });
      setLoginEmail(forgotEmail.trim());
      setLoginPass('');
      setRecoveryCode('');
      setRecoveryNewPass('');
      setForgotStep('request');
      setTab('login');
      setFeedback({
        type: 'ok',
        text: res.message,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to reset password.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[330] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 sm:p-5"
        style={{ perspective: 1200 }}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <motion.div
          initial={
            prefersReduced
              ? { opacity: 1 }
              : { opacity: 0, rotateX: 14, rotateY: -8, scale: 0.94, y: 24 }
          }
          animate={{ opacity: 1, rotateX: 0, rotateY: 0, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 16 }}
          transition={{ type: 'spring', stiffness: 260, damping: 24 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-modal-title"
          className="relative bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl p-6 sm:p-8 w-full max-w-[460px] max-h-[92dvh] overflow-y-auto overscroll-contain shadow-[0_32px_90px_rgba(0,0,0,0.65)]"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 w-48 h-48 rounded-full opacity-20 blur-2xl"
            style={{ background: 'var(--gold)' }}
          />

          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="absolute top-4 right-4 w-9 h-9 rounded-full bg-[var(--bg-alt)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="mb-5">
            <h2
              id="auth-modal-title"
              className="text-[11px] uppercase tracking-[0.14em] text-[var(--gold)] font-semibold mb-1"
            >
              Stephan Eicher · Member Pass
            </h2>
            <div className="grid grid-cols-2 gap-1.5 bg-[var(--bg-alt)] p-1 rounded-2xl border border-[var(--line)] mt-3">
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setFeedback(null);
                }}
                className={`min-h-[40px] rounded-xl text-xs font-semibold cursor-pointer border-0 transition-all ${
                  tab === 'login'
                    ? 'bg-[var(--gold)] text-[#0a0a0c] shadow'
                    : 'bg-transparent text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {fr ? 'Connexion' : 'Sign In'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('register');
                  setFeedback(null);
                }}
                className={`min-h-[40px] rounded-xl text-xs font-semibold cursor-pointer border-0 transition-all ${
                  tab === 'register'
                    ? 'bg-[var(--gold)] text-[#0a0a0c] shadow'
                    : 'bg-transparent text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {fr ? 'Créer un compte' : 'Create Account'}
              </button>
            </div>
          </div>

          {feedback && (
            <div
              role="alert"
              className={`mb-4 px-3.5 py-2.5 rounded-xl text-xs border leading-relaxed ${
                feedback.type === 'err'
                  ? 'bg-red-500/15 border-red-500/45 text-red-400'
                  : feedback.type === 'warn'
                    ? 'bg-amber-500/15 border-amber-500/45 text-amber-300'
                    : 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
              }`}
            >
              <div>{feedback.text}</div>
              {feedback.type === 'err' &&
                tab === 'login' &&
                onOpenAdminDesk &&
                (loginEmail.trim().toLowerCase() === 'martinantoinede@gmail.com' ||
                  loginEmail.trim().toLowerCase() === 'admin') && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenAdminDesk();
                    }}
                    className="mt-2 inline-flex items-center gap-1 rounded-lg bg-[var(--gold)] px-3 py-1.5 text-[11px] font-semibold text-[#0a0a0c] border-0 cursor-pointer hover:opacity-90"
                  >
                    {fr ? 'Aller au Bureau Management →' : 'Go to Management Desk →'}
                  </button>
                )}
            </div>
          )}

          <AnimatePresence mode="wait">
            {tab === 'login' ? (
              <motion.form
                key="auth-login"
                initial={prefersReduced ? { opacity: 1 } : { opacity: 0, rotateY: -10 }}
                animate={{ opacity: 1, rotateY: 0 }}
                exit={{ opacity: 0, rotateY: 10 }}
                transition={{ duration: 0.22 }}
                onSubmit={(e) => void handleLogin(e)}
                className="space-y-4"
              >
                <div>
                  <label className="block text-[11px] tracking-[0.06em] uppercase text-[var(--muted)] mb-1.5">
                    Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="your.name@email.com"
                      required
                      className="w-full min-h-[44px] pl-10 pr-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-[var(--text)] text-sm focus:outline-none focus:border-[var(--gold)]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] tracking-[0.06em] uppercase text-[var(--muted)] mb-1.5">
                    {fr ? 'Mot de passe' : 'Password'}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showLoginPass ? 'text' : 'password'}
                      value={loginPass}
                      onChange={(e) => setLoginPass(e.target.value)}
                      placeholder="••••••••"
                      required
                      className="w-full min-h-[44px] pl-10 pr-10 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-[var(--text)] text-sm focus:outline-none focus:border-[var(--gold)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPass((v) => !v)}
                      aria-label={showLoginPass ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)] bg-transparent border-0 cursor-pointer"
                    >
                      {showLoginPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                  <button
                    type="button"
                    onClick={() => {
                      setForgotEmail(loginEmail.trim());
                      setForgotStep('request');
                      setFeedback(null);
                      setTab('forgot');
                    }}
                    className="bg-transparent border-0 p-0 text-[var(--muted)] hover:text-[var(--gold)] hover:underline cursor-pointer"
                  >
                    {fr ? 'Mot de passe oublié ?' : 'Forgot password?'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFeedback(null);
                      setTab('register');
                    }}
                    className="bg-transparent border-0 p-0 text-[var(--gold)] hover:underline cursor-pointer"
                  >
                    {fr ? 'Pas encore inscrit ? Créer un compte →' : 'New member? Create an account →'}
                  </button>
                </div>

                <div className="flex gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-transparent border border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)] text-sm cursor-pointer"
                  >
                    {fr ? 'Annuler' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold hover:opacity-95 border-0 text-sm cursor-pointer disabled:opacity-55"
                  >
                    {busy ? (fr ? 'Vérification…' : 'Signing in…') : fr ? 'Se connecter' : 'Log in'}
                  </button>
                </div>

                {onGoogleSignIn && (
                  <div className="pt-2 space-y-2.5">
                    <div className="flex items-center gap-3 text-[10px] uppercase tracking-[0.12em] text-[var(--muted)]">
                      <span className="h-px flex-1 bg-[var(--line)]" />
                      <span>{fr ? 'ou' : 'or'}</span>
                      <span className="h-px flex-1 bg-[var(--line)]" />
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setFeedback(null);
                        setBusy(true);
                        const res = await onGoogleSignIn();
                        setBusy(false);
                        if (!res.ok) {
                          setFeedback({
                            type: res.pending ? 'warn' : 'err',
                            text: res.error || (fr ? 'Connexion Google impossible.' : 'Google sign-in could not be completed.'),
                          });
                        }
                      }}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] hover:border-[var(--gold)]/60 text-[var(--text)] text-xs font-semibold inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-55 transition-colors"
                    >
                      <span className="w-4 h-4 rounded-full bg-white text-[#111] font-bold text-[10px] inline-flex items-center justify-center">
                        G
                      </span>
                      <span>{fr ? 'Continuer avec Google' : 'Continue with Google'}</span>
                    </button>
                  </div>
                )}
              </motion.form>
            ) : tab === 'forgot' ? (
              <motion.div
                key="auth-forgot"
                initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="space-y-4"
              >
                <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-3.5 flex items-start gap-3">
                  <KeyRound className="w-4 h-4 text-[var(--gold)] shrink-0 mt-0.5" />
                  <div className="text-xs text-[var(--muted)] leading-relaxed">
                    {forgotStep === 'request'
                      ? fr
                        ? 'Entrez votre email pour recevoir un code de récupération à 6 chiffres et alerter le support.'
                        : 'Enter your member email to issue a 6-digit recovery code and alert the support desk.'
                      : fr
                        ? 'Saisissez le code à 6 chiffres reçu puis définissez votre nouveau mot de passe.'
                        : 'Enter the 6-digit code sent to your inbox and set your new password below.'}
                  </div>
                </div>

                {forgotStep === 'request' ? (
                  <form onSubmit={(e) => void handleRequestReset(e)} className="space-y-4">
                    <div>
                      <label className="block text-[11px] tracking-[0.06em] uppercase text-[var(--muted)] mb-1.5">
                        {fr ? 'Email du compte' : 'Account Email'}
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="email"
                          value={forgotEmail}
                          onChange={(e) => setForgotEmail(e.target.value)}
                          placeholder="your.name@email.com"
                          required
                          className="w-full min-h-[44px] pl-10 pr-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-[var(--text)] text-sm focus:outline-none focus:border-[var(--gold)]"
                        />
                      </div>
                    </div>

                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setFeedback(null);
                          setTab('login');
                        }}
                        className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-transparent border border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)] text-sm cursor-pointer"
                      >
                        {fr ? '← Connexion' : '← Back'}
                      </button>
                      <button
                        type="submit"
                        disabled={busy}
                        className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold hover:opacity-95 border-0 text-sm cursor-pointer disabled:opacity-55"
                      >
                        {busy
                          ? fr
                            ? 'Envoi…'
                            : 'Sending…'
                          : fr
                            ? 'Envoyer le code'
                            : 'Send Recovery Code'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={(e) => void handleConfirmReset(e)} className="space-y-3.5">
                    <div>
                      <label className="block text-[11px] tracking-[0.06em] uppercase text-[var(--muted)] mb-1">
                        {fr ? 'Code à 6 chiffres' : '6-Digit Recovery Code'}
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={recoveryCode}
                        onChange={(e) => setRecoveryCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="123456"
                        required
                        className="w-full min-h-[44px] px-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-[var(--text)] text-center font-mono-num tracking-[0.35em] text-base focus:outline-none focus:border-[var(--gold)]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] tracking-[0.06em] uppercase text-[var(--muted)] mb-1">
                        {fr ? 'Nouveau mot de passe (6+)' : 'New Password (6+ chars)'}
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type={showRecoveryPass ? 'text' : 'password'}
                          value={recoveryNewPass}
                          onChange={(e) => setRecoveryNewPass(e.target.value)}
                          placeholder="••••••"
                          required
                          className="w-full min-h-[44px] pl-10 pr-10 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-[var(--text)] text-sm focus:outline-none focus:border-[var(--gold)]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowRecoveryPass((v) => !v)}
                          aria-label={showRecoveryPass ? 'Hide password' : 'Show password'}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)] bg-transparent border-0 cursor-pointer"
                        >
                          {showRecoveryPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px]">
                      <button
                        type="button"
                        onClick={() => setForgotStep('request')}
                        className="bg-transparent border-0 p-0 text-[var(--muted)] hover:text-[var(--gold)] cursor-pointer"
                      >
                        {fr ? 'Renvoyer un code' : 'Request another code'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFeedback(null);
                          setTab('login');
                        }}
                        className="bg-transparent border-0 p-0 text-[var(--gold)] hover:underline cursor-pointer"
                      >
                        {fr ? 'Retour connexion' : 'Back to Sign In'}
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={busy}
                      className="w-full min-h-[44px] py-2.5 rounded-xl bg-[var(--accent-green)] text-[#0a0a0c] font-semibold hover:opacity-95 border-0 text-sm cursor-pointer disabled:opacity-55"
                    >
                      {busy
                        ? fr
                          ? 'Mise à jour…'
                          : 'Updating Password…'
                        : fr
                          ? 'Réinitialiser le mot de passe'
                          : 'Update Password & Sign In'}
                    </button>
                  </form>
                )}

                <div className="pt-2 border-t border-[var(--line)] text-[11px] text-[var(--muted)] leading-relaxed">
                  {fr
                    ? 'La réinitialisation envoie un code de vérification sécurisé et avertit notre équipe en arrière-plan.'
                    : 'Submitting requests a secure verification code and alerts our support team automatically in the background.'}
                </div>
              </motion.div>
            ) : (
              <motion.form
                key="auth-register"
                initial={prefersReduced ? { opacity: 1 } : { opacity: 0, rotateY: 10 }}
                animate={{ opacity: 1, rotateY: 0 }}
                exit={{ opacity: 0, rotateY: -10 }}
                transition={{ duration: 0.22 }}
                onSubmit={(e) => void handleRegister(e)}
                className="space-y-3.5"
              >
                <div>
                  <label className="block text-[11px] tracking-[0.06em] uppercase text-[var(--muted)] mb-1">
                    {fr ? 'Nom complet' : 'Full Name'}
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder={fr ? 'Votre nom complet' : 'Your full name'}
                      required
                      className="w-full min-h-[44px] pl-10 pr-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-[var(--text)] text-sm focus:outline-none focus:border-[var(--gold)]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] tracking-[0.06em] uppercase text-[var(--muted)] mb-1">
                    Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="your.name@email.com"
                      required
                      className="w-full min-h-[44px] pl-10 pr-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-[var(--text)] text-sm focus:outline-none focus:border-[var(--gold)]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] tracking-[0.06em] uppercase text-[var(--muted)] mb-1">
                      {fr ? 'Ville' : 'City'}
                    </label>
                    <div className="relative">
                      <MapPin className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={regCity}
                        onChange={(e) => setRegCity(e.target.value)}
                        placeholder="Bern / Paris"
                        className="w-full min-h-[44px] pl-10 pr-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-[var(--text)] text-sm focus:outline-none focus:border-[var(--gold)]"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] tracking-[0.06em] uppercase text-[var(--muted)] mb-1">
                      {fr ? 'Mot de passe' : 'Password'}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type={showRegPass ? 'text' : 'password'}
                        value={regPass}
                        onChange={(e) => setRegPass(e.target.value)}
                        placeholder="••••••"
                        required
                        className="w-full min-h-[44px] pl-10 pr-9 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-[var(--text)] text-sm focus:outline-none focus:border-[var(--gold)]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPass((v) => !v)}
                        aria-label={showRegPass ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)] bg-transparent border-0 cursor-pointer"
                      >
                        {showRegPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-transparent border border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)] text-sm cursor-pointer"
                  >
                    {fr ? 'Annuler' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold hover:opacity-95 border-0 text-sm cursor-pointer disabled:opacity-55"
                  >
                    {busy ? (fr ? 'Création…' : 'Creating…') : fr ? 'Rejoindre' : 'Join Now'}
                  </button>
                </div>

                {onGoogleSignIn && (
                  <div className="pt-2 space-y-2.5">
                    <div className="flex items-center gap-3 text-[10px] uppercase tracking-[0.12em] text-[var(--muted)]">
                      <span className="h-px flex-1 bg-[var(--line)]" />
                      <span>{fr ? 'ou' : 'or'}</span>
                      <span className="h-px flex-1 bg-[var(--line)]" />
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setFeedback(null);
                        setBusy(true);
                        const res = await onGoogleSignIn();
                        setBusy(false);
                        if (!res.ok) {
                          setFeedback({
                            type: res.pending ? 'warn' : 'err',
                            text: res.error || (fr ? 'Inscription Google impossible.' : 'Google sign-up could not be completed.'),
                          });
                        }
                      }}
                      className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] hover:border-[var(--gold)]/60 text-[var(--text)] text-xs font-semibold inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-55 transition-colors"
                    >
                      <span className="w-4 h-4 rounded-full bg-white text-[#111] font-bold text-[10px] inline-flex items-center justify-center">
                        G
                      </span>
                      <span>{fr ? 'S’inscrire avec Google' : 'Sign up with Google'}</span>
                    </button>
                  </div>
                )}
              </motion.form>
            )}
          </AnimatePresence>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

const TIER_BASE_PRICES: Record<string, number> = {
  'Soirée de Gala & Rencontre': 185,
  'Carré Or Acoustique': 115,
  'Avant-Scène & Salon Privé': 240,
  'Résidence Helvétique': 145,
};

interface BookingModalProps {
  open: boolean;
  lang: Lang;
  tourDates?: TourDateItem[];
  initialDate?: string;
  initialVenue?: string;
  initialTier?: string;
  onClose: () => void;
  onSubmitBooking: (
    date: string,
    venue: string,
    tier: string,
    extras: { quantity: number; priceEur: number; paymentReference: string }
  ) => void;
}

export const BookingModal: React.FC<BookingModalProps> = ({
  open,
  lang,
  tourDates,
  initialDate = '',
  initialVenue = '',
  initialTier = 'Soirée de Gala & Rencontre',
  onClose,
  onSubmitBooking,
}) => {
  const activeTourDates = React.useMemo(
    () => (tourDates && tourDates.length > 0 ? tourDates : TOUR_DATES),
    [tourDates]
  );
  const prefersReduced = useReducedMotion();
  const [date, setDate] = useState(initialDate);
  const [venue, setVenue] = useState(initialVenue);
  const [tier, setTier] = useState(initialTier);
  const [seats, setSeats] = useState(2);
  const [unitPriceEur, setUnitPriceEur] = useState<number>(activeTourDates[0].priceEur || 115);
  const [paymentRef, setPaymentRef] = useState('');
  const [error, setError] = useState('');
  const activeTourDatesRef = React.useRef(activeTourDates);
  activeTourDatesRef.current = activeTourDates;

  useEffect(() => {
    if (open) {
      const list = activeTourDatesRef.current;
      const matched =
        list.find((t) => t.venue === initialVenue || t.date === initialDate) || list[0];
      setDate(initialDate || matched.date);
      setVenue(initialVenue || matched.venue);
      setTier(initialTier || matched.tier);
      setSeats(2);
      setUnitPriceEur(matched.priceEur || TIER_BASE_PRICES[initialTier || matched.tier] || 115);
      setPaymentRef('');
      setError('');
    }
  }, [open, initialDate, initialVenue, initialTier]);

  useAccessibleModal(open, onClose);

  if (!open) return null;

  const fr = lang === 'fr';
  const totalEur = Math.max(0, unitPriceEur * seats);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!date || !venue.trim()) {
      setError(
        fr ? 'Veuillez remplir la date et le lieu.' : 'Please fill in the date and venue.'
      );
      return;
    }
    onSubmitBooking(date, venue.trim(), `${tier} · ${seats} ${seats > 1 ? 'places' : 'place'}`, {
      quantity: seats,
      priceEur: totalEur,
      paymentReference: paymentRef.trim(),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[330] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 sm:p-5 overflow-y-auto"
      style={{ perspective: 1100 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, rotateX: 10, scale: 0.94, y: 20 }}
        animate={{ opacity: 1, rotateX: 0, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 280, damping: 24 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-modal-title"
        className="relative bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl p-6 sm:p-8 w-full max-w-[490px] max-h-[92dvh] overflow-y-auto overscroll-contain shadow-[0_32px_90px_rgba(0,0,0,0.65)] my-auto"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close booking modal"
          className="absolute top-4 right-4 w-9 h-9 rounded-full bg-[var(--bg-alt)] border border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)] flex items-center justify-center cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <h3 id="booking-modal-title" className="font-serif-display text-2xl mb-2 text-[var(--text)]">
          {fr ? (
            <>
              Nouvelle <span className="text-[var(--gold)]">réservation</span>
            </>
          ) : (
            <>
              Concert <span className="text-[var(--gold)]">reservation</span>
            </>
          )}
        </h3>
        <p className="text-xs text-[var(--muted)] mb-4">
          {fr
            ? 'Sélectionnez une date et vérifiez le total avant envoi au Management.'
            : 'Choose a tour stop, ticket quantity, and review your live total.'}
        </p>

        <div className="flex flex-wrap gap-1.5 mb-4">
          {activeTourDates.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setDate(t.date);
                setVenue(t.venue);
                setTier(t.tier);
                setUnitPriceEur(t.priceEur || TIER_BASE_PRICES[t.tier] || 115);
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] border cursor-pointer transition-colors ${
                venue === t.venue
                  ? 'bg-[var(--gold)] text-[#0a0a0c] border-[var(--gold)] font-semibold'
                  : 'bg-[var(--bg-alt)] text-[var(--muted)] border-[var(--line)] hover:text-[var(--text)]'
              }`}
            >
              {t.city} · €{t.priceEur}
            </button>
          ))}
        </div>

        {error && (
          <div className="mb-4 px-3.5 py-2 rounded-xl text-xs border bg-red-500/15 border-red-500/45 text-red-400">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] tracking-[0.06em] uppercase text-[var(--muted)] mb-1">
                {fr ? 'Date du concert' : 'Concert date'}
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full min-h-[44px] pl-9 pr-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-[var(--text)] text-sm focus:outline-none focus:border-[var(--gold)]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] tracking-[0.06em] uppercase text-[var(--muted)] mb-1">
                {fr ? 'Places' : 'Tickets'}
              </label>
              <div className="relative">
                <Ticket className="w-4 h-4 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  value={seats}
                  onChange={(e) => setSeats(Number(e.target.value))}
                  className="w-full min-h-[44px] pl-9 pr-3 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-[var(--text)] text-sm focus:outline-none focus:border-[var(--gold)]"
                >
                  {[1, 2, 3, 4, 6].map((n) => (
                    <option key={n} value={n}>
                      {n} {fr ? (n > 1 ? 'billets' : 'billet') : n > 1 ? 'tickets' : 'ticket'}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[11px] tracking-[0.06em] uppercase text-[var(--muted)] mb-1">
              {fr ? 'Lieu / Salle' : 'Venue'}
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="Olympia, Paris"
                className="w-full min-h-[44px] pl-10 pr-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-[var(--text)] text-sm focus:outline-none focus:border-[var(--gold)]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] tracking-[0.06em] uppercase text-[var(--muted)] mb-1">
              {fr ? 'Formule' : 'Experience Tier'}
            </label>
            <div className="relative">
              <Sparkles className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <select
                value={tier}
                onChange={(e) => {
                  const val = e.target.value;
                  setTier(val);
                  if (TIER_BASE_PRICES[val]) setUnitPriceEur(TIER_BASE_PRICES[val]);
                }}
                className="w-full min-h-[44px] pl-10 pr-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-[var(--text)] text-sm focus:outline-none focus:border-[var(--gold)]"
              >
                <option value="Soirée de Gala & Rencontre">Soirée de Gala &amp; Rencontre (€185)</option>
                <option value="Carré Or Acoustique">Carré Or Acoustique (€115)</option>
                <option value="Avant-Scène & Salon Privé">Avant-Scène &amp; Salon Privé (€240)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] tracking-[0.06em] uppercase text-[var(--muted)] mb-1">
              {fr ? 'Référence de paiement (optionnel)' : 'Payment Reference / Transfer Note (optional)'}
            </label>
            <div className="relative">
              <CreditCard className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
                placeholder={fr ? 'Ex: PAIEMENT-SE-2027' : 'e.g. SE-PAY-2027 (leave blank to pay on confirmation)'}
                className="w-full min-h-[44px] pl-10 pr-3.5 py-2 bg-[var(--bg-alt)] border border-[var(--line)] rounded-xl text-[var(--text)] text-sm focus:outline-none focus:border-[var(--gold)]"
              />
            </div>
          </div>

          {/* Live Calculated Pricing Summary */}
          <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--gold)]/30 px-4 py-3 flex items-center justify-between">
            <div className="text-xs text-[var(--muted)]">
              <div className="font-mono-num">
                {seats} × €{unitPriceEur.toLocaleString('en-US')}
              </div>
              <div className="text-[11px]">
                {paymentRef.trim()
                  ? fr
                    ? 'Paiement déclaré pour vérification'
                    : 'Payment ref will be sent for confirmation'
                  : fr
                    ? 'Confirmation & paiement gérés par le bureau'
                    : 'Admin will confirm booking & payment'}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] uppercase tracking-wider text-[var(--muted)]">
                {fr ? 'Total' : 'Estimated Total'}
              </div>
              <div className="font-mono-num text-2xl font-semibold text-[var(--gold)]">
                €{totalEur.toLocaleString('en-US')}
              </div>
            </div>
          </div>

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-transparent border border-[var(--line)] text-[var(--muted)] text-sm cursor-pointer"
            >
              {fr ? 'Annuler' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="flex-1 min-h-[44px] py-2.5 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold text-sm border-0 cursor-pointer hover:opacity-95"
            >
              {fr ? `Réserver · €${totalEur}` : `Submit Form · €${totalEur}`}
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
};

interface EliteMilestoneModalProps {
  open: boolean;
  lang: Lang;
  thresholdEur: number;
  newDailyCapEur: number;
  onClose: () => void;
}

export const EliteMilestoneModal: React.FC<EliteMilestoneModalProps> = ({
  open,
  lang,
  thresholdEur,
  newDailyCapEur,
  onClose,
}) => {
  const prefersReduced = useReducedMotion();
  useAccessibleModal(open, onClose);
  if (!open) return null;
  const fr = lang === 'fr';
  const sparks = [
    { top: '12%', left: '14%', color: '#FFD86B', delay: 0 },
    { top: '18%', left: '84%', color: '#2ED47A', delay: 0.12 },
    { top: '76%', left: '10%', color: '#A855F7', delay: 0.2 },
    { top: '72%', left: '88%', color: '#06B6D4', delay: 0.15 },
    { top: '8%', left: '50%', color: '#FF5E7E', delay: 0.08 },
    { top: '86%', left: '52%', color: '#FFD86B', delay: 0.25 },
  ];

  return (
    <div
      className="fixed inset-0 z-[360] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.85, y: 24 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 22 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="elite-milestone-title"
        className="relative w-full max-w-[480px] max-h-[92dvh] overflow-y-auto overscroll-contain rounded-3xl p-7 sm:p-9 text-center border border-[var(--gold)]/60 bg-[var(--bg-card)] shadow-[0_32px_100px_rgba(201,168,124,0.3)]"
      >
        {sparks.map((s, idx) => (
          <motion.span
            key={idx}
            initial={prefersReduced ? { opacity: 0.7 } : { scale: 0, opacity: 0 }}
            animate={
              prefersReduced
                ? { opacity: 0.7 }
                : { scale: [0, 1.35, 0.9], opacity: [0, 1, 0.45] }
            }
            transition={{ duration: 1.6, delay: s.delay, repeat: Infinity, repeatType: 'reverse' }}
            className="pointer-events-none absolute w-2.5 h-2.5 rounded-full"
            style={{ top: s.top, left: s.left, backgroundColor: s.color }}
          />
        ))}

        <div className="mx-auto w-20 h-20 rounded-2xl bg-[var(--gold)]/20 border border-[var(--gold)]/60 flex items-center justify-center mb-5 shadow-[0_0_40px_rgba(201,168,124,0.35)]">
          <Trophy className="w-10 h-10 text-[var(--gold)]" />
        </div>

        <div className="text-[11px] font-mono-num uppercase tracking-[0.2em] text-[var(--accent-green)] font-semibold mb-2">
          {fr ? 'Félicitations · Palier Atteint !' : 'Hooray! Milestone Unlocked!'}
        </div>

        <h3 id="elite-milestone-title" className="font-serif-display text-3xl sm:text-4xl text-[var(--text)] mb-2">
          Olympia Elite <span className="text-[var(--gold)]">2×</span>
        </h3>
        <p className="text-sm text-[var(--muted)] leading-relaxed mb-6">
          {fr
            ? `Vous avez atteint €${thresholdEur.toLocaleString('en-US')} ! Votre statut membre est désormais surclassé avec des gains doublés et les retraits débloqués.`
            : `You reached €${thresholdEur.toLocaleString('en-US')}! Your account is now upgraded with doubled earning power, a higher daily cap, and unlocked withdrawals.`}
        </p>

        <div className="grid grid-cols-3 gap-2.5 mb-6 text-xs">
          <div className="p-3 rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)]">
            <Zap className="w-4 h-4 text-[var(--gold)] mx-auto mb-1" />
            <div className="font-mono-num font-bold text-[var(--text)]">2×</div>
            <div className="text-[10px] text-[var(--muted)]">
              {fr ? 'Gains doublés' : 'Earnings'}
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)]">
            <Sparkles className="w-4 h-4 text-[var(--accent-green)] mx-auto mb-1" />
            <div className="font-mono-num font-bold text-[var(--text)]">
              €{newDailyCapEur.toLocaleString('en-US')}
            </div>
            <div className="text-[10px] text-[var(--muted)]">
              {fr ? 'Plafond / jour' : 'Daily Limit'}
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)]">
            <ShieldCheck className="w-4 h-4 text-[#a855f7] mx-auto mb-1" />
            <div className="font-mono-num font-bold text-[var(--text)]">+500 XP</div>
            <div className="text-[10px] text-[var(--muted)]">
              {fr ? 'Retraits actifs' : 'Payouts Live'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[46px] py-3 rounded-xl bg-[var(--gold)] text-[#0a0a0c] font-semibold text-sm border-0 cursor-pointer hover:opacity-95"
        >
          {fr ? 'Découvrir mes avantages 2×' : 'Claim My 2× Elite Privileges'}
        </button>
      </motion.div>
    </div>
  );
};

export type BufferOverlayMode = 'none' | 'welcome' | 'signup' | 'lang' | 'logout' | 'admin';

interface BufferOverlayProps {
  mode: BufferOverlayMode;
  lang: Lang;
  userName?: string;
  targetLang?: Lang;
  progressPct: number;
}

export const BufferOverlay: React.FC<BufferOverlayProps> = ({
  mode,
  lang,
  userName = 'Member',
  targetLang = 'en',
  progressPct,
}) => {
  const prefersReduced = useReducedMotion();
  if (mode === 'none') return null;
  const fr = lang === 'fr';

  return (
    <div
      className="fixed inset-0 z-[360] bg-[#08080a]/96 backdrop-blur-2xl flex items-center justify-center p-6"
      style={{ perspective: 1200 }}
    >
      {(mode === 'welcome' || mode === 'signup') && (
        <motion.div
          initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.88, rotateX: 16 }}
          animate={{ opacity: 1, scale: 1, rotateX: 0 }}
          transition={{ type: 'spring', stiffness: 220, damping: 20 }}
          className="flex flex-col items-center justify-center gap-6 text-center max-w-[400px]"
        >
          <div className="relative w-32 h-32 flex items-center justify-center">
            <motion.div
              aria-hidden="true"
              animate={prefersReduced ? undefined : { rotateY: 360, rotateZ: 180 }}
              transition={{ duration: 4.2, repeat: Infinity, ease: 'linear' }}
              className="absolute inset-0 rounded-full border-2 border-dashed border-[#c9a87c]/75 shadow-[0_0_32px_rgba(201,168,124,0.35)]"
            />
            <motion.div
              aria-hidden="true"
              animate={prefersReduced ? undefined : { rotateX: 360, rotateY: -180 }}
              transition={{ duration: 3.1, repeat: Infinity, ease: 'linear' }}
              className="absolute inset-2 rounded-full border-2 border-[#2ed47a]/70"
            />
            <div className="w-20 h-20 rounded-full overflow-hidden border-2 border-[#c9a87c] shadow-2xl">
              <img
                src={REF_IMAGES.portrait}
                alt="Stephan Eicher"
                loading="lazy"
                decoding="async"
                className="w-full h-full object-cover object-top"
              />
            </div>
          </div>

          <div>
            <div className="text-[11px] uppercase tracking-[0.2em] text-[#c9a87c] font-semibold mb-1.5">
              Stephan Eicher · Stage Studio
            </div>
            <div className="text-3xl sm:text-4xl text-[#f5f2ed] font-light">
              {mode === 'signup'
                ? fr
                  ? 'Compte enregistré, '
                  : 'Registration Saved, '
                : fr
                  ? 'Bienvenue, '
                  : 'Welcome, '}
              <strong className="text-[#c9a87c] font-serif-display font-semibold">{userName}</strong>
            </div>
            <p className="text-xs text-[#a8a39b] mt-2 leading-relaxed">
              {mode === 'signup'
                ? fr
                  ? 'Votre compte est en attente de validation Admin pour créditer automatiquement votre dépôt de 200€.'
                  : 'Your account awaits Admin approval so you get €200 welcome deposit credited automatically.'
                : fr
                  ? 'Synchronisation de votre solde, récompenses et réservations…'
                  : 'Synchronizing your live balance, volunteer rewards & reservations…'}
            </p>
          </div>

          <div className="w-[260px] h-1.5 bg-[#26262c] rounded-full overflow-hidden">
            <div
              className="h-full transition-all ease-out duration-700"
              style={{
                width: `${progressPct}%`,
                background: 'linear-gradient(90deg, #2ed47a, #c9a87c, #a855f7)',
              }}
            />
          </div>
        </motion.div>
      )}

      {mode === 'lang' && (
        <div className="flex flex-col items-center justify-center gap-5 text-center">
          <div className="w-16 h-16 rounded-full border-2 border-[#26262c] border-t-[#c9a87c] animate-spin" />
          <div className="text-lg text-[#a8a39b] tracking-[0.04em]">
            {targetLang.toUpperCase()} · Stephan Eicher
          </div>
          <div className="w-[220px] h-[3px] bg-[#26262c] rounded-full overflow-hidden">
            <div
              className="h-full transition-all ease-linear duration-500"
              style={{
                width: `${progressPct}%`,
                background: 'linear-gradient(90deg, #1a6b8a, #c9a87c)',
              }}
            />
          </div>
        </div>
      )}

      {mode === 'logout' && (
        <div className="flex flex-col items-center justify-center gap-3 text-center">
          <div className="text-2xl sm:text-3xl font-semibold text-[#1a6b8a]">
            {fr ? 'Au revoir, ' : 'Goodbye, '}
            <strong className="text-[#c9a87c]">{userName}</strong>
          </div>
          <div className="text-sm text-[#a8a39b]">
            {fr ? 'Déconnexion sécurisée…' : 'Signing you out safely…'}
          </div>
        </div>
      )}

      {mode === 'admin' && (
        <div className="flex flex-col items-center justify-center gap-5 text-center">
          <div className="w-16 h-16 rounded-full border-2 border-[#26262c] border-t-[#6b4c8a] animate-spin" />
          <div className="text-lg text-[#a8a39b] tracking-[0.04em]">Management Control Desk</div>
          <div className="w-[240px] h-[3px] bg-[#26262c] rounded-full overflow-hidden">
            <div
              className="h-full transition-all ease-out duration-700"
              style={{
                width: `${progressPct}%`,
                background: 'linear-gradient(90deg, #6b4c8a, #c9a87c)',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
