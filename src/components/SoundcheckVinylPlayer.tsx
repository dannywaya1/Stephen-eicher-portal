import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Disc3,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DiscographyItem, Lang } from '../types';

interface SoundcheckVinylPlayerProps {
  items: DiscographyItem[];
  activeIndex: number;
  isPlaying: boolean;
  lang: Lang;
  globalMuted: boolean;
  onSelectTrack: (index: number) => void;
  onPlayingChange: (playing: boolean) => void;
}

// Each album gets its own warm harmonic voicing + tempo feel
const ALBUM_MOODS: Record<string, { intervals: number[]; bpm: number; wave: OscillatorType; label: string }> = {
  'Grauzone — Eisbär': { intervals: [0, 3, 7, 10, 7, 3], bpm: 108, wave: 'triangle', label: 'Analog Pulse' },
  'Chansons Bleues': { intervals: [0, 4, 7, 11, 7, 4], bpm: 78, wave: 'sine', label: 'Midnight Keys' },
  'My Place': { intervals: [0, 5, 7, 12, 7, 5], bpm: 84, wave: 'sine', label: 'Warm Studio Loop' },
  Engelberg: { intervals: [0, 4, 7, 9, 12, 9], bpm: 76, wave: 'triangle', label: 'Alpine Acoustic' },
  Carcassonne: { intervals: [0, 2, 7, 9, 14, 7], bpm: 82, wave: 'sine', label: 'Nylon Soundcheck' },
  'Homeless Songs': { intervals: [0, 3, 7, 14, 10, 7], bpm: 70, wave: 'sine', label: 'Hotel Piano' },
  Ode: { intervals: [0, 4, 7, 11, 14, 11], bpm: 72, wave: 'sine', label: 'Chamber Tape' },
};

