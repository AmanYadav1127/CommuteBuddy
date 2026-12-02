"use client";

import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

export interface WordmarkProps {
  size?: "hero" | "section" | "footer";
  animate?: boolean;
  align?: "left" | "center";
  className?: string;
}

/**
 * Oversized "Commute Buddy" architectural wordmark rendered with Archivo Black
 * and an inline vector route glyph (adapted motion concept from Slab template,
 * MIT License — Kedhareswer Naidu, rewritten without external images).
 */
export function Wordmark({
  size = "hero",
  animate = true,
  align = "center",
  className,
}: WordmarkProps) {
  const sizeCls =
    size === "hero"
      ? "text-[clamp(2.85rem,10.5vw,8.75rem)] leading-[0.88]"
      : size === "footer"
        ? "text-[clamp(2.4rem,8vw,6.75rem)] leading-[0.9]"
        : "text-[clamp(2rem,5.2vw,4rem)] leading-[0.94]";

  const alignCls =
    align === "center" ? "text-center items-center" : "text-left items-start";

  const delayStyle: CSSProperties = animate ? { animationDelay: "90ms" } : {};

  return (
    <div
      className={cn(
        "flex flex-col select-none",
        alignCls,
        animate && "cb-wordmark-rise",
        className
      )}
      style={delayStyle}
    >
      <div className="inline-flex items-center gap-2.5 sm:gap-4">
        <span
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-secondary/90 sm:size-11"
          aria-hidden="true"
        >
          <svg
            viewBox="0 0 32 32"
            className="size-4 sm:size-6"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <path
              d="M6 22C10 22 11 10 16 10C21 10 22 22 26 22"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <circle cx="6" cy="22" r="3" fill="var(--lime)" stroke="#0e1311" strokeWidth="1.5" />
            <circle cx="26" cy="22" r="3" fill="var(--lime)" stroke="#0e1311" strokeWidth="1.5" />
          </svg>
        </span>
        <span className="eyebrow">Bengaluru Campus Mobility</span>
      </div>

      <span
        className={cn(
          "font-display mt-3 block uppercase tracking-[-0.03em] text-foreground",
          sizeCls
        )}
      >
        Commute{" "}
        <span className="relative inline-block">
          <span className="lime-accent-text">Buddy</span>
          <span
            aria-hidden="true"
            className="mt-1 block h-1.5 w-full rounded-full bg-[var(--lime)] sm:h-2"
          />
        </span>
      </span>
    </div>
  );
}
