import React, { useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Calendar, Clock, MapPin, Ticket } from 'lucide-react';
import { DisplayCurrency, Lang, TourDateItem } from '../types';
import { formatMoney } from '../services/refData';

interface TourRouteMapCardProps {
  tourDates: TourDateItem[];
  selectedId: string;
  currency: DisplayCurrency;
  lang: Lang;
  onSelectStop: (id: string) => void;
  onReserve: (tour: TourDateItem) => void;
}

// Accurate stylized positions across France & Switzerland (SVG viewBox 0 0 600 400)
const STOP_COORDS: Record<string, { x: number; y: number; labelAnchor: 'start' | 'end' | 'middle'; dx: number; dy: number }> = {
  'lille-zenith': { x: 266, y: 78, labelAnchor: 'start', dx: 12, dy: -6 },
  'paris-olympia': { x: 244, y: 138, labelAnchor: 'end', dx: -14, dy: 4 },
  'bern-casino': { x: 432, y: 196, labelAnchor: 'start', dx: 14, dy: -4 },
  'montreux-salon': { x: 404, y: 230, labelAnchor: 'start', dx: 14, dy: 12 },
  'st-remy-alpilium': { x: 332, y: 318, labelAnchor: 'end', dx: -14, dy: 6 },
};

const ROUTE_ORDER = [
  'paris-olympia',
  'lille-zenith',
  'bern-casino',
  'montreux-salon',
  'st-remy-alpilium',
];

function computeCountdown(targetIso: string) {
  const targetMs = new Date(`${targetIso}T20:00:00+01:00`).getTime();
  const diff = Math.max(0, targetMs - Date.now());
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const minutes = Math.floor((diff % 3600000) / 60000);
  const seconds = Math.floor((diff % 60000) / 1000);
  return { days, hours, minutes, seconds, passed: diff === 0 };
}

