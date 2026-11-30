import { Brain, Sparkles } from "lucide-react";

import { DataBadge } from "@/components/data-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
    <Card className="border-teal-500/20 bg-gradient-to-br from-teal-500/5 to-blue-500/5">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-sm">
          <span className="flex size-7 items-center justify-center rounded-lg bg-teal-500/15 text-teal-600 dark:text-teal-300">
            <Brain className="size-4" />
          </span>
          How the AI works
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm text-muted-foreground">
        <p>
          <span className="font-medium text-foreground">
            1. Daily area severity (Kaggle data):
          </span>{" "}
          trained on 8,936 daily Bengaluru rows using strictly pre-trip features
          (area, road, weather, scheduled roadwork, weekday, month) with a
          time-based split (no leakage). Areas outside the 8 Kaggle areas map to
          the nearest covered area (e.g. Hebbal for Sir MVIT / Yelahanka).
        </p>
        <p>
          <span className="font-medium text-foreground">
            2. Hourly multiplier:
          </span>{" "}
          since the Kaggle CSV is daily-only, 15-minute slots scale by{" "}
          <code>traffic_real.csv</code> if provided, else user-logged commutes
          (&ge;5 logs), else a clearly labelled assumed curve peaking 8–10 AM
          and 5–8 PM.
        </p>
        <p>
          <span className="font-medium text-foreground">
            3. Carpool matching:
          </span>{" "}
          DBSCAN clusters pickup points, filters by &le;2 km pickup, &le;2 km
          drop, &plusmn;20 min departure &amp; same direction, and scores 40%
          pickup + 40% drop + 20% time.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Badge variant="secondary" className="gap-1">
            <Sparkles className="size-3" />
            {metrics?.model ?? "LinearRegression (Pre-trip)"}
          </Badge>
          {metrics?.mae_kmph !== undefined && (
            <Badge variant="secondary">MAE {metrics.mae_kmph} km/h</Badge>
          )}
          {metrics?.r2 !== undefined && (
            <Badge variant="secondary">R² {metrics.r2}</Badge>
          )}
          {metrics?.n_samples !== undefined && (
            <Badge variant="secondary">{metrics.n_samples} daily rows</Badge>
          )}
          <DataBadge kind="Real data" label="Kaggle" />
          <DataBadge kind={hourlyKind} label="Hourly" />
        </div>
      </CardContent>
    </Card>
  );
}
