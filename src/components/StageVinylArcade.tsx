import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Flame,
  Gauge,
  Music2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import {
  playFeverTrigger,
  playMissNote,
  playSuccessChime,
  playTapHarmonic,
} from '../services/refData';

export type ArcadeTempoMode = 'acoustic' | 'olympia' | 'montreux';

const TEMPO_CONFIG: Record<
  ArcadeTempoMode,
  { label: string; speedScale: number; ptsScale: number; spawnScale: number }
> = {
  acoustic: { label: 'Acoustique 1×', speedScale: 1, ptsScale: 1, spawnScale: 1 },
  olympia: { label: 'Olympia 1.25×', speedScale: 1.26, ptsScale: 1.25, spawnScale: 0.84 },
  montreux: { label: 'Montreux 1.5×', speedScale: 1.52, ptsScale: 1.5, spawnScale: 0.72 },
};

interface StageVinylArcadeProps {
  muted: boolean;
  dailyCapReached: boolean;
  checkInStreak?: number;
  userPoints?: number;
  pointsPerEuroRate?: number;
  onEarnPoints: (points: number) => void;
  onQuickConvert?: (points: number) => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'info' | 'warning') => void;
}

interface FallingNote {
  id: number;
  lane: number;
  y: number;
  speed: number;
  color: string;
  radius: number;
  hit: boolean;
  missed: boolean;
}

interface SplashParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  alpha: number;
}

interface HitRing {
  x: number;
  y: number;
  radius: number;
  color: string;
  alpha: number;
}

interface ScorePop {
  x: number;
  y: number;
  text: string;
  color: string;
  alpha: number;
}

const LANE_KEYS = ['d', 'f', 'j', 'k'];
const LANE_LABELS = ['D', 'F', 'J', 'K'];
const LANE_COLORS = ['#c9a87c', '#2ed47a', '#06b6d4', '#ff2e63'];

const CANVAS_W = 640;
const CANVAS_H = 380;
const HIT_LINE_Y = 314;
const LANE_W = CANVAS_W / 4;

