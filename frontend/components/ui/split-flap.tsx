"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/*
 * Character-by-character SplitFlap display board.
 * Mechanical glyph stepping & flap motion adapted from FlipboardCheckoutCounter in
 * Slab Skate Shop Template (MIT License — Kedhareswer Naidu).
 */

const GLYPHS = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789:-/";

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    !!window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function FlapCell({
  target,
  delayMs,
  accent,
  compact,
}: {
  target: string;
  delayMs: number;
  accent?: boolean;
  compact?: boolean;
}) {
  const [char, setChar] = useState(target);
  const [flipCount, setFlipCount] = useState(0);
  const currentRef = useRef(target);

  useEffect(() => {
    if (target === currentRef.current) return;

    const commit = (next: string) => {
      currentRef.current = next;
      setChar(next);
      setFlipCount((c) => c + 1);
    };

    const timers: number[] = [];

    if (prefersReducedMotion() || target === " ") {
      timers.push(window.setTimeout(() => commit(target), 0));
      return () => timers.forEach(clearTimeout);
    }

    let step = 0;
    const totalSteps = 2 + Math.floor(Math.random() * 3);

    const tick = () => {
      step += 1;
      if (step > totalSteps) {
        commit(target);
        return;
      }
      commit(GLYPHS[Math.floor(Math.random() * GLYPHS.length)]);
      timers.push(window.setTimeout(tick, 48));
    };

    timers.push(window.setTimeout(tick, delayMs));
    return () => timers.forEach(clearTimeout);
  }, [target, delayMs]);

  return (
    <span
      className={cn(
        "relative inline-grid place-items-center overflow-hidden rounded-[5px] border border-black/10 bg-gradient-to-b from-[#ffffff] to-[#e9ebef] font-display tabular-nums shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_4px_rgba(0,0,0,0.08)] dark:border-white/10 dark:from-[#1d2420] dark:to-[#101512] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_2px_4px_rgba(0,0,0,0.45)]",
        compact
          ? "h-8 w-[1.45rem] text-sm sm:h-9 sm:w-[1.65rem] sm:text-base"
          : "h-10 w-[1.65rem] text-base sm:h-12 sm:w-[2.1rem] sm:text-xl",
        accent ? "text-[var(--lime-text)]" : "text-[#1d1d1f] dark:text-[#f2efe6]"
      )}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-black/15 dark:bg-black/55"
      />
      <span key={flipCount} className="cb-flap-glyph leading-none">
        {char === " " ? "\u00A0" : char}
      </span>
    </span>
  );
}

export interface SplitFlapProps {
  lines: string[];
  label?: string;
  badge?: string;
  compact?: boolean;
  highlightSecondLine?: boolean;
  className?: string;
}

export function SplitFlap({
  lines,
  label = "DEPARTURE BOARD",
  badge,
  compact = false,
  highlightSecondLine = true,
  className,
}: SplitFlapProps) {
  const maxLen = Math.max(
    12,
    ...lines.map((line) => line.trimEnd().length)
  );

  return (
    <div
      role="region"
      aria-label={`${label}: ${lines.join(" / ")}`}
      className={cn(
        "relative rounded-3xl border border-black/10 bg-gradient-to-b from-[#ffffff] to-[#f1f2f6] p-4 sm:p-5 text-[#1d1d1f] shadow-[0_18px_40px_-20px_rgba(0,0,0,0.14)] dark:border-white/12 dark:from-[#171d1a] dark:to-[#0b0f0d] dark:text-[#f2efe6] dark:shadow-[0_24px_56px_-24px_rgba(0,0,0,0.75)]",
        className
      )}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-2.5 dark:border-white/10">
        <span className="text-[10px] font-bold tracking-[0.24em] uppercase text-muted-foreground dark:text-[#aeb3a8]">
          {label}
        </span>
        {badge ? (
          <span className="inline-flex items-center rounded-full border border-[var(--lime)]/35 bg-[var(--lime)]/12 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-[var(--lime-text)]">
            {badge}
          </span>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        {lines.map((rawLine, rowIdx) => {
          const normalized = rawLine.toUpperCase().padEnd(maxLen, " ").slice(0, maxLen);
          const isAccent = highlightSecondLine && rowIdx === 1;
          return (
            <div
              key={`${rowIdx}-${normalized.length}`}
              className="flex flex-wrap items-center gap-1"
              aria-label={rawLine}
            >
              {normalized.split("").map((ch, colIdx) => (
                <FlapCell
                  key={colIdx}
                  target={ch}
                  delayMs={rowIdx * 110 + colIdx * 24}
                  accent={isAccent}
                  compact={compact}
                />
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
