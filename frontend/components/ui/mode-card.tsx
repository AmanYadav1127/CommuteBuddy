"use client";

import type { CSSProperties, ReactNode } from "react";

import { cn } from "@/lib/utils";

/*
 * Tilted hanging card wall concept adapted from DeckRackAddToCart in
 * Slab Skate Shop Template (MIT License — Kedhareswer Naidu), rewritten with
 * inline transit vector graphics and Tailwind/CSS transforms (no external images).
 */

export interface ModeCardProps {
  id: string;
  name: string;
  tagline: string;
  metric: string;
  badgeText: string;
  icon: ReactNode;
  accentGradient: string;
  tiltDeg: number;
  delayMs: number;
  selected?: boolean;
  onSelect?: () => void;
  className?: string;
}

export function ModeCard({
  name,
  tagline,
  metric,
  badgeText,
  icon,
  accentGradient,
  tiltDeg,
  delayMs,
  selected = false,
  onSelect,
  className,
}: ModeCardProps) {
  const cardStyle = {
    "--card-tilt": `${tiltDeg}deg`,
    animationDelay: `${delayMs}ms`,
  } as CSSProperties;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      style={cardStyle}
      data-selected={selected ? "true" : "false"}
      className={cn(
        "cb-mode-card group relative flex w-full flex-col justify-between overflow-hidden rounded-[24px] border p-5 text-left transition-colors",
        "min-h-[230px] sm:min-h-[268px]",
        "bg-[var(--glass-bg)] backdrop-blur-xl",
        selected
          ? "border-[var(--lime)] ring-2 ring-[#e8ff59]/40 shadow-[0_26px_54px_-22px_rgba(232,255,89,0.28)]"
          : "border-[var(--glass-border)] shadow-[var(--glass-shadow)] hover:border-foreground/30",
        className
      )}
    >
      {/* Subtle architectural gradient sheen */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0 opacity-75 transition-opacity duration-300 group-hover:opacity-100",
          accentGradient
        )}
      />

      {/* Mounting pin & arm notch inspired by the rack wall */}
      <div className="relative z-10 flex items-center justify-between gap-2">
        <span
          className={cn(
            "inline-flex size-10 items-center justify-center rounded-2xl border transition-transform duration-300 group-hover:scale-105",
            selected
              ? "border-[var(--lime)] bg-[var(--lime)] text-[var(--lime-ink)]"
              : "border-border bg-background/70 text-foreground"
          )}
        >
          {icon}
        </span>

        <span
          aria-hidden="true"
          className="h-2.5 w-2.5 rounded-full border border-foreground/30 bg-background shadow-inner"
        />
      </div>

      {/* Inline geometric route arc */}
      <svg
        aria-hidden="true"
        viewBox="0 0 180 48"
        className="relative z-10 my-3 w-full opacity-55 transition-opacity group-hover:opacity-90"
        fill="none"
      >
        <path
          d="M6 38C44 38 62 12 96 12C130 12 146 34 174 34"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
        <circle cx="6" cy="38" r="3" fill="currentColor" />
        <circle
          cx="174"
          cy="34"
          r="3.5"
          fill={selected ? "#e8ff59" : "currentColor"}
        />
      </svg>

      <div className="relative z-10 mt-auto space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-lg uppercase tracking-tight text-foreground sm:text-xl">
            {name}
          </h3>
          <span className="rounded-full border border-border bg-background/75 px-2.5 py-0.5 text-[10px] font-semibold tracking-wide text-muted-foreground">
            {badgeText}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">{tagline}</p>
        <p className="pt-1 text-xs font-semibold tabular-nums lime-accent-text">
          {metric}
        </p>
      </div>
    </button>
  );
}