export const StageVinylArcade: React.FC<StageVinylArcadeProps> = ({
  muted,
  dailyCapReached,
  checkInStreak = 0,
  userPoints = 0,
  pointsPerEuroRate = 4,
  onEarnPoints,
  onQuickConvert,
  onNotify,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const spawnTimerRef = useRef<number>(0);
  const noteIdRef = useRef<number>(1);
  const notesRef = useRef<FallingNote[]>([]);
  const particlesRef = useRef<SplashParticle[]>([]);
  const ringsRef = useRef<HitRing[]>([]);
  const popsRef = useRef<ScorePop[]>([]);
  const laneFlashRef = useRef<number[]>([0, 0, 0, 0]);
  const pendingPointsRef = useRef<number>(0);
  const flushTimerRef = useRef<number>(0);

  const [running, setRunning] = useState(false);
  const [tempo, setTempo] = useState<ArcadeTempoMode>('acoustic');
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [earnedSessionPts, setEarnedSessionPts] = useState(0);
  const [hitStats, setHitStats] = useState({ hits: 0, misses: 0 });
  const [converting, setConverting] = useState(false);

  const scoreRef = useRef(0);
  const streakRef = useRef(0);
  const bestStreakRef = useRef(0);
  const mutedRef = useRef(muted);
  const tempoRef = useRef<ArcadeTempoMode>(tempo);
  const streakBoostRef = useRef(1);
  const onEarnPointsRef = useRef(onEarnPoints);

  const checkInBoost =
    checkInStreak >= 14 ? 1.5 : checkInStreak >= 7 ? 1.3 : checkInStreak >= 3 ? 1.15 : 1.0;

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    tempoRef.current = tempo;
  }, [tempo]);

  useEffect(() => {
    streakBoostRef.current = checkInBoost;
  }, [checkInBoost]);

  useEffect(() => {
    onEarnPointsRef.current = onEarnPoints;
  }, [onEarnPoints]);

  const flushEarnedPoints = useCallback(() => {
    const batch = pendingPointsRef.current;
    if (batch > 0) {
      pendingPointsRef.current = 0;
      onEarnPointsRef.current(Math.min(400, batch));
    }
  }, []);

  const spawnSplash = (x: number, y: number, color: string, count = 14) => {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = 1.6 + Math.random() * 4.4;
      particlesRef.current.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 1.2,
        radius: 3 + Math.random() * 4.5,
        color,
        alpha: 1,
      });
    }
    ringsRef.current.push({ x, y, radius: 18, color, alpha: 0.95 });
  };

  const triggerLane = useCallback(
    (laneIdx: number) => {
      if (laneIdx < 0 || laneIdx > 3) return;
      laneFlashRef.current[laneIdx] = 1;
      const cx = laneIdx * LANE_W + LANE_W / 2;

      if (!running) {
        playTapHarmonic(1, laneIdx, mutedRef.current);
        return;
      }

      let bestNote: FallingNote | null = null;
      let bestDist = 9999;
      for (const n of notesRef.current) {
        if (n.lane !== laneIdx || n.hit || n.missed) continue;
        const dist = Math.abs(n.y - HIT_LINE_Y);
        if (dist < bestDist) {
          bestDist = dist;
          bestNote = n;
        }
      }

      if (bestNote && bestDist <= 60) {
        bestNote.hit = true;
        const isPerfect = bestDist <= 25;
        const nextStreak = streakRef.current + 1;
        streakRef.current = nextStreak;
        setStreak(nextStreak);
        if (nextStreak > bestStreakRef.current) {
          bestStreakRef.current = nextStreak;
          setBestStreak(nextStreak);
        }
        const comboMult = nextStreak >= 20 ? 3 : nextStreak >= 10 ? 2 : 1;
        const tempoScale = TEMPO_CONFIG[tempoRef.current].ptsScale;
        const pts = Math.max(
          2,
          Math.round((isPerfect ? 6 : 3) * comboMult * tempoScale * streakBoostRef.current)
        );
        scoreRef.current += pts * 10;
        setScore(scoreRef.current);
        pendingPointsRef.current += pts;
        setEarnedSessionPts((prev) => prev + pts);
        setHitStats((prev) => ({ hits: prev.hits + 1, misses: prev.misses }));

        if (nextStreak === 10 || nextStreak === 20) {
          playFeverTrigger(mutedRef.current);
          spawnSplash(cx, HIT_LINE_Y, '#ffd86b', 22);
          popsRef.current.push({
            x: CANVAS_W / 2,
            y: 120,
            text: nextStreak === 20 ? '3× ENCORE FEVER!' : '2× STAGE FEVER!',
            color: '#ffd86b',
            alpha: 1,
          });
        } else {
          playTapHarmonic(comboMult, laneIdx, mutedRef.current);
        }

        spawnSplash(cx, HIT_LINE_Y, LANE_COLORS[laneIdx], isPerfect ? 18 : 11);
        popsRef.current.push({
          x: cx,
          y: HIT_LINE_Y - 26,
          text: isPerfect ? `PERFECT +${pts}` : `GOOD +${pts}`,
          color: isPerfect ? '#ffd86b' : LANE_COLORS[laneIdx],
          alpha: 1,
        });
      } else {
        streakRef.current = 0;
        setStreak(0);
        setHitStats((prev) => ({ hits: prev.hits, misses: prev.misses + 1 }));
        playMissNote(mutedRef.current);
        popsRef.current.push({
          x: cx,
          y: HIT_LINE_Y - 22,
          text: 'MISS',
          color: '#a1a1aa',
          alpha: 0.85,
        });
      }
    },
    [running]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!running) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const idx = LANE_KEYS.indexOf(e.key.toLowerCase());
      if (idx !== -1) {
        e.preventDefault();
        triggerLane(idx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [running, triggerLane]);

  const drawFrame = useCallback(
    (dt: number, isActive: boolean, nowMs: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const feverOn = streakRef.current >= 10;

      // Ambient dark stage background with subtle Fever aura
      const grad = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
      grad.addColorStop(0, feverOn ? '#110f1a' : '#09090d');
      grad.addColorStop(0.65, feverOn ? '#181421' : '#12121a');
      grad.addColorStop(1, feverOn ? '#241a10' : '#1a1510');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // Subtle equalizer wave along bottom edge
      ctx.save();
      const barCount = 32;
      const barW = CANVAS_W / barCount;
      for (let b = 0; b < barCount; b++) {
        const phase = nowMs * 0.005 + b * 0.45;
        const amp = isActive ? (feverOn ? 22 : 12) : 4;
        const bh = 6 + Math.abs(Math.sin(phase)) * amp;
        ctx.fillStyle = feverOn ? 'rgba(255, 216, 107, 0.2)' : 'rgba(201, 168, 124, 0.1)';
        ctx.fillRect(b * barW + 2, CANVAS_H - bh, barW - 4, bh);
      }
      ctx.restore();

      // Glowing lane tracks & dividers
      for (let i = 0; i < 4; i++) {
        const x = i * LANE_W;
        const flash = laneFlashRef.current[i];
        if (flash > 0.01) {
          const laneGrad = ctx.createLinearGradient(x, HIT_LINE_Y - 150, x, CANVAS_H);
          laneGrad.addColorStop(0, 'rgba(0,0,0,0)');
          laneGrad.addColorStop(1, `${LANE_COLORS[i]}4c`);
          ctx.fillStyle = laneGrad;
          ctx.fillRect(x, 0, LANE_W, CANVAS_H);
          laneFlashRef.current[i] = Math.max(0, flash - dt * 4.5);
        }
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.lineWidth = 1;
        if (i > 0) {
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, CANVAS_H);
          ctx.stroke();
        }
      }

      // Hit line bar
      ctx.strokeStyle = feverOn ? 'rgba(255,216,107,0.85)' : 'rgba(201,168,124,0.48)';
      ctx.lineWidth = feverOn ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(0, HIT_LINE_Y);
      ctx.lineTo(CANVAS_W, HIT_LINE_Y);
      ctx.stroke();

      // Target receptor vinyl rings
      for (let i = 0; i < 4; i++) {
        const cx = i * LANE_W + LANE_W / 2;
        const flash = laneFlashRef.current[i];
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, HIT_LINE_Y, 24 + flash * 7, 0, Math.PI * 2);
        ctx.strokeStyle =
          flash > 0.05 ? LANE_COLORS[i] : feverOn ? 'rgba(255,216,107,0.45)' : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = flash > 0.05 ? 3.5 : 2;
        ctx.stroke();

        ctx.fillStyle = flash > 0.05 ? `${LANE_COLORS[i]}36` : 'rgba(255,255,255,0.04)';
        ctx.fill();

        ctx.fillStyle = 'rgba(245,242,237,0.82)';
        ctx.font = '600 13px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(LANE_LABELS[i], cx, HIT_LINE_Y + 44);
        ctx.restore();
      }

      if (isActive) {
        const tCfg = TEMPO_CONFIG[tempoRef.current];
        spawnTimerRef.current -= dt;
        if (spawnTimerRef.current <= 0) {
          const lane = Math.floor(Math.random() * 4);
          const speedBoost = Math.min(130, Math.floor(streakRef.current / 5) * 14);
          notesRef.current.push({
            id: noteIdRef.current++,
            lane,
            y: -26,
            speed: (195 + speedBoost) * tCfg.speedScale,
            color: LANE_COLORS[lane],
            radius: 22,
            hit: false,
            missed: false,
          });
          spawnTimerRef.current =
            Math.max(0.32, 0.72 - Math.min(0.28, streakRef.current * 0.01)) * tCfg.spawnScale;
        }

        flushTimerRef.current += dt;
        if (flushTimerRef.current >= 1.6) {
          flushTimerRef.current = 0;
          flushEarnedPoints();
        }
      }

      // Move and render vinyl notes
      const aliveNotes: FallingNote[] = [];
      for (const n of notesRef.current) {
        if (n.hit) continue;
        if (isActive) {
          n.y += n.speed * dt;
        }
        if (n.y > HIT_LINE_Y + 60 && !n.missed) {
          n.missed = true;
          streakRef.current = 0;
          setStreak(0);
          setHitStats((prev) => ({ hits: prev.hits, misses: prev.misses + 1 }));
        }
        if (n.y > CANVAS_H + 40) continue;

        const cx = n.lane * LANE_W + LANE_W / 2;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, n.y, n.radius, 0, Math.PI * 2);
        ctx.fillStyle = '#18181f';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = n.missed ? 'rgba(161,161,170,0.4)' : n.color;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, n.y, n.radius * 0.62, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.16)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, n.y, 7, 0, Math.PI * 2);
        ctx.fillStyle = n.missed ? '#52525b' : n.color;
        ctx.fill();
        ctx.restore();

        aliveNotes.push(n);
      }
      notesRef.current = aliveNotes;

      // Render hit shockwave rings
      ringsRef.current = ringsRef.current.filter((r) => {
        r.radius += dt * 170;
        r.alpha -= dt * 2.1;
        if (r.alpha <= 0) return false;
        ctx.save();
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
        ctx.strokeStyle = r.color;
        ctx.globalAlpha = Math.max(0, r.alpha);
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.restore();
        return true;
      });

      // Render splash particles
      particlesRef.current = particlesRef.current.filter((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.14;
        p.alpha -= dt * 1.9;
        if (p.alpha <= 0) return false;
        ctx.save();
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.fill();
        ctx.restore();
        return true;
      });

      // Render floating score pops
      popsRef.current = popsRef.current.filter((pop) => {
        pop.y -= dt * 42;
        pop.alpha -= dt * 1.5;
        if (pop.alpha <= 0) return false;
        ctx.save();
        ctx.font = '700 12px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.globalAlpha = Math.max(0, pop.alpha);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
        ctx.restore();
        return true;
      });
    },
    [flushEarnedPoints]
  );

  useEffect(() => {
    lastTimeRef.current = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTimeRef.current) / 1000));
      lastTimeRef.current = now;
      drawFrame(dt, running, now);
      rafRef.current = window.requestAnimationFrame(loop);
    };
    rafRef.current = window.requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
      flushEarnedPoints();
    };
  }, [running, drawFrame, flushEarnedPoints]);

  const handleCanvasPointer = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0]?.clientX ?? 0 : e.clientX;
    const relX = ((clientX - rect.left) / rect.width) * CANVAS_W;
    const laneIdx = Math.max(0, Math.min(3, Math.floor(relX / LANE_W)));
    triggerLane(laneIdx);
  };

  const resetSession = () => {
    flushEarnedPoints();
    notesRef.current = [];
    particlesRef.current = [];
    ringsRef.current = [];
    popsRef.current = [];
    scoreRef.current = 0;
    streakRef.current = 0;
    setScore(0);
    setStreak(0);
    setEarnedSessionPts(0);
    setHitStats({ hits: 0, misses: 0 });
    spawnTimerRef.current = 0.25;
  };

  const totalAttempts = hitStats.hits + hitStats.misses;
  const accuracyPct = totalAttempts > 0 ? Math.round((hitStats.hits / totalAttempts) * 100) : 100;
  const convertiblePts = Math.floor(userPoints / pointsPerEuroRate) * pointsPerEuroRate;
  const convertibleEur = Math.floor(userPoints / pointsPerEuroRate);

  const handleQuickConvertClick = async () => {
    if (!onQuickConvert || convertiblePts < pointsPerEuroRate || converting) return;
    setConverting(true);
    try {
      await onQuickConvert(convertiblePts);
      playSuccessChime(muted);
    } catch {
      // handled upstream
    } finally {
      setConverting(false);
    }
  };

  return (
    <div
      className={`liquid-glass rounded-3xl p-5 sm:p-6 space-y-4 transition-shadow ${
        streak >= 10 && running ? 'fever-aura-card border-[var(--gold)]/65' : ''
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono-num uppercase tracking-widest text-[var(--gold)]">
            <Music2 className="w-4 h-4" />
            <span>2D Rhythm Vinyl Arcade</span>
            {checkInBoost > 1 && (
              <>
                <span aria-hidden="true" className="text-[var(--muted)]">·</span>
                <span className="text-[var(--accent-green)] font-semibold">
                  {checkInBoost}× Check-In Boost Active
                </span>
              </>
            )}
          </div>
          <h3 className="font-serif-display text-2xl mt-1">Acoustic Groove Session</h3>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            {dailyCapReached
              ? 'Daily tap cap reached — keep playing to earn unlimited Stage Points & convert to EUR!'
              : 'Press D · F · J · K or tap any lane as vinyl discs cross the golden bar to stack Fever streaks.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Tempo Difficulty Switcher */}
          <div
            className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-alt)] border border-[var(--line)]"
            role="group"
            aria-label="Arcade tempo selector"
          >
            {(Object.keys(TEMPO_CONFIG) as ArcadeTempoMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setTempo(mode)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono-num whitespace-nowrap border-0 cursor-pointer transition-colors ${
                  tempo === mode
                    ? 'bg-[var(--bg-card)] text-[var(--gold)] font-semibold shadow-sm'
                    : 'bg-transparent text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {TEMPO_CONFIG[mode].label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              if (!running) {
                setRunning(true);
                onNotify('Rhythm Vinyl Arcade live — hit D F J K or tap lanes!', 'info');
              } else {
                flushEarnedPoints();
                setRunning(false);
              }
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[var(--gold)] text-[#0a0a0c] text-xs font-semibold hover:opacity-90 transition cursor-pointer border-0"
          >
            {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{running ? 'Pause' : 'Play Live'}</span>
          </button>
          <button
            type="button"
            onClick={resetSession}
            className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-[var(--line)] bg-transparent text-[var(--text)] hover:border-[var(--gold)] transition cursor-pointer"
            aria-label="Reset game session"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Live Arcade Telemetry Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="rounded-xl liquid-glass-subtle px-3 py-2.5">
          <div className="text-[10px] font-mono-num uppercase text-[var(--muted)]">Score</div>
          <div className="font-mono-num text-lg font-semibold text-[var(--gold)]">
            {score.toLocaleString('en-US')}
          </div>
        </div>
        <div className="rounded-xl liquid-glass-subtle px-3 py-2.5">
          <div className="text-[10px] font-mono-num uppercase text-[var(--muted)] flex items-center gap-1">
            <Flame className="w-3 h-3 text-[#ff2e63]" /> Streak
          </div>
          <div className="font-mono-num text-lg font-semibold">
            {streak}x {streak >= 20 ? '(3×)' : streak >= 10 ? '(2×)' : ''}
          </div>
        </div>
        <div className="rounded-xl liquid-glass-subtle px-3 py-2.5">
          <div className="text-[10px] font-mono-num uppercase text-[var(--muted)] flex items-center gap-1">
            <Trophy className="w-3 h-3 text-[#2ed47a]" /> Best
          </div>
          <div className="font-mono-num text-lg font-semibold text-[#2ed47a]">{bestStreak}</div>
        </div>
        <div className="rounded-xl liquid-glass-subtle px-3 py-2.5">
          <div className="text-[10px] font-mono-num uppercase text-[var(--muted)] flex items-center gap-1">
            <Gauge className="w-3 h-3 text-[var(--gold)]" /> Accuracy
          </div>
          <div className="font-mono-num text-lg font-semibold">{accuracyPct}%</div>
        </div>
        <div className="col-span-2 sm:col-span-1 rounded-xl liquid-glass-subtle px-3 py-2.5">
          <div className="text-[10px] font-mono-num uppercase text-[var(--muted)] flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-[#06b6d4]" /> Session PTS
          </div>
          <div className="font-mono-num text-lg font-semibold text-[#06b6d4]">
            +{earnedSessionPts}
          </div>
        </div>
      </div>

      {/* Interactive 2D Canvas */}
      <div className="relative overflow-hidden rounded-2xl border border-[var(--line)] shadow-xl">
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          onClick={handleCanvasPointer}
          className="w-full h-auto block cursor-pointer touch-manipulation select-none"
        />
        {!running && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/50 backdrop-blur-[3px] text-center p-4">
            <div className="font-serif-display text-2xl sm:text-3xl text-[#f5f2ed]">
              Tap the Vinyl Chords
            </div>
            <p className="text-xs text-[#d6d2ca] mt-1 max-w-sm">
              Hit 10× streaks for Stage Fever, sync your Daily Check-In multiplier, and convert Stage
              Points directly into EUR balance.
            </p>
            <button
              type="button"
              onClick={() => setRunning(true)}
              className="mt-4 inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[var(--gold)] text-[#0a0a0c] text-xs font-semibold hover:scale-105 transition cursor-pointer border-0"
            >
              <Play className="w-4 h-4" />
              <span>Start Session</span>
            </button>
          </div>
        )}
      </div>

      {/* Touch-friendly lane buttons + Interconnected Quick Points Exchange */}
      <div className="grid grid-cols-4 gap-2">
        {LANE_LABELS.map((lbl, idx) => (
          <button
            key={lbl}
            type="button"
            onClick={() => triggerLane(idx)}
            className="min-h-[44px] py-2.5 rounded-xl border border-[var(--line)] bg-[var(--bg)]/60 hover:bg-[var(--gold)]/15 font-mono-num text-xs font-semibold transition active:scale-95 cursor-pointer"
            style={{ borderBottomColor: LANE_COLORS[idx], borderBottomWidth: '3px' }}
          >
            {lbl}
          </button>
        ))}
      </div>

      {onQuickConvert && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--line)] text-xs">
          <span className="text-[var(--muted)] font-mono-num">
            Total Banked: <strong className="text-[var(--text)]">{userPoints} PTS</strong> ·{' '}
            {pointsPerEuroRate} PTS = €1
          </span>
          <button
            type="button"
            disabled={convertibleEur < 1 || converting}
            onClick={() => void handleQuickConvertClick()}
            className="px-4 py-2 rounded-xl bg-[var(--accent-green)]/15 border border-[var(--accent-green)]/45 text-[var(--accent-green)] hover:bg-[var(--accent-green)]/25 disabled:opacity-40 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
          >
            <ArrowUpRight className="w-3.5 h-3.5" />
            <span>
              {converting
                ? 'Converting…'
                : convertibleEur >= 1
                  ? `Convert ${convertiblePts} PTS → +€${convertibleEur}`
                  : `Earn ${pointsPerEuroRate} PTS to Convert`}
            </span>
          </button>
        </div>
      )}
    </div>
  );
};
