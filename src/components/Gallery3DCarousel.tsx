import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Expand, Image as ImageIcon, X } from 'lucide-react';
import { GalleryItem, Lang } from '../types';
import { resolveMediaUrl } from '../services/refData';
import { useAccessibleModal } from '../hooks/useAccessibleModal';

interface Gallery3DCarouselProps {
  items: GalleryItem[];
  lang: Lang;
}

export const Gallery3DCarousel: React.FC<Gallery3DCarouselProps> = ({ items, lang }) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [lightboxItem, setLightboxItem] = useState<GalleryItem | null>(null);
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});
  const prefersReduced = useReducedMotion();

  const total = items.length;
  const safeIdx = total > 0 ? ((activeIndex % total) + total) % total : 0;

  useEffect(() => {
    setFailedIds({});
  }, [items]);

  useEffect(() => {
    if (total > 0 && activeIndex >= total) {
      setActiveIndex(0);
    }
  }, [total, activeIndex]);

  useEffect(() => {
    if (paused || total <= 1 || lightboxItem || prefersReduced) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % total);
    }, 4200);
    return () => window.clearInterval(timer);
  }, [paused, total, lightboxItem, prefersReduced]);

  useAccessibleModal(Boolean(lightboxItem), () => setLightboxItem(null));

  if (total === 0) return null;

  const getOffset = (index: number) => {
    let diff = index - safeIdx;
    if (diff > total / 2) diff -= total;
    if (diff < -total / 2) diff += total;
    return diff;
  };

  return (
    <div
      className="relative select-none"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {/* 3D Perspective Stage */}
      <div
        className="relative h-[370px] sm:h-[430px] flex items-center justify-center overflow-hidden"
        style={{ perspective: prefersReduced ? undefined : '1350px' }}
      >
        {items.map((item, idx) => {
          const offset = getOffset(idx);
          const abs = Math.abs(offset);
          const visible = abs <= 2;
          if (!visible) return null;

          const isCenter = offset === 0;
          const translateX = offset * 240;
          const translateZ = isCenter ? 70 : -abs * 135;
          const rotateY = prefersReduced ? 0 : offset * -22;
          const scale = isCenter ? 1 : abs === 1 ? 0.84 : 0.68;
          const opacity = isCenter ? 1 : abs === 1 ? 0.72 : 0.32;
          const zIndex = 30 - abs * 10;

          return (
            <motion.article
              key={item.id}
              animate={{
                x: translateX,
                z: translateZ,
                rotateY,
                scale,
                opacity,
              }}
              transition={{ type: 'spring', stiffness: 190, damping: 24 }}
              style={{
                zIndex,
                transformStyle: prefersReduced ? undefined : 'preserve-3d',
              }}
              onClick={() => {
                if (isCenter) {
                  setLightboxItem(item);
                } else {
                  setActiveIndex(idx);
                }
              }}
              className={`absolute w-[270px] sm:w-[340px] h-[330px] sm:h-[390px] rounded-2xl overflow-hidden cursor-pointer border transition-colors ${
                isCenter
                  ? 'border-[var(--gold)]/70 shadow-[0_24px_64px_rgba(0,0,0,0.55)]'
                  : 'border-[var(--line)] shadow-[0_14px_32px_rgba(0,0,0,0.35)]'
              } bg-[var(--bg-card)]`}
            >
              {failedIds[item.id] ? (
                <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 bg-gradient-to-br from-[#16161c] to-[#0a0a0c] text-center">
                  <ImageIcon className="w-8 h-8 text-[var(--gold)]" />
                  <span className="font-serif-display text-lg text-[#f5f2ed]">{item.title}</span>
                  <span className="text-xs text-[#a8a39b]">{item.year}</span>
                </div>
              ) : (
                <img
                  src={resolveMediaUrl(item.imageUrl)}
                  alt={item.title}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onError={() => setFailedIds((prev) => ({ ...prev, [item.id]: true }))}
                  className="w-full h-full object-cover object-top transition-transform duration-700 hover:scale-105"
                />
              )}

              {/* Measured readability scrim */}
              <div className="absolute inset-0 bg-gradient-to-t from-[#08080a]/95 via-[#08080a]/30 to-transparent pointer-events-none" />

              {isCenter && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxItem(item);
                  }}
                  aria-label={`Inspect ${item.title}`}
                  className="absolute top-3.5 right-3.5 w-9 h-9 rounded-full bg-black/60 backdrop-blur-md border border-white/20 text-white flex items-center justify-center hover:border-[var(--gold)] hover:text-[var(--gold)] transition-colors cursor-pointer"
                >
                  <Expand className="w-4 h-4" />
                </button>
              )}

              <div className="absolute inset-x-0 bottom-0 p-5 text-left pointer-events-none">
                <div className="text-[11px] text-[#e0c9a8] tracking-[0.06em] uppercase mb-1">
                  {item.category} · <span className="font-mono-num">{item.year}</span>
                </div>
                <h3 className="font-serif-display text-xl text-[#f5f2ed] leading-snug">
                  {item.title}
                </h3>
                <p className="text-xs text-[#d0ccc5]/85 mt-1 line-clamp-2">{item.subtitle}</p>
              </div>
            </motion.article>
          );
        })}
      </div>

      {/* Stage Controls */}
      <div className="mt-4 flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={() => setActiveIndex((prev) => (prev - 1 + total) % total)}
          aria-label="Previous gallery item"
          className="w-10 h-10 rounded-full border border-[var(--line)] bg-[var(--bg-card)] text-[var(--text)] hover:border-[var(--gold)] hover:text-[var(--gold)] flex items-center justify-center transition-colors cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2">
          {items.map((it, idx) => (
            <button
              key={it.id}
              type="button"
              onClick={() => setActiveIndex(idx)}
              aria-label={`Select ${it.title}`}
              className={`h-2 rounded-full transition-all cursor-pointer border-0 ${
                idx === safeIdx
                  ? 'w-7 bg-[var(--gold)]'
                  : 'w-2 bg-[var(--muted)]/40 hover:bg-[var(--muted)]'
              }`}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => setActiveIndex((prev) => (prev + 1) % total)}
          aria-label="Next gallery item"
          className="w-10 h-10 rounded-full border border-[var(--line)] bg-[var(--bg-card)] text-[var(--text)] hover:border-[var(--gold)] hover:text-[var(--gold)] flex items-center justify-center transition-colors cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Fullscreen Lightbox Modal */}
      {lightboxItem && (
        <div
          className="fixed inset-0 z-[360] bg-black/90 backdrop-blur-lg flex items-center justify-center p-4 sm:p-8"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxItem(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="gallery-lightbox-title"
            className="relative max-w-[920px] w-full max-h-[92dvh] overflow-y-auto overscroll-contain bg-[#15151b] border border-[#26262c] rounded-2xl shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setLightboxItem(null)}
              aria-label={lang === 'fr' ? 'Fermer' : 'Close'}
              className="absolute top-4 right-4 z-10 w-10 h-10 rounded-full bg-black/70 border border-white/20 text-white hover:border-[#c9a87c] flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="max-h-[70vh] overflow-hidden bg-black flex items-center justify-center">
              <img
                src={resolveMediaUrl(lightboxItem.imageUrl)}
                alt={lightboxItem.title}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-full max-h-[70vh] object-contain"
              />
            </div>
            <div className="p-6 flex flex-wrap items-center justify-between gap-4 border-t border-[#26262c]">
              <div>
                <div className="text-xs text-[#c9a87c] font-mono-num">
                  {lightboxItem.category} · {lightboxItem.year}
                </div>
                <h4 id="gallery-lightbox-title" className="font-serif-display text-2xl text-[#f5f2ed] mt-0.5">
                  {lightboxItem.title}
                </h4>
                <p className="text-sm text-[#a8a39b] mt-1">{lightboxItem.subtitle}</p>
              </div>
              <span className="text-xs text-[#a8a39b] font-mono-num">ESC</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
