"use client";

import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { GlassCard } from "@/components/ui/glass-card";
import { cn } from "@/lib/utils";

function useCountUp(target: number, durationMs = 650): number {
  const [val, setVal] = useState(target);

  useEffect(() => {
    if (!Number.isFinite(target) || target === 0) {
      const t = window.setTimeout(() => setVal(target), 0);
      return () => clearTimeout(t);
    }

    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      const t = window.setTimeout(() => setVal(target), 0);
      return () => clearTimeout(t);
    }

    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      setVal(target * eased);
      if (p < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setVal(target);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, durationMs]);

  return val;
}

export function StatCard({
  title,
  value,
  numericValue,
  prefix = "",
  suffix = "",
  decimals = 0,
  subtitle,
  icon: Icon,
  highlighted = false,
  sparkline = [34, 42, 38, 55, 62, 58, 76],
  href,
}: {
  title: string;
  value: string;
  numericValue?: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  subtitle?: string;
  icon: LucideIcon;
  tone?: "teal" | "blue" | "amber" | "green";
  highlighted?: boolean;
  sparkline?: number[];
  href?: string;
}) {
  const animated = useCountUp(numericValue ?? 0);
  const shownValue =
    numericValue !== undefined
      ? `${prefix}${
          decimals > 0
            ? animated.toFixed(decimals)
            : Math.round(animated).toLocaleString("en-IN")
        }${suffix}`
      : value;

  const min = Math.min(...sparkline);
  const max = Math.max(...sparkline) || 1;
  const points = sparkline
    .map((pt, i) => {
      const x = (i / Math.max(sparkline.length - 1, 1)) * 68 + 2;
      const y = 20 - ((pt - min) / Math.max(max - min, 1)) * 14;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const card = (
    <GlassCard
      highlighted={highlighted}
      interactive
      className={cn(
        "flex flex-col justify-between gap-3 p-5 transition-all duration-200",
        href &&
          "cursor-pointer group-hover:-translate-y-1 group-hover:border-[var(--lime)]/60 group-hover:shadow-lg"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-muted-foreground">
            {title}
          </p>
          <p
            className={cn(
              "font-display mt-2 text-2xl tracking-tight tabular-nums sm:text-3xl",
              highlighted ? "lime-accent-text" : "text-foreground"
            )}
          >
            {shownValue}
          </p>
        </div>
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-xl border transition-transform duration-200 group-hover:scale-105",
            highlighted
              ? "border-[var(--lime)] bg-[var(--lime)] text-[var(--lime-ink)]"
              : "border-border bg-secondary/70 text-foreground"
          )}
        >
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>

      <div className="flex items-end justify-between gap-2 pt-1">
        {subtitle ? (
          <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>
        ) : (
          <span />
        )}
        <svg
          width="72"
          height="24"
          viewBox="0 0 72 24"
          fill="none"
          aria-hidden="true"
          className={cn(
            "shrink-0",
            highlighted ? "lime-accent-text" : "text-muted-foreground/70"
          )}
        >
          <polyline
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={points}
          />
        </svg>
      </div>
    </GlassCard>
  );

  if (href) {
    return (
      <Link
        href={href}
        className="group block rounded-[24px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--lime)]"
      >
        {card}
      </Link>
    );
  }
  return card;
}
