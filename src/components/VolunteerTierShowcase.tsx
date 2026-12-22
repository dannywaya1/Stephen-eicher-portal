import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Award, CheckCircle2, Compass, Disc3, Crown, Sparkles } from 'lucide-react';
import { VOLUNTEER_MILESTONES, VOLUNTEER_TIERS, getVolunteerTier } from '../services/refData';
import { Lang, SiteUser } from '../types';

interface VolunteerTierShowcaseProps {
  lang: Lang;
  currentUser: SiteUser | null;
}

const TIER_ICONS = [Sparkles, Compass, Award, Disc3, Crown];

export const VolunteerTierShowcase: React.FC<VolunteerTierShowcaseProps> = ({
  lang,
  currentUser,
}) => {
  const fr = lang === 'fr';
  const prefersReduced = useReducedMotion();
  const missions = currentUser?.volunteerCount || 0;
  const userBadges = currentUser?.badges || [];

  const { currentTier, nextTier, progressPct } = getVolunteerTier(missions);

  return (
    <div className="space-y-8">
      {/* Live Member Tier Progress Header */}
      <div className="liquid-glass rounded-3xl p-6 sm:p-7 border border-[var(--line)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-[10px] font-mono-num uppercase tracking-[0.14em] text-[var(--gold)]">
              {fr ? 'Progression des Paliers Bénévoles' : 'Volunteer Tier Progression'}
            </div>
            <h3 className="font-serif-display text-2xl sm:text-3xl text-[var(--text)] mt-0.5">
              {currentUser
                ? currentTier
                  ? `${currentTier.name}`
                  : fr
                    ? 'Prêt pour votre première mission'
                    : 'Ready for Your First Mission'
                : fr
                  ? 'Échelons & Récompenses de la Communauté'
                  : 'Tier Badges & Community Ranks'}
            </h3>
          </div>
          {currentUser && (
            <div className="text-right">
              <div className="font-mono-num text-2xl text-[var(--accent-green)] font-semibold">
                {missions} {missions === 1 ? 'mission' : 'missions'}
              </div>
              <div className="text-xs text-[var(--muted)]">
                {nextTier
                  ? fr
                    ? `Plus que ${nextTier.minMissions - missions} pour « ${nextTier.name} »`
                    : `${nextTier.minMissions - missions} more to unlock ${nextTier.name}`
                  : fr
                    ? 'Palier maximal atteint'
                    : 'Highest tier unlocked'}
              </div>
            </div>
          )}
        </div>

        {currentUser && (
          <div className="h-2.5 w-full rounded-full bg-[var(--bg-alt)] overflow-hidden border border-[var(--line)]">
            <motion.div
              initial={prefersReduced ? { width: `${progressPct}%` } : { width: 0 }}
              whileInView={{ width: `${progressPct}%` }}
              viewport={{ once: true }}
              transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
              className="h-full rounded-full bg-gradient-to-r from-[#2ed47a] via-[#c9a87c] to-[#ffd86b]"
            />
          </div>
        )}

        {/* 5 Progressive Volunteer Tier Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 pt-2">
          {VOLUNTEER_TIERS.map((tier, idx) => {
            const Icon = TIER_ICONS[idx] || Award;
            const unlocked = currentUser ? missions >= tier.minMissions : idx === 0;
            const isCurrent = currentUser && currentTier?.id === tier.id;

            return (
              <motion.div
                key={tier.id}
                whileHover={prefersReduced ? undefined : { y: -4 }}
                className={`rounded-2xl p-4 border transition-colors flex flex-col justify-between gap-3 ${
                  isCurrent
                    ? 'bg-[var(--gold)]/12 border-[var(--gold)]/70 shadow-[0_12px_30px_rgba(201,168,124,0.16)]'
                    : unlocked
                      ? 'bg-[var(--bg-card)]/90 border-[var(--accent-green)]/45'
                      : 'bg-[var(--bg-alt)]/70 border-[var(--line)] opacity-85'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center border border-[var(--line)] bg-[var(--bg-card)]"
                    style={{ color: tier.color }}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="font-mono-num text-[11px] text-[var(--muted)]">
                    {tier.minMissions}+ {tier.minMissions === 1 ? 'mission' : 'missions'}
                  </span>
                </div>
                <div>
                  <div className="font-serif-display text-base text-[var(--text)] leading-snug">
                    {tier.name}
                  </div>
                  <div className="text-[11px] text-[var(--muted)] mt-1 leading-relaxed">
                    {tier.perk}
                  </div>
                </div>
                <div
                  className="text-[10px] font-mono-num uppercase tracking-wider font-semibold"
                  style={{ color: unlocked ? '#2ed47a' : 'var(--muted)' }}
                >
                  {isCurrent
                    ? fr
                      ? 'Votre palier'
                      : 'Active Tier'
                    : unlocked && currentUser
                      ? fr
                        ? 'Débloqué'
                        : 'Unlocked'
                      : tier.emblem}
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* 4 Milestone Achievements */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {VOLUNTEER_MILESTONES.map((m) => {
          const achieved =
            currentUser &&
            (missions >= m.targetMissions || userBadges.includes(m.badgeName));
          return (
            <motion.div
              key={m.id}
              whileHover={prefersReduced ? undefined : { y: -3 }}
              className={`rounded-2xl p-5 border flex flex-col justify-between gap-3 transition-colors ${
                achieved
                  ? 'liquid-glass border-[var(--accent-green)]/50'
                  : 'bg-[var(--bg-card)] border-[var(--line)]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="font-serif-display text-lg text-[var(--text)] leading-snug">
                  {fr ? m.titleFr : m.titleEn}
                </div>
                <CheckCircle2
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    achieved ? 'text-[var(--accent-green)]' : 'text-[var(--muted)]/40'
                  }`}
                />
              </div>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                {fr ? m.descFr : m.descEn}
              </p>
              <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between text-[11px] font-mono-num">
                <span className="text-[var(--gold)]">{m.rewardLabel}</span>
                <span className={achieved ? 'text-[var(--accent-green)]' : 'text-[var(--muted)]'}>
                  {achieved ? (fr ? 'Acquis' : 'Earned') : `${Math.min(missions, m.targetMissions)}/${m.targetMissions}`}
                </span>
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
};