export const TourRouteMapCard: React.FC<TourRouteMapCardProps> = ({
  tourDates,
  selectedId,
  currency,
  lang,
  onSelectStop,
  onReserve,
}) => {
  const fr = lang === 'fr';
  const prefersReduced = useReducedMotion();

  const nextConcert = useMemo(() => {
    const now = Date.now();
    const upcoming = [...tourDates]
      .sort((a, b) => a.date.localeCompare(b.date))
      .find((t) => new Date(`${t.date}T20:00:00+01:00`).getTime() > now);
    return upcoming || tourDates[tourDates.length - 1];
  }, [tourDates]);

  const [countdown, setCountdown] = useState(() => computeCountdown(nextConcert.date));

  useEffect(() => {
    setCountdown(computeCountdown(nextConcert.date));
    const timer = window.setInterval(() => {
      setCountdown(computeCountdown(nextConcert.date));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [nextConcert.date]);

  const activeStop = tourDates.find((t) => t.id === selectedId) || nextConcert;

  const routePathD = useMemo(() => {
    const pts = ROUTE_ORDER.map((id) => STOP_COORDS[id]).filter(Boolean);
    if (pts.length < 2) return '';
    return pts
      .map((p, idx) => {
        if (idx === 0) return `M ${p.x} ${p.y}`;
        const prev = pts[idx - 1];
        const cx = (prev.x + p.x) / 2 + (idx % 2 === 0 ? 18 : -16);
        const cy = (prev.y + p.y) / 2 - 12;
        return `Q ${cx} ${cy} ${p.x} ${p.y}`;
      })
      .join(' ');
  }, []);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 mb-8 items-stretch">
      {/* Left: Minimalist European Route Map (France → Switzerland) */}
      <div className="lg:col-span-7 liquid-glass rounded-3xl p-5 sm:p-6 border border-[var(--line)] flex flex-col justify-between relative overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <div className="text-[10px] font-mono-num uppercase tracking-[0.14em] text-[var(--gold)]">
              {fr ? 'Itinéraire Européen 2026–2027' : 'European Tour Route · 2026–2027'}
            </div>
            <div className="font-serif-display text-lg text-[var(--text)]">
              {fr ? 'De Paris & Lille à Berne et Montreux' : 'From Paris & Lille through Bern & Montreux'}
            </div>
          </div>
          <span className="text-[11px] text-[var(--muted)] inline-flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-[var(--gold)]" />
            <span>{fr ? 'Sélectionnez une étape' : 'Click any stop'}</span>
          </span>
        </div>

        <svg
          viewBox="0 0 600 380"
          role="img"
          aria-label="Stephan Eicher European tour route map connecting Paris, Lille, Bern, Montreux, and St. Rémy de Provence"
          className="w-full h-auto max-h-[300px] select-none"
        >
          {/* Subtle coordinate graticule */}
          {[95, 190, 285].map((y) => (
            <line
              key={`h-${y}`}
              x1="28"
              y1={y}
              x2="572"
              y2={y}
              stroke="var(--line)"
              strokeDasharray="3 6"
              strokeWidth="0.9"
            />
          ))}
          {[160, 300, 440].map((x) => (
            <line
              key={`v-${x}`}
              x1={x}
              y1="20"
              x2={x}
              y2="360"
              stroke="var(--line)"
              strokeDasharray="3 6"
              strokeWidth="0.9"
            />
          ))}

          {/* Minimalist France silhouette */}
          <path
            d="M 248 56 L 288 66 L 348 112 L 382 142 L 366 196 L 378 242 L 352 288 L 368 320 L 320 340 L 260 338 L 204 352 L 154 328 L 138 256 L 106 188 L 116 144 L 166 128 L 202 84 Z"
            fill="var(--gold)"
            fillOpacity="0.06"
            stroke="var(--gold)"
            strokeOpacity="0.28"
            strokeWidth="1.4"
          />

          {/* Minimalist Switzerland silhouette */}
          <path
            d="M 380 176 L 444 166 L 502 186 L 516 226 L 486 254 L 424 260 L 376 244 L 368 206 Z"
            fill="var(--accent-green)"
            fillOpacity="0.08"
            stroke="var(--accent-green)"
            strokeOpacity="0.34"
            strokeWidth="1.4"
          />

          {/* Country watermarks */}
          <text
            x="212"
            y="246"
            fill="var(--muted)"
            fillOpacity="0.4"
            fontSize="11"
            letterSpacing="4"
            className="font-mono-num uppercase"
          >
            FRANCE
          </text>
          <text
            x="442"
            y="222"
            fill="var(--muted)"
            fillOpacity="0.45"
            fontSize="9"
            letterSpacing="3"
            className="font-mono-num uppercase"
          >
            SUISSE
          </text>

          {/* Animated connecting route arc */}
          <motion.path
            d={routePathD}
            fill="none"
            stroke="var(--gold)"
            strokeWidth="2.2"
            strokeDasharray="6 6"
            initial={prefersReduced ? undefined : { pathLength: 0, opacity: 0.4 }}
            whileInView={{ pathLength: 1, opacity: 0.95 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 1.5, ease: 'easeOut' }}
          />

          {/* Interactive venue pins */}
          {tourDates.map((stop) => {
            const coord = STOP_COORDS[stop.id];
            if (!coord) return null;
            const isSelected = activeStop.id === stop.id;
            const isNext = nextConcert.id === stop.id;

            return (
              <g
                key={stop.id}
                onClick={() => onSelectStop(stop.id)}
                className="cursor-pointer"
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectStop(stop.id);
                  }
                }}
              >
                {(isSelected || isNext) && !prefersReduced && (
                  <motion.circle
                    cx={coord.x}
                    cy={coord.y}
                    r={isSelected ? 16 : 12}
                    fill="none"
                    stroke={isSelected ? '#c9a87c' : '#2ed47a'}
                    strokeWidth="1.4"
                    animate={{ scale: [0.85, 1.35], opacity: [0.75, 0] }}
                    transition={{ duration: 2.1, repeat: Infinity, ease: 'easeOut' }}
                  />
                )}
                <circle
                  cx={coord.x}
                  cy={coord.y}
                  r={isSelected ? 7.5 : 5.5}
                  fill={isSelected ? '#c9a87c' : isNext ? '#2ed47a' : '#f5f2ed'}
                  stroke="#0a0a0c"
                  strokeWidth="2"
                />
                <text
                  x={coord.x + coord.dx}
                  y={coord.y + coord.dy}
                  textAnchor={coord.labelAnchor}
                  fill={isSelected ? 'var(--gold)' : 'var(--text)'}
                  fontSize={isSelected ? '12.5' : '11'}
                  fontWeight={isSelected ? '700' : '500'}
                >
                  {stop.city}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Right: Live Next Concert Countdown + Selected Stop Card */}
      <div className="lg:col-span-5 flex flex-col gap-5">
        <div className="liquid-glass rounded-3xl p-6 border border-[var(--gold)]/35 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono-num uppercase tracking-[0.14em] text-[var(--accent-green)] inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              <span>{fr ? 'Prochain Concert en Direct' : 'Next Concert Countdown'}</span>
            </span>
            <span className="font-mono-num text-[11px] text-[var(--muted)]">{nextConcert.date}</span>
          </div>

          <div>
            <div className="font-serif-display text-2xl text-[var(--text)] leading-tight">
              {nextConcert.venue}
            </div>
            <div className="text-xs text-[var(--muted)] mt-1">
              {nextConcert.city}, {nextConcert.country} · {nextConcert.tier}
            </div>
          </div>

          {!countdown.passed ? (
            <div className="grid grid-cols-4 gap-2.5 text-center pt-1">
              {[
                { label: fr ? 'Jours' : 'Days', val: countdown.days },
                { label: fr ? 'Heures' : 'Hrs', val: countdown.hours },
                { label: 'Min', val: countdown.minutes },
                { label: 'Sec', val: countdown.seconds },
              ].map((u) => (
                <div
                  key={u.label}
                  className="rounded-2xl bg-[var(--bg-card)]/90 border border-[var(--line)] py-3 px-1.5"
                >
                  <div className="font-mono-num text-xl sm:text-2xl font-semibold text-[var(--gold)] leading-none">
                    {String(u.val).padStart(2, '0')}
                  </div>
                  <div className="text-[10px] uppercase tracking-wider text-[var(--muted)] mt-1.5">
                    {u.label}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-[var(--accent-green)] font-semibold">
              {fr ? 'Soirée en cours ou très bientôt !' : 'Show evening is underway.'}
            </div>
          )}
        </div>

        {/* Selected Stop Quick Action */}
        <div className="liquid-glass-subtle rounded-3xl p-5 border border-[var(--line)] flex-1 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <div className="text-[10px] font-mono-num uppercase tracking-[0.14em] text-[var(--gold)] inline-flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" />
              <span>{fr ? 'Étape sélectionnée' : 'Selected Stop'} · {activeStop.date}</span>
            </div>
            <div className="font-serif-display text-xl text-[var(--text)]">{activeStop.venue}</div>
            <div className="text-xs text-[var(--muted)]">
              {activeStop.tier} ·{' '}
              <span className="font-mono-num text-[var(--text)]">
                {formatMoney(activeStop.priceEur, currency, false)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onReserve(activeStop)}
            className="w-full py-3 rounded-full bg-[var(--gold)] text-[#0a0a0c] hover:bg-[var(--gold-soft)] hover:text-white text-xs font-semibold border-0 cursor-pointer inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Ticket className="w-3.5 h-3.5" />
            <span>
              {fr ? `Réserver ${activeStop.city}` : `Reserve ${activeStop.city}`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
