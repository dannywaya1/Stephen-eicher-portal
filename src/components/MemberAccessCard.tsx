import React, { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Award,
  Crown,
  Download,
  Flame,
  HeartHandshake,
  Package,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Ticket,
} from 'lucide-react';
import {
  MEMBERSHIP_BADGE_META,
  formatMoney,
  getVolunteerTier,
  playCardFlipTone,
  playSuccessChime,
  resolveMediaUrl,
} from '../services/refData';
import { DisplayCurrency, Lang, SiteUser, VolunteerApplication } from '../types';
import {
  QrSvg,
  VolunteerPass3DModal,
  downloadMemberCardPng,
  downloadVolunteerPassPng,
} from './DigitalPasses';

interface MemberAccessCardProps {
  lang: Lang;
  currency: DisplayCurrency;
  muted?: boolean;
  user: SiteUser;
  volunteerApplications: VolunteerApplication[];
  onOpenVolunteerPage: () => void;
}

type VaultTab = 'badges' | 'merch' | 'access' | 'passes' | 'missions';

export const MemberAccessCard: React.FC<MemberAccessCardProps> = ({
  lang,
  currency,
  muted = false,
  user,
  volunteerApplications,
  onOpenVolunteerPage,
}) => {
  const fr = lang === 'fr';
  const prefersReduced = useReducedMotion();
  const [vaultTab, setVaultTab] = useState<VaultTab>('badges');
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 50, gy: 50 });
  const [flipped, setFlipped] = useState(false);
  const [selectedVolPass, setSelectedVolPass] = useState<VolunteerApplication | null>(null);

  const issuedVolPasses = volunteerApplications.filter(
    (a) => a.status === 'approved' || a.status === 'completed'
  );
  const latestVolPass = issuedVolPasses[0] || null;

  const badges = user.badges && user.badges.length > 0 ? user.badges : ['Founding Patron'];
  const primaryBadge = badges[badges.length - 1];
  const level = user.level || 1;
  const xp = user.xp || 0;
  const nextLevelXp = level * level * 100;
  const prevLevelXp = (level - 1) * (level - 1) * 100;
  const xpPct = Math.min(
    100,
    Math.max(4, Math.round(((xp - prevLevelXp) / Math.max(1, nextLevelXp - prevLevelXp)) * 100))
  );

  const missionsCount = user.volunteerCount || 0;
  const { currentTier, nextTier, progressPct: tierProgressPct } = getVolunteerTier(missionsCount);
  const streakDays = user.checkInStreak || 0;
  const streakBoost = streakDays >= 14 ? 1.5 : streakDays >= 7 ? 1.3 : streakDays >= 3 ? 1.15 : 1.0;

  const memberCode = user.memberCode || `SE-2026-${String(user.id).padStart(4, '0')}`;
  const volunteerStatusLabel = currentTier
    ? currentTier.name
    : missionsCount >= 1
      ? fr ? 'Bénévole Officiel' : 'Active Tour Volunteer'
      : fr ? 'Membre Accrédité' : 'Stage Member';

  const handleCardMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (prefersReduced) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 12,
      ry: (px - 0.5) * 15,
      gx: Math.round(px * 100),
      gy: Math.round(py * 100),
    });
  };

  const handleToggleFlip = () => {
    playCardFlipTone(muted);
    setFlipped((prev) => !prev);
  };

  const handleDownloadMemberCard = () => {
    playSuccessChime(muted);
    downloadMemberCardPng(user, currency);
  };

  const tabItems: { id: VaultTab; label: string; count: number }[] = [
    { id: 'badges', label: fr ? 'Badges' : 'Badges', count: badges.length },
    { id: 'merch', label: fr ? 'Merch' : 'Merch', count: user.merchandise?.length || 0 },
    { id: 'access', label: fr ? 'Accès' : 'Access', count: user.exclusiveAccess?.length || 0 },
    { id: 'passes', label: fr ? 'Pass' : 'Passes', count: user.eventPasses?.length || 0 },
    { id: 'missions', label: fr ? 'Missions' : 'Volunteer', count: volunteerApplications.length },
  ];

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
      {/* Dual-Sided 3D Flippable Interactive Holographic Member & Volunteer Credential */}
      <div className="xl:col-span-5 flex flex-col justify-between gap-4">
        <div
          className="relative select-none"
          style={{ perspective: 1300 }}
          onMouseMove={handleCardMove}
          onMouseLeave={() => setTilt({ rx: 0, ry: 0, gx: 50, gy: 50 })}
        >
          <motion.div
            animate={
              prefersReduced
                ? { rotateY: flipped ? 180 : 0 }
                : {
                    rotateX: tilt.rx,
                    rotateY: (flipped ? 180 : 0) + tilt.ry,
                  }
            }
            transition={{ type: 'spring', stiffness: 190, damping: 20 }}
            style={{ transformStyle: 'preserve-3d' }}
            className="relative w-full min-h-[322px] cursor-pointer"
            onClick={handleToggleFlip}
          >
            {/* FRONT FACE */}
            <div
              style={{ backfaceVisibility: 'hidden' }}
              className="rounded-3xl overflow-hidden border-2 border-[#c9a87c]/65 bg-[#121216] text-[#f5f2ed] shadow-[0_26px_64px_rgba(0,0,0,0.48)] min-h-[322px] flex flex-col justify-between p-6 relative"
            >
              {/* Authentic Stephan Eicher portrait backdrop with high-contrast scrim */}
              <img
                src={resolveMediaUrl('portrait')}
                alt="Stephan Eicher Collector Access Pass"
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover object-top opacity-28 pointer-events-none"
              />
              <div className="absolute inset-0 bg-gradient-to-br from-[#0c0d12]/94 via-[#171310]/88 to-[#0f1a15]/94 pointer-events-none" />

              {/* Pointer-tracked holographic glare + automated sweep beam */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-50 transition-opacity"
                style={{
                  background: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, rgba(255,216,107,0.28), rgba(46,212,122,0.12) 38%, transparent 70%)`,
                }}
              />
              {!prefersReduced && <div aria-hidden="true" className="holo-sweep-beam" />}

              {/* Etched Vinyl Disc Silhouette Accent */}
              <svg
                aria-hidden="true"
                viewBox="0 0 140 140"
                className="pointer-events-none absolute -right-10 -top-10 w-40 h-40 opacity-18 vinyl-spin-slow"
              >
                <circle cx="70" cy="70" r="64" fill="none" stroke="#c9a87c" strokeWidth="1.2" />
                <circle cx="70" cy="70" r="50" fill="none" stroke="#c9a87c" strokeWidth="0.9" strokeDasharray="6 4" />
                <circle cx="70" cy="70" r="36" fill="none" stroke="#2ed47a" strokeWidth="1" />
              </svg>

              {/* Top Credential Row */}
              <div className="relative z-10 flex items-start justify-between gap-4">
                <div>
                  <div className="text-[11px] tracking-[0.16em] text-[#c9a87c] font-semibold">
                    STEPHAN EICHER
                  </div>
                  <div className="font-serif-display text-xl text-[#f5f2ed] mt-0.5">
                    {fr ? 'Accréditation Membre & Bénévole' : 'Member & Volunteer Card'}
                  </div>
                </div>
                <div className="w-10 h-10 rounded-xl border border-[#c9a87c]/50 bg-[#c9a87c]/14 flex items-center justify-center text-[#ffd86b] shrink-0">
                  {user.eliteUnlocked ? <Crown className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
                </div>
              </div>

              {/* Middle Identity Block */}
              <div className="relative z-10 my-4 space-y-1.5">
                <div className="text-2xl sm:text-[26px] font-serif-display font-semibold text-[#f5f2ed] truncate">
                  {user.name}
                </div>
                <div className="text-xs text-[#cfc8be] truncate">
                  {user.email} · {user.city || 'Europe'}
                </div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs pt-1">
                  <span
                    className="font-semibold"
                    style={{ color: currentTier ? currentTier.color : '#2ed47a' }}
                  >
                    {volunteerStatusLabel}
                  </span>
                  <span aria-hidden="true" className="text-[#78726a]">·</span>
                  <span className="text-[#ffd86b] font-medium">{primaryBadge}</span>
                  {streakDays > 0 && (
                    <>
                      <span aria-hidden="true" className="text-[#78726a]">·</span>
                      <span className="text-[#2ed47a] font-mono-num inline-flex items-center gap-1">
                        <Flame className="w-3 h-3 text-[#ffd86b]" />
                        {streakDays}d
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* XP Bar & QR Footer */}
              <div className="relative z-10 space-y-3 pt-3 border-t border-white/12">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-mono-num text-[#cfc8be]">
                    <span>
                      Level {level} · {streakBoost > 1 ? `${streakBoost}× PTS` : 'Standard'}
                    </span>
                    <span>
                      {xp} / {nextLevelXp} XP
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/12 overflow-hidden">
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${xpPct}%`,
                        background: 'linear-gradient(90deg, #2ed47a, #c9a87c, #ffd86b)',
                      }}
                    />
                  </div>
                </div>

                <div className="flex items-end justify-between gap-3">
                  <div className="font-mono-num space-y-0.5">
                    <div className="text-[10px] text-[#a8a095]">Credential ID</div>
                    <div className="text-xs font-semibold tracking-wider text-[#f5f2ed]">
                      {memberCode}
                    </div>
                  </div>
                  <div className="text-right font-mono-num space-y-0.5">
                    <div className="text-[10px] text-[#a8a095]">
                      {fr ? 'Solde / Missions' : 'Balance / Shifts'}
                    </div>
                    <div className="text-xs font-semibold text-[#2ed47a]">
                      {formatMoney(user.balance, currency, false)} · {missionsCount}
                    </div>
                  </div>
                  <QrSvg code={memberCode} size={38} />
                </div>
              </div>
            </div>

            {/* BACK FACE — Interactive Perks, Multiplier & Instant Download */}
            <div
              style={{ backfaceVisibility: 'hidden', transform: 'rotateY(180deg)' }}
              className="absolute inset-0 rounded-3xl overflow-hidden border-2 border-[#2ed47a]/65 bg-gradient-to-br from-[#0e1417] via-[#131218] to-[#17130d] text-[#f5f2ed] shadow-[0_26px_64px_rgba(0,0,0,0.48)] p-6 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/12">
                <div className="text-[11px] font-mono-num tracking-[0.14em] text-[#2ed47a] font-semibold">
                  PASS VERIFICATION · {memberCode}
                </div>
                <span className="text-[11px] font-mono-num text-[#ffd86b]">
                  {user.points || 0} PTS
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 text-xs my-auto py-2">
                <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-0.5">
                  <div className="text-[10px] uppercase text-[#c9a87c]">
                    {fr ? 'Rang Bénévole' : 'Volunteer Tier'}
                  </div>
                  <div className="font-semibold text-[#f5f2ed] truncate">
                    {currentTier ? currentTier.name : 'First Chord Ready'}
                  </div>
                  <div className="text-[10px] text-[#a8a095] truncate">
                    {currentTier ? currentTier.emblem : '1 shift to unlock'}
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-0.5">
                  <div className="text-[10px] uppercase text-[#2ed47a]">
                    {fr ? 'Multiplicateur Jeu' : 'Game Synergy'}
                  </div>
                  <div className="font-mono-num font-bold text-[#ffd86b]">
                    {streakBoost}× PTS · {user.eliteUnlocked ? '2× EUR' : 'Standard'}
                  </div>
                  <div className="text-[10px] text-[#a8a095]">
                    {streakDays}d streak active
                  </div>
                </div>

                <div className="col-span-2 p-3 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] uppercase text-[#a8a095]">
                      {fr ? 'Avantages Débloqués' : 'Unlocked Inventory'}
                    </div>
                    <div className="font-mono-num text-xs text-[#f5f2ed] mt-0.5">
                      {badges.length} badges · {user.merchandise?.length || 0} merch ·{' '}
                      {user.eventPasses?.length || 0} passes
                    </div>
                  </div>
                  <Sparkles className="w-4 h-4 text-[#ffd86b] shrink-0" />
                </div>
              </div>

              <div className="pt-2.5 border-t border-white/12 flex items-center justify-between text-[11px] text-[#a8a095]">
                <span>{fr ? 'Cliquer pour retourner' : 'Click card to flip back'}</span>
                <span className="font-mono-num text-[#c9a87c]">
                  {issuedVolPasses.length} {fr ? 'pass actifs' : 'active passes'}
                </span>
              </div>
            </div>
          </motion.div>
        </div>

        {/* Interactive Card Controls Row */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleToggleFlip}
            className="px-3.5 py-2.5 rounded-xl border border-[var(--line)] bg-[var(--bg-card)] text-xs font-medium text-[var(--text)] hover:border-[var(--gold)] hover:text-[var(--gold)] cursor-pointer inline-flex items-center justify-center gap-2 transition-colors"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>{flipped ? (fr ? 'Face Avant' : 'Show Front') : (fr ? 'Retourner Carte' : 'Flip Card')}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadMemberCard}
            className="px-3.5 py-2.5 rounded-xl border border-[var(--gold)]/50 bg-[var(--gold)]/12 text-xs font-semibold text-[var(--gold)] hover:bg-[var(--gold)]/20 cursor-pointer inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{fr ? 'Télécharger PNG' : 'Download Card PNG'}</span>
          </button>
        </div>

        {latestVolPass && (
          <div className="rounded-2xl border border-[var(--gold)]/45 bg-[var(--gold)]/10 p-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="text-[11px] font-mono-num uppercase tracking-wider text-[var(--gold)] font-semibold">
                {fr ? 'Carte Bénévole 3D Active' : '3D Volunteer Pass Issued'}
              </div>
              <div className="text-xs text-[var(--text)] truncate">
                {latestVolPass.planTitle} · {latestVolPass.accessPassCode || `#${latestVolPass.id}`}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  playCardFlipTone(muted);
                  setSelectedVolPass(latestVolPass);
                }}
                className="px-3 py-1.5 rounded-lg bg-[var(--gold)] text-[#0a0a0c] font-semibold text-[11px] border-0 cursor-pointer hover:opacity-90"
              >
                {fr ? 'Voir Carte 3D' : 'Open 3D Pass'}
              </button>
              <button
                type="button"
                aria-label="Download 3D volunteer pass"
                onClick={() => {
                  playSuccessChime(muted);
                  downloadVolunteerPassPng(latestVolPass);
                }}
                className="p-1.5 rounded-lg border border-[var(--gold)]/45 bg-transparent text-[var(--gold)] cursor-pointer hover:bg-[var(--gold)]/15"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onOpenVolunteerPage}
          className="w-full px-5 py-3 rounded-xl bg-[var(--accent-green)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer hover:opacity-90 inline-flex items-center justify-center gap-2"
        >
          <HeartHandshake className="w-4 h-4" />
          <span>
            {fr
              ? 'Participer à une mission bénévole (+Pass & Merch)'
              : 'Join Another Volunteer Mission (+Pass & Merch)'}
          </span>
        </button>
      </div>

      {/* Interactive Benefits, Badges, Merch, Access & Passes Vault */}
      <div className="xl:col-span-7 bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl p-6 flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-serif-display text-2xl text-[var(--text)]">
              {fr ? 'Coffre des Avantages & Récompenses' : 'Benefits, Badges & Perks Vault'}
            </h3>
            <p className="text-xs text-[var(--muted)] mt-0.5">
              {fr
                ? 'Toutes vos récompenses, marchandises, pass et missions bénévoles synchronisés en direct.'
                : 'Live inventory of unlocked badges, collector merch, backstage access, and tour passes.'}
            </p>
          </div>
          {nextTier && (
            <div className="text-right font-mono-num text-[11px]">
              <div className="text-[var(--gold)] font-semibold">{nextTier.name}</div>
              <div className="text-[var(--muted)]">
                {missionsCount}/{nextTier.minMissions} {fr ? 'missions' : 'shifts'}
              </div>
            </div>
          )}
        </div>

        {/* Volunteer Tier Progression Bar inside Vault */}
        <div className="rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-[var(--text)]">
              {currentTier
                ? `${fr ? 'Palier actuel' : 'Current Tier'}: ${currentTier.name}`
                : fr
                  ? 'Palier de départ — 1 mission pour débloquer First Chord'
                  : 'Starter Rank — 1 mission unlocks First Chord'}
            </span>
            <span className="font-mono-num text-[11px] text-[var(--accent-green)]">
              {nextTier
                ? `${nextTier.emblem} · +${nextTier.minMissions - missionsCount}`
                : fr
                  ? 'Olympia Circle Atteint'
                  : 'Max Tier Reached'}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-[var(--bg-card)] overflow-hidden">
            <div
              className="h-full transition-all duration-500"
              style={{
                width: `${tierProgressPct}%`,
                background: 'linear-gradient(90deg, var(--accent-green), var(--gold))',
              }}
            />
          </div>
        </div>

        {/* Segmented filter tabs */}
        <div className="flex items-center gap-1 p-1 bg-[var(--bg-alt)] rounded-xl overflow-x-auto">
          {tabItems.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setVaultTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer border-0 transition-colors ${
                vaultTab === t.id
                  ? 'bg-[var(--bg-card)] text-[var(--text)] shadow-sm'
                  : 'bg-transparent text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {t.label} ({t.count})
            </button>
          ))}
        </div>

        {/* Tab content */}
        <div className="flex-1 min-h-[190px]">
          {vaultTab === 'badges' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {badges.map((badgeName) => {
                const meta = MEMBERSHIP_BADGE_META[badgeName] || {
                  tier: 'Earned',
                  color: '#c9a87c',
                  desc: 'Unlocked through platform engagement.',
                };
                return (
                  <div
                    key={badgeName}
                    className="p-4 rounded-2xl bg-[var(--bg-alt)] border border-[var(--line)] hover:border-[var(--gold)]/45 transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text)]">
                        <Award className="w-4 h-4 shrink-0" style={{ color: meta.color }} />
                        <span className="truncate">{badgeName}</span>
                      </span>
                      <span className="text-[11px] font-mono-num" style={{ color: meta.color }}>
                        {meta.tier}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--muted)] leading-relaxed">{meta.desc}</p>
                  </div>
                );
              })}
            </div>
          )}

          {vaultTab === 'merch' && (
            <div className="space-y-2.5">
              {user.merchandise && user.merchandise.length > 0 ? (
                user.merchandise.map((item, idx) => (
                  <div
                    key={`${item}-${idx}`}
                    className="p-3.5 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] flex items-center gap-3 text-sm"
                  >
                    <Package className="w-4 h-4 text-[var(--gold)] shrink-0" />
                    <span className="text-[var(--text)]">{item}</span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-[var(--muted)] py-6">
                  {fr
                    ? 'Aucun article débloqué pour le moment. Rejoignez une mission bénévole pour recevoir vos éditions signées.'
                    : 'No collector merchandise yet. Complete a volunteer mission to unlock signed vinyls and tour gear.'}
                </p>
              )}
            </div>
          )}

          {vaultTab === 'access' && (
            <div className="space-y-2.5">
              {user.exclusiveAccess && user.exclusiveAccess.length > 0 ? (
                user.exclusiveAccess.map((item, idx) => (
                  <div
                    key={`${item}-${idx}`}
                    className="p-3.5 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] flex items-center gap-3 text-sm"
                  >
                    <Award className="w-4 h-4 text-[#a855f7] shrink-0" />
                    <span className="text-[var(--text)]">{item}</span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-[var(--muted)] py-6">
                  {fr
                    ? 'Les accès backstage et balances privées s’ajoutent dès votre première mission bénévole.'
                    : 'Backstage soundchecks and Meet & Greet access unlock through volunteer tiers.'}
                </p>
              )}
            </div>
          )}

          {vaultTab === 'passes' && (
            <div className="space-y-2.5">
              {user.eventPasses && user.eventPasses.length > 0 ? (
                user.eventPasses.map((item, idx) => (
                  <div
                    key={`${item}-${idx}`}
                    className="p-3.5 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] flex items-center gap-3 text-sm"
                  >
                    <Ticket className="w-4 h-4 text-[#06b6d4] shrink-0" />
                    <span className="text-[var(--text)]">{item}</span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-[var(--muted)] py-6">
                  {fr
                    ? 'Vos pass concerts prioritaires apparaîtront ici.'
                    : 'Your priority concert and gala passes will appear here.'}
                </p>
              )}
            </div>
          )}

          {vaultTab === 'missions' && (
            <div className="space-y-3">
              {volunteerApplications.length > 0 ? (
                volunteerApplications.map((app) => (
                  <div
                    key={app.id}
                    className="p-4 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)] text-xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-sm text-[var(--text)]">{app.planTitle}</strong>
                      <span
                        className={`font-semibold ${
                          app.status === 'completed'
                            ? 'text-[var(--accent-green)]'
                            : app.status === 'approved'
                              ? 'text-[var(--gold)]'
                              : 'text-[var(--warning)]'
                        }`}
                      >
                        {app.status === 'completed'
                          ? 'Completed'
                          : app.status === 'approved'
                            ? 'Approved'
                            : 'Pending'}
                      </span>
                    </div>
                    <div className="text-[var(--muted)]">
                      {app.charityName} · {app.availability}
                      {app.contributionEur > 0 && ` · Pledge €${app.contributionEur}`}
                    </div>
                    <div className="font-mono-num text-[var(--accent-green)]">
                      +{formatMoney(app.rewardEur, currency, false)} · +{app.rewardPoints} PTS
                    </div>
                    {app.adminReply && (
                      <div className="pt-1.5 border-t border-[var(--line)] text-[var(--text)]">
                        Management: {app.adminReply}
                      </div>
                    )}
                    {(app.status === 'approved' || app.status === 'completed') && (
                      <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)]">
                        <span className="font-mono-num text-[11px] text-[var(--gold)]">
                          {app.accessPassCode || `SE-VOL-${String(app.id).padStart(4, '0')}`}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              playCardFlipTone(muted);
                              setSelectedVolPass(app);
                            }}
                            className="px-3 py-1 rounded-lg bg-[var(--accent-green)] text-[#0a0a0c] font-semibold text-[11px] border-0 cursor-pointer hover:opacity-90"
                          >
                            {fr ? 'Carte 3D' : 'View 3D Pass'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              playSuccessChime(muted);
                              downloadVolunteerPassPng(app);
                            }}
                            className="px-2.5 py-1 rounded-lg border border-[var(--gold)]/50 bg-transparent text-[var(--gold)] font-medium text-[11px] cursor-pointer inline-flex items-center gap-1 hover:bg-[var(--gold)]/10"
                          >
                            <Download className="w-3 h-3" />
                            <span>PNG</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <p className="text-sm text-[var(--muted)] py-6">
                  {fr
                    ? 'Aucune mission bénévole enregistrée.'
                    : 'No volunteer submissions recorded yet.'}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <VolunteerPass3DModal
        open={Boolean(selectedVolPass)}
        lang={lang}
        muted={muted}
        missionsCount={missionsCount}
        application={selectedVolPass}
        onClose={() => setSelectedVolPass(null)}
      />
    </div>
  );
};
