"use client";

import { useEffect, useRef } from "react";

export function ScrollProgressBar() {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let ticking = false;
    const update = () => {
      const el = barRef.current;
      if (el) {
        const doc = document.documentElement;
        const max = doc.scrollHeight - window.innerHeight || 1;
        const pct = Math.min(Math.max(doc.scrollTop / max, 0), 1);
        el.style.transform = `scaleX(${pct})`;
      }
      ticking = false;
    };
    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(update);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    update();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div
      ref={barRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[3px] origin-left scale-x-0 bg-gradient-to-r from-[#0a84ff] via-[#bf5af2] to-[#ff375f]"
    />
  );
}
