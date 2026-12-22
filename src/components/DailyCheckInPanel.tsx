import React, { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Award, CalendarCheck2, Check, Flame, Gift, Lock } from 'lucide-react';
import { formatMoney, playFeverTrigger, playSuccessChime } from '../services/refData';
import { DailyCheckInStatus, DisplayCurrency, Lang } from '../types';

interface DailyCheckInPanelProps {
  lang: Lang;
  currency: DisplayCurrency;
  muted: boolean;
  checkIn: DailyCheckInStatus;
  onClaim: () => Promise<{
    earnedEur: number;
    milestoneHit: boolean;
    milestoneBonusEur: number;
    unlockedBadge: string | null;
  } | null>;
}

const DAY_LABELS = [1, 2, 3, 4, 5, 6, 7];

export const DailyCheckInPanel: React.FC<DailyCheckInPanelProps> = ({
  lang,
  currency,
  muted,
  checkIn,
  onClaim,
}) => {
  const fr = lang === 'fr';
  const prefersReduced = useReducedMotion();
  const [claiming, setClaiming] = useState(false);
  const [celebration, setCelebration] = useState<{
    text: string;
    badge?: string | null;
  } | null>(null);

  const dailyEur = checkIn.dailyRewardEur || 20;
  const bonusEur = checkIn.cycleBonusEur || 50;
  const bonusPts = checkIn.cycleBonusPoints || 150;
  const streakMult =
    checkIn.streak >= 14 ? 1.5 : checkIn.streak >= 7 ? 1.3 : checkIn.streak >= 3 ? 1.15 : 1.0;

  // Determine how many days of the current 7-day cycle are completed
  const completedInCycle =
    checkIn.streak === 0
      ? 0
      : checkIn.claimedToday && checkIn.streak % 7 === 0
        ? 7
        : checkIn.streak % 7;

  const claimableDayNumber = checkIn.canClaimToday
    ? (checkIn.streak % 7) + 1
    : -1;

  const handleDayClick = async (dayNum: number) => {
    if (!checkIn.canClaimToday || claiming || dayNum !== claimableDayNumber) return;
    setClaiming(true);
    try {
      const res = await onClaim();
      if (res) {
        if (res.milestoneHit) {
          playFeverTrigger(muted);
          setCelebration({
            text: fr
              ? `7 jours complétés ! +${formatMoney(res.earnedEur + res.milestoneBonusEur, currency, false)} crédités`
              : `7-Day Streak Complete! +${formatMoney(res.earnedEur + res.milestoneBonusEur, currency, false)} credited`,
            badge: res.unlockedBadge,
          });
        } else {
          playSuccessChime(muted);
          setCelebration({
            text: fr
              ? `Jour ${dayNum} réclamé · +${formatMoney(res.earnedEur, currency, false)} & +25 PTS`
              : `Day ${dayNum} claimed · +${formatMoney(res.earnedEur, currency, false)} & +25 PTS`,
          });
        }
        window.setTimeout(() => setCelebration(null), 5000);
      }
    } finally {
      setClaiming(false);
    }
  };

  return (
    <section className="bg-[var(--bg-card)] border border-[var(--line)] rounded-3xl p-6 sm:p-7 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--gold)] font-medium">
            <CalendarCheck2 className="w-4 h-4" />
            <span>{fr ? 'Présence Quotidienne' : 'Daily Check-In'}</span>
            <span aria-hidden="true" className="text-[var(--muted)]">·</span>
            <span className="text-[var(--accent-green)] tabular-nums">
              +{formatMoney(dailyEur, currency, false)} / {fr ? 'jour' : 'day'}
            </span>
            {streakMult > 1 && (
              <>
                <span aria-hidden="true" className="text-[var(--muted)]">·</span>
                <span className="text-[#ffd86b] font-mono-num font-semibold">
                  {streakMult}× {fr ? 'Boost Points Actif' : 'Game PTS Boost'}
                </span>
              </>
            )}
          </div>
          <h3 className="font-serif-display text-2xl sm:text-[26px] text-[var(--text)] leading-tight">
            {fr
              ? 'Réclamez votre bonus quotidien de 20€'
              : 'Claim your daily check-in reward'}
          </h3>
          <p className="text-xs sm:text-sm text-[var(--muted)] max-w-[64ch]">
            {fr
              ? `Cliquez sur le jour actif pour encaisser ${formatMoney(dailyEur, currency, false)} + 25 PTS. Enchaînez 7 jours consécutifs sans manquer pour débloquer +${formatMoney(bonusEur, currency, false)}, +${bonusPts} PTS, un bonus Arcade 1.3× et un nouveau badge membre.`
              : `Click the active day tile to collect ${formatMoney(dailyEur, currency, false)} + 25 PTS. Complete 7 consecutive days to unlock +${formatMoney(bonusEur, currency, false)}, +${bonusPts} PTS, a 1.3× Stage Game PTS boost, and a new membership badge.`}
          </p>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <div className="text-right">
            <div className="text-[11px] text-[var(--muted)]">
              {fr ? 'Série active' : 'Active streak'}
            </div>
            <div className="text-xl font-mono-num font-bold text-[var(--accent-green)] inline-flex items-center gap-1.5">
              <Flame className="w-4 h-4 text-[var(--gold)]" />
              <span>
                {checkIn.streak} {fr ? 'j' : 'd'}
              </span>
            </div>
          </div>
          <div className="h-8 w-px bg-[var(--line)]" />
          <div className="text-right">
            <div className="text-[11px] text-[var(--muted)]">
              {fr ? 'Cycle 7 jours' : '7-day cycle'}
            </div>
            <div className="text-xl font-mono-num font-bold text-[var(--gold)]">
              {completedInCycle} / 7
            </div>
          </div>
        </div>
      </div>

      {/* Progress line */}
      <div className="h-2 rounded-full bg-[var(--bg-alt)] overflow-hidden">
        <div
          className="h-full transition-all duration-300"
          style={{
            width: `${Math.round((completedInCycle / 7) * 100)}%`,
            background: 'linear-gradient(90deg, var(--accent-green), var(--gold))',
          }}
        />
      </div>

      {/* 7 Clickable Day Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {DAY_LABELS.map((dayNum) => {
          const isClaimed = dayNum <= completedInCycle;
          const isClaimable = dayNum === claimableDayNumber && checkIn.canClaimToday;
          const isMilestone = dayNum === 7;
          const totalForTile = isMilestone ? dailyEur + bonusEur : dailyEur;

          return (
            <motion.button
              key={dayNum}
              type="button"
              disabled={!isClaimable || claiming}
              onClick={() => void handleDayClick(dayNum)}
              whileHover={isClaimable && !prefersReduced ? { y: -3, scale: 1.02 } : undefined}
              whileTap={isClaimable && !prefersReduced ? { scale: 0.96 } : undefined}
              className={`relative rounded-2xl p-3.5 min-h-[112px] flex flex-col items-center justify-between text-center border transition-colors ${
                isClaimable
                  ? 'bg-[var(--accent-green)]/12 border-[var(--accent-green)] cursor-pointer shadow-[0_0_24px_rgba(46,212,122,0.22)]'
                  : isClaimed
                    ? 'bg-[var(--bg-alt)] border-[var(--accent-green)]/45 cursor-default'
                    : isMilestone
                      ? 'bg-[var(--gold)]/8 border-[var(--gold)]/45 cursor-not-allowed'
                      : 'bg-[var(--bg-alt)] border-[var(--line)] opacity-75 cursor-not-allowed'
              }`}
            >
              <span className="text-[11px] font-medium text-[var(--muted)]">
                {fr ? `Jour ${dayNum}` : `Day ${dayNum}`}
              </span>

              <div className="my-1 flex items-center justify-center">
                {isClaimed ? (
                  <span className="w-8 h-8 rounded-full bg-[var(--accent-green)] text-[#0a0a0c] flex items-center justify-center">
                    <Check className="w-4 h-4 stroke-[2.6]" />
                  </span>
                ) : isMilestone ? (
                  <span
                    className={`w-8 h-8 rounded-full flex items-center justify-center ${
                      isClaimable
                        ? 'bg-[var(--gold)] text-[#0a0a0c]'
                        : 'bg-[var(--gold)]/20 text-[var(--gold)]'
                    }`}
                  >
                    <Gift className="w-4 h-4" />
                  </span>
                ) : isClaimable ? (
                  <span className="w-8 h-8 rounded-full bg-[var(--accent-green)]/25 text-[var(--accent-green)] border border-[var(--accent-green)] flex items-center justify-center font-mono-num text-xs font-bold">
                    €
                  </span>
                ) : (
                  <Lock className="w-4 h-4 text-[var(--muted)]/70" />
                )}
              </div>

              <div className="space-y-0.5">
                <div
                  className={`font-mono-num text-sm font-bold ${
                    isClaimed
                      ? 'text-[var(--accent-green)]'
                      : isMilestone
                        ? 'text-[var(--gold)]'
                        : 'text-[var(--text)]'
                  }`}
                >
                  +{formatMoney(totalForTile, currency, false)}
                </div>
                <div className="text-[10px] text-[var(--muted)] whitespace-nowrap">
                  {isClaimed
                    ? fr ? 'Encaissé' : 'Claimed'
                    : isClaimable
                      ? claiming
                        ? '…'
                        : fr ? 'Cliquer ici' : 'Claim now'
                      : isMilestone
                        ? fr ? '+Badge' : '+New Badge'
                        : '+25 PTS'}
                </div>
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* Inline Feedback Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
        {celebration ? (
          <div className="inline-flex items-center gap-2 text-[var(--accent-green)] font-semibold">
            <Award className="w-4 h-4 text-[var(--gold)]" />
            <span>{celebration.text}</span>
            {celebration.badge && (
              <span className="text-[var(--gold)]">· Badge: {celebration.badge}</span>
            )}
          </div>
        ) : checkIn.canClaimToday ? (
          <button
            type="button"
            disabled={claiming}
            onClick={() => void handleDayClick(claimableDayNumber)}
            className="px-5 py-2.5 rounded-xl bg-[var(--accent-green)] text-[#0a0a0c] font-semibold text-xs border-0 cursor-pointer hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
          >
            {claiming
              ? fr ? 'Validation…' : 'Claiming…'
              : fr
                ? `Réclamer Jour ${claimableDayNumber} (+${formatMoney(claimableDayNumber === 7 ? dailyEur + bonusEur : dailyEur, currency, false)})`
                : `Claim Day ${claimableDayNumber} (+${formatMoney(claimableDayNumber === 7 ? dailyEur + bonusEur : dailyEur, currency, false)})`}
          </button>
        ) : (
          <span className="text-[var(--muted)]">
            {fr
              ? 'Bonus d’aujourd’hui déjà encaissé. Revenez demain pour maintenir votre série.'
              : 'Today’s €20 reward is claimed. Return tomorrow to continue your streak.'}
          </span>
        )}

        <span className="text-[var(--muted)] tabular-nums">
          {fr ? 'Total check-ins' : 'Lifetime check-ins'}: {checkIn.totalCheckIns}
        </span>
      </div>
    </section>
  );
};
