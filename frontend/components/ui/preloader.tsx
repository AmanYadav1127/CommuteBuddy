"use client";

import { useEffect, useRef, useState } from "react";

/*
 * Curtain-split Preloader with wordmark fill tracking real page/font readiness
 * and an enforced 1.5s minimum duration. Shown once per browser session
 * (sessionStorage) and skipped automatically when prefers-reduced-motion is on.
 *
 * Adapted from Slab Skate Shop Template (MIT License — Kedhareswer Naidu).
 */

const SESSION_KEY = "cb_preloader_seen";
const MIN_DURATION_MS = 1500;

export function Preloader() {
  const [phase, setPhase] = useState<"load" | "leave" | "done">("load");
  const pctRef = useRef<HTMLSpanElement | null>(null);
  const fillRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      !!window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let alreadySeen = false;
    try {
      alreadySeen = window.sessionStorage.getItem(SESSION_KEY) === "1";
    } catch {
      alreadySeen = false;
    }

    if (reduced || alreadySeen) {
      const quick = window.setTimeout(() => setPhase("done"), 0);
      return () => clearTimeout(quick);
    }

    try {
      window.sessionStorage.setItem(SESSION_KEY, "1");
    } catch {
      // Ignore storage errors in private contexts
    }

    // Track real document + font loading readiness
    let readyFraction = 0.25;
    if (document.readyState === "complete") {
      readyFraction = 0.7;
    } else {
      const onWinLoad = () => {
        readyFraction = Math.max(readyFraction, 0.8);
      };
      window.addEventListener("load", onWinLoad, { once: true });
    }

    const fontsPromise = document.fonts?.ready ?? Promise.resolve();
    fontsPromise.then(() => {
      readyFraction = 1;
    });

    const t0 = performance.now();
    let shownProgress = 0;
    let lastTime = t0;
    let rafId = 0;
    let stopped = false;
    const exitTimers: number[] = [];

    const tick = (now: number) => {
      if (stopped) return;
      const elapsed = now - t0;
      const timeFraction = Math.min(1, elapsed / MIN_DURATION_MS);
      const effectiveReady = elapsed > 2800 ? 1 : readyFraction;
      const goal = Math.min(effectiveReady, timeFraction);

      const dt = Math.min(1000, Math.max(0, now - lastTime));
      lastTime = now;
      shownProgress +=
        (goal - shownProgress) * (1 - Math.pow(0.84, dt / 16.67));

      if (goal >= 1 && shownProgress > 0.992) {
        shownProgress = 1;
      }

      if (pctRef.current) {
        pctRef.current.textContent = String(
          Math.round(shownProgress * 100)
        ).padStart(3, "0");
      }
      if (fillRef.current) {
        fillRef.current.style.clipPath = `inset(0 ${(100 - shownProgress * 100).toFixed(2)}% 0 0)`;
      }

      if (shownProgress >= 1) {
        stopped = true;
        setPhase("leave");
        exitTimers.push(window.setTimeout(() => setPhase("done"), 680));
        return;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    const watchdog = window.setInterval(() => {
      const now = performance.now();
      if (now - lastTime > 250) tick(now);
    }, 250);

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      window.clearInterval(watchdog);
      exitTimers.forEach(clearTimeout);
    };
  }, []);

  if (phase === "done") return null;

  const leaving = phase === "leave";

  return (
    <div
      role="status"
      aria-label="Loading CommuteBuddy"
      className="fixed inset-0 z-[100] pointer-events-auto"
    >
      {/* Split graphite curtains */}
      <div
        className="absolute inset-x-0 top-0 h-[50.5%] bg-[#0e1311] transition-transform duration-700 ease-[cubic-bezier(0.65,0,0.2,1)]"
        style={{ transform: leaving ? "translateY(-100%)" : "translateY(0)" }}
      />
      <div
        className="absolute inset-x-0 bottom-0 h-[50.5%] bg-[#0e1311] transition-transform duration-700 ease-[cubic-bezier(0.65,0,0.2,1)]"
        style={{ transform: leaving ? "translateY(100%)" : "translateY(0)" }}
      />

      {/* Centered painted wordmark */}
      <div
        className="relative z-10 flex h-full flex-col items-center justify-center px-6 transition-all duration-300"
        style={{
          opacity: leaving ? 0 : 1,
          transform: leaving ? "translateY(-16px)" : "translateY(0)",
          filter: leaving ? "blur(6px)" : "none",
        }}
      >
        <div className="relative select-none text-center">
          <p
            aria-hidden="true"
            className="font-display text-[clamp(2.2rem,8vw,5.5rem)] uppercase tracking-[-0.03em] text-[#f2efe6]/15"
          >
            Commute Buddy
          </p>
          <div
            ref={fillRef}
            className="pointer-events-none absolute inset-0"
            style={{ clipPath: "inset(0 100% 0 0)" }}
          >
            <p className="font-display text-[clamp(2.2rem,8vw,5.5rem)] uppercase tracking-[-0.03em] text-[#f2efe6]">
              Commute <span className="text-[#e8ff59]">Buddy</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setPhase("done")}
          className="mt-8 rounded-full border border-white/15 px-3.5 py-1 text-[11px] font-semibold tracking-[0.18em] uppercase text-[#b2b5ab] transition-colors hover:border-[var(--lime)] hover:text-[#e8ff59]"
        >
          Skip intro
        </button>
      </div>

      {/* Bottom progress bar & counter */}
      <div
        className="pointer-events-none absolute inset-x-6 bottom-6 z-10 flex items-end justify-between text-[#aeb3a8] transition-all duration-300"
        style={{
          opacity: leaving ? 0 : 1,
          transform: leaving ? "translateY(-12px)" : "translateY(0)",
        }}
      >
        <span className="text-[11px] font-bold tracking-[0.22em] uppercase">
          Calibrating Bengaluru Corridors
        </span>
        <span className="font-display text-3xl leading-none tabular-nums text-[#f2efe6] sm:text-5xl">
          <span ref={pctRef}>000</span>%
        </span>
      </div>
    </div>
  );
}
