import React, { useEffect, useRef, useState } from 'react';
import { useInView, useReducedMotion } from 'framer-motion';

interface AnimatedNumberProps {
  value: number;
  durationMs?: number;
  formatter?: (val: number) => string;
  className?: string;
  animateOnView?: boolean;
}

export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  durationMs = 820,
  formatter = (v) => Math.round(v).toLocaleString('en-US'),
  className = '',
  animateOnView = true,
}) => {
  const prefersReduced = useReducedMotion();
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(ref, { once: true, amount: 0.25 });
  const hasAnimatedInitial = useRef(!animateOnView);
  const [display, setDisplay] = useState(animateOnView && !prefersReduced ? 0 : value);
  const prevRef = useRef(animateOnView && !prefersReduced ? 0 : value);

  useEffect(() => {
    if (animateOnView && !inView) return;

    const startVal = !hasAnimatedInitial.current ? 0 : prevRef.current;
    hasAnimatedInitial.current = true;
    const endVal = value;
    if (prefersReduced || startVal === endVal) {
      setDisplay(endVal);
      prevRef.current = endVal;
      return;
    }

    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(startVal + (endVal - startVal) * eased);
      if (t < 1) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        setDisplay(endVal);
        prevRef.current = endVal;
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [value, durationMs, prefersReduced, inView, animateOnView]);

  return (
    <span ref={ref} className={`tabular-nums ${className}`}>
      {formatter(display)}
    </span>
  );
};
