import { Brain, Sparkles } from "lucide-react";

import { DataBadge } from "@/components/data-badge";
import { Badge } from "@/components/ui/badge";
import { GlassCard } from "@/components/ui/glass-card";
import type { ModelMetrics } from "@/lib/types";

export function HowAiWorks({ metrics }: { metrics?: ModelMetrics }) {
  const hourlySource = metrics?.hourly_profile_source ?? "assumed";
  const hourlyKind =
    hourlySource === "real"
      ? "Real data"
      : hourlySource === "user-logged"
      ? "Estimate"
      : "Assumed";

  return (
    <GlassCard>
      <div className="mb-3 flex items-center gap-2.5">
        <span className="flex size-8 items-center justify-center rounded-xl bg-[var(--lime)] text-[var(--lime-ink)]">
          <Brain className="size-4" aria-hidden="true" />
        </span>
        <h3 className="font-display text-sm uppercase tracking-tight text-foreground">
          How the AI works
        </h3>
      </div>

      <div className="space-y-3 text-xs leading-relaxed text-muted-foreground sm:text-sm">
        <p>
          <span className="font-semibold text-foreground">
            1. Daily area severity (Kaggle data):
          </span>{" "}
          trained on 8,936 daily Bengaluru rows using pre-trip features (area,
          road, weather, roadwork, weekday, month) with a time-based split. Unseen
          areas fall back to the nearest Kaggle area.
        </p>
        <p>
          <span className="font-semibold text-foreground">
            2. Hourly multiplier:
          </span>{" "}
          15-minute slots scale by <code>traffic_real.csv</code> if provided,
          else user-logged commutes (&ge;5 logs), else an assumed Bengaluru
          peak curve.
        </p>
        <p>
          <span className="font-semibold text-foreground">
            3. Carpool matching:
          </span>{" "}
          DBSCAN clusters pickup coordinates, enforces &le;2 km pickup/drop &amp;
          &plusmn;20 min window, excludes admins, and pairs shared cab/auto
          riders or driver-offered seats.
        </p>

        <div className="flex flex-wrap gap-2 pt-1">
          <Badge variant="secondary" className="gap-1 rounded-full">
            <Sparkles className="size-3" aria-hidden="true" />
            {metrics?.model ?? "LinearRegression (Pre-trip)"}
          </Badge>
          {metrics?.mae_kmph !== undefined && (
            <Badge variant="secondary" className="rounded-full tabular-nums">
              MAE {metrics.mae_kmph} km/h
            </Badge>
          )}
          {metrics?.r2 !== undefined && (
            <Badge variant="secondary" className="rounded-full tabular-nums">
              R² {metrics.r2}
            </Badge>
          )}
          {metrics?.n_samples !== undefined && (
            <Badge variant="secondary" className="rounded-full tabular-nums">
              {metrics.n_samples} daily rows
            </Badge>
          )}
          <DataBadge kind="Real data" label="Kaggle" />
          <DataBadge kind={hourlyKind} label="Hourly" />
        </div>
      </div>
    </GlassCard>
  );
}