export const SoundcheckVinylPlayer: React.FC<SoundcheckVinylPlayerProps> = ({
  items,
  activeIndex,
  isPlaying,
  lang,
  globalMuted,
  onSelectTrack,
  onPlayingChange,
}) => {
  const fr = lang === 'fr';
  const prefersReduced = useReducedMotion();
  const [crackleOn, setCrackleOn] = useState(true);
  const [volume, setVolume] = useState(0.55);

  const ctxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const crackleGainRef = useRef<GainNode | null>(null);
  const noiseSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const loopTimerRef = useRef<number | null>(null);
  const stepRef = useRef(0);

  const safeIndex = ((activeIndex % items.length) + items.length) % items.length;
  const current = items[safeIndex];
  const mood = ALBUM_MOODS[current.title] || {
    intervals: [0, 4, 7, 11, 7, 4],
    bpm: 78,
    wave: 'sine' as OscillatorType,
    label: 'Acoustic Preview',
  };

  const stopAudioEngine = useCallback(() => {
    if (loopTimerRef.current !== null) {
      window.clearInterval(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    if (noiseSourceRef.current) {
      try {
        noiseSourceRef.current.stop();
        noiseSourceRef.current.disconnect();
      } catch {
        // already stopped
      }
      noiseSourceRef.current = null;
    }
  }, []);

  const ensureAudioContext = useCallback(() => {
    if (typeof window === 'undefined') return null;
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!ctxRef.current) {
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = globalMuted ? 0 : volume * 0.28;
      master.connect(ctx.destination);

      const crackleGain = ctx.createGain();
      crackleGain.gain.value = crackleOn ? 0.22 : 0;
      crackleGain.connect(master);

      ctxRef.current = ctx;
      masterGainRef.current = master;
      crackleGainRef.current = crackleGain;
    }
    if (ctxRef.current.state === 'suspended') {
      void ctxRef.current.resume();
    }
    return ctxRef.current;
  }, [crackleOn, globalMuted, volume]);

  const startVinylNoise = useCallback(
    (ctx: AudioContext) => {
      if (!crackleGainRef.current) return;
      const sampleRate = ctx.sampleRate;
      const bufferLen = sampleRate * 3;
      const buffer = ctx.createBuffer(1, bufferLen, sampleRate);
      const data = buffer.getChannelData(0);

      let last = 0;
      for (let i = 0; i < bufferLen; i++) {
        // Soft warm pink-ish surface hiss
        const white = Math.random() * 2 - 1;
        last = (last + 0.03 * white) / 1.03;
        let sample = last * 0.22;
        // Subtle vinyl dust pops
        if (Math.random() < 0.00055) {
          sample += (Math.random() > 0.5 ? 1 : -1) * (0.28 + Math.random() * 0.45);
        }
        data[i] = sample;
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1850;
      filter.Q.value = 0.6;

      source.connect(filter);
      filter.connect(crackleGainRef.current);
      source.start();
      noiseSourceRef.current = source;
    },
    []
  );

  // Sync volume & crackle live without restarting the loop
  useEffect(() => {
    if (masterGainRef.current && ctxRef.current) {
      masterGainRef.current.gain.setTargetAtTime(
        globalMuted ? 0 : volume * 0.28,
        ctxRef.current.currentTime,
        0.06
      );
    }
  }, [volume, globalMuted]);

  useEffect(() => {
    if (crackleGainRef.current && ctxRef.current) {
      crackleGainRef.current.gain.setTargetAtTime(
        crackleOn ? 0.22 : 0,
        ctxRef.current.currentTime,
        0.08
      );
    }
  }, [crackleOn]);

  // Run acoustic soundcheck loop while playing
  useEffect(() => {
    stopAudioEngine();
    if (!isPlaying || globalMuted) return;

    const ctx = ensureAudioContext();
    if (!ctx || !masterGainRef.current) return;

    startVinylNoise(ctx);
    stepRef.current = 0;

    const playArpNote = () => {
      if (!ctxRef.current || !masterGainRef.current) return;
      const now = ctxRef.current.currentTime;
      const semitone = mood.intervals[stepRef.current % mood.intervals.length];
      const freq = current.freq * Math.pow(2, semitone / 12);

      // Gentle plucked fundamental + warm octave shimmer
      const osc = ctxRef.current.createOscillator();
      const over = ctxRef.current.createOscillator();
      const env = ctxRef.current.createGain();
      const filter = ctxRef.current.createBiquadFilter();

      osc.type = mood.wave;
      osc.frequency.setValueAtTime(freq, now);
      over.type = 'sine';
      over.frequency.setValueAtTime(freq * 0.5, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1450, now);
      filter.frequency.exponentialRampToValueAtTime(480, now + 1.4);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.18, now + 0.045);
      env.gain.exponentialRampToValueAtTime(0.0008, now + 1.85);

      const overGain = ctxRef.current.createGain();
      overGain.gain.value = stepRef.current % mood.intervals.length === 0 ? 0.28 : 0.06;

      osc.connect(filter);
      over.connect(overGain);
      overGain.connect(filter);
      filter.connect(env);
      env.connect(masterGainRef.current);

      osc.start(now);
      over.start(now);
      osc.stop(now + 1.9);
      over.stop(now + 1.9);

      stepRef.current += 1;
    };

    playArpNote();
    const beatMs = Math.round((60 / mood.bpm) * 1000 * 0.75);
    loopTimerRef.current = window.setInterval(playArpNote, beatMs);

    return stopAudioEngine;
  }, [isPlaying, safeIndex, globalMuted, current.freq, mood.bpm, mood.intervals, mood.wave, ensureAudioContext, startVinylNoise, stopAudioEngine]);

  useEffect(() => {
    return () => {
      stopAudioEngine();
      if (ctxRef.current) {
        void ctxRef.current.close();
        ctxRef.current = null;
      }
    };
  }, [stopAudioEngine]);

  const handleTogglePlay = () => {
    if (globalMuted) return;
    onPlayingChange(!isPlaying);
  };

  return (
    <div className="liquid-glass rounded-3xl p-5 sm:p-6 border border-[var(--line)] hover:border-[var(--gold)]/45 transition-colors mb-8">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        {/* Spinning Vinyl Deck & Track Info */}
        <div className="flex items-center gap-4 sm:gap-5 min-w-0">
          <button
            type="button"
            onClick={handleTogglePlay}
            aria-label={isPlaying ? 'Pause soundcheck preview' : 'Play soundcheck preview'}
            className="relative w-16 h-16 sm:w-[74px] sm:h-[74px] rounded-full shrink-0 border border-[var(--gold)]/55 bg-[#0e0e12] p-0 cursor-pointer flex items-center justify-center shadow-[0_12px_28px_rgba(0,0,0,0.45)] overflow-hidden group"
          >
            {/* Grooves */}
            <motion.div
              animate={isPlaying && !prefersReduced && !globalMuted ? { rotate: 360 } : { rotate: 0 }}
              transition={
                isPlaying && !prefersReduced && !globalMuted
                  ? { duration: 6.5, repeat: Infinity, ease: 'linear' }
                  : { duration: 0.4 }
              }
              className="absolute inset-0 rounded-full"
              style={{
                background:
                  'repeating-radial-gradient(circle at center, #141418 0px, #141418 2px, #1d1d24 3px, #0f0f13 4px)',
              }}
            >
              <div
                className="w-6 h-6 rounded-full absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex items-center justify-center"
                style={{
                  background: 'linear-gradient(135deg, #c9a87c, #855e2c)',
                }}
              >
                <div className="w-1.5 h-1.5 rounded-full bg-[#0a0a0c]" />
              </div>
            </motion.div>
            <div className="relative z-10 w-8 h-8 rounded-full bg-black/55 backdrop-blur-sm border border-white/20 flex items-center justify-center text-[#f5f2ed] opacity-0 group-hover:opacity-100 transition-opacity">
              {isPlaying && !globalMuted ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
            </div>
          </button>

          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[10px] font-mono-num uppercase tracking-[0.14em] text-[var(--gold)]">
              <Disc3 className={`w-3.5 h-3.5 ${isPlaying && !globalMuted ? 'animate-spin' : ''}`} />
              <span>
                {fr ? 'Extrait Vinyle & Balance Acoustique' : 'Vinyl & Soundcheck Player'} · {mood.label}
              </span>
            </div>
            <div className="font-serif-display text-xl sm:text-2xl text-[var(--text)] truncate mt-0.5">
              {current.title}
            </div>
            <div className="text-xs text-[var(--muted)] flex items-center gap-2.5 mt-0.5">
              <span className="font-mono-num">{current.year}</span>
              <span aria-hidden="true">·</span>
              <span>{current.language}</span>
              {isPlaying && !globalMuted && (
                <span className="inline-flex items-end gap-[2px] h-3 ml-1" aria-hidden="true">
                  {[0, 1, 2, 3].map((bar) => (
                    <motion.span
                      key={bar}
                      animate={{ height: ['25%', '100%', '40%', '85%', '30%'] }}
                      transition={{
                        duration: 0.9 + bar * 0.14,
                        repeat: Infinity,
                        ease: 'easeInOut',
                      }}
                      className="w-[2.5px] rounded-full bg-[var(--accent-green)]"
                    />
                  ))}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Transport & Crackle Controls */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSelectTrack((safeIndex - 1 + items.length) % items.length)}
              aria-label="Previous album soundcheck"
              className="w-9 h-9 rounded-full border border-[var(--line)] bg-[var(--bg-card)]/80 text-[var(--text)] hover:border-[var(--gold)] hover:text-[var(--gold)] flex items-center justify-center cursor-pointer transition-colors"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleTogglePlay}
              disabled={globalMuted}
              className="h-10 px-5 rounded-full bg-[var(--gold)] text-[#0a0a0c] hover:bg-[var(--gold-soft)] hover:text-white font-semibold text-xs border-0 cursor-pointer inline-flex items-center gap-2 transition-colors disabled:opacity-45"
            >
              {isPlaying && !globalMuted ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>{fr ? 'Pause' : 'Pause'}</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>{fr ? 'Écouter' : 'Play Loop'}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => onSelectTrack((safeIndex + 1) % items.length)}
              aria-label="Next album soundcheck"
              className="w-9 h-9 rounded-full border border-[var(--line)] bg-[var(--bg-card)]/80 text-[var(--text)] hover:border-[var(--gold)] hover:text-[var(--gold)] flex items-center justify-center cursor-pointer transition-colors"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setCrackleOn((c) => !c)}
            className={`px-3 py-2 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
              crackleOn
                ? 'border-[var(--gold)]/60 text-[var(--gold)] bg-[var(--gold)]/10'
                : 'border-[var(--line)] text-[var(--muted)] bg-transparent'
            }`}
          >
            {crackleOn ? (fr ? 'Crépitement ON' : 'Vinyl Crackle On') : (fr ? 'Crépitement OFF' : 'Vinyl Crackle Off')}
          </button>

          <label className="hidden sm:flex items-center gap-2 text-[var(--muted)]">
            {globalMuted || volume === 0 ? (
              <VolumeX className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4 text-[var(--gold)]" />
            )}
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              aria-label="Soundcheck volume"
              className="w-20 accent-[#c9a87c] cursor-pointer"
            />
          </label>
        </div>
      </div>
    </div>
  );
};
