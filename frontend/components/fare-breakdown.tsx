"use client";

import { Users } from "lucide-react";

import { DataBadge } from "@/components/data-badge";
import { Badge } from "@/components/ui/badge";
import { inr } from "@/lib/format";
import type { FareBreakdown } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * Displays the shared ride best-case price at full capacity plus the
 * full group-size split table (from max_people down to 1) computed
 * by the single backend `calculate_group_fare_breakdown` helper.
 */
export function FareBreakdownBox({
  breakdown,
  fareBadge = "Estimate",
  compact = false,
}: {
  breakdown?: FareBreakdown | null;
  fareBadge?: string;
  compact?: boolean;
}) {
  if (!breakdown || breakdown.rows.length === 0) return null;

  const validRows = breakdown.rows.filter(
    (r) => r.people >= breakdown.confirmed_people && r.people <= breakdown.max_people
  );
  if (validRows.length === 0) return null;

  return (
    <div
      className={cn(
        "rounded-2xl border border-border/80 bg-secondary/35",
        compact ? "space-y-2 p-3" : "space-y-2.5 p-3.5"
      )}
    >
      {/* Headline: Best-case full-capacity price + Total fare + Real/Estimate badge */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">
            <span className="font-display text-base tabular-nums lime-accent-text">
              {inr(breakdown.best_case_per_person)} each
            </span>{" "}
            <span>
              if the ride is full ({breakdown.max_people}{" "}
              {breakdown.max_people === 1 ? "person" : "people"})
            </span>
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
            <span>Total fare: {inr(breakdown.total_fare)}</span>
            <DataBadge kind={fareBadge} />
          </p>
        </div>

        <Badge
          variant="secondary"
          className="gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold"
        >
          <Users className="size-3" aria-hidden="true" />
          {breakdown.confirmed_people}/{breakdown.max_people} confirmed
        </Badge>
      </div>

      {/* Group-size breakdown table */}
      <div
        role="table"
        aria-label="Fare split by group size"
        className={cn("grid gap-1.5", compact ? "grid-cols-1" : "sm:grid-cols-2")}
      >
        {validRows.map((row) => (
          <div
            key={row.people}
            role="row"
            className={cn(
              "flex min-w-0 items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs transition-colors",
              row.is_current
                ? "border-[var(--lime)] bg-[var(--lime)]/18 font-semibold text-foreground shadow-[0_0_0_1px_color-mix(in_srgb,var(--lime)_35%,transparent)]"
                : "border-border/60 bg-background/55 text-muted-foreground"
            )}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="whitespace-nowrap">
                {row.people} {row.people === 1 ? "person" : "people"}
              </span>
              {row.is_current && (
                <Badge className="shrink-0 rounded-full bg-[var(--lime)] px-1.5 py-0 text-[9px] font-bold text-[var(--lime-ink)]">
                  Current
                </Badge>
              )}
              {!row.is_current && row.is_full && (
                <span className="shrink-0 text-[10px] opacity-80">(full)</span>
              )}
            </span>
            <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-foreground">
              {inr(row.per_person)}
              {row.rounded ? "↑" : ""}
            </span>
          </div>
        ))}
      </div>

      {/* Required warning + rounding note */}
      <div className="space-y-0.5 text-[11px] text-muted-foreground">
        <p>{breakdown.share_note}</p>
        {breakdown.rounding_note && (
          <p className="text-[10px] italic">↑ {breakdown.rounding_note}</p>
        )}
      </div>
    </div>
  );
}
