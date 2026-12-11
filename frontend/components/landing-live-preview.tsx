"use client";

import { useEffect, useState } from "react";

import { DataBadge } from "@/components/data-badge";
import { ModeIcon } from "@/components/mode-icon";
import { Badge } from "@/components/ui/badge";
import { GlassCard } from "@/components/ui/glass-card";
import { Skeleton } from "@/components/ui/skeleton";
import { SplitFlap } from "@/components/ui/split-flap";
import { api } from "@/lib/api";
import { formatClock, inr } from "@/lib/format";
import type { BestTimeResponse, RouteCompareResponse } from "@/lib/types";

export function LandingRoutePreview() {
  const [data, setData] = useState<RouteCompareResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    api
      .post<RouteCompareResponse>("/api/route/compare", {
        home_area: "Yelahanka",
        destination_area: "Sir M. Visvesvaraya Institute of Technology",
        departure_time: "08:30",
        rain: false,
      })
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {
        if (active) setData(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return <Skeleton className="h-96 rounded-[24px]" />;
  }

  if (!data) {
    return (
      <GlassCard highlighted>
        <p className="eyebrow">Live route engine</p>
        <h3 className="font-display mt-1 text-xl uppercase">
          Connect backend to preview live routes
        </h3>
        <p className="mt-2 text-xs text-muted-foreground">
          Route comparison fares, durations, and metro availability load directly from the Bengaluru backend API.
        </p>
      </GlassCard>
    );
  }

  return (
    <GlassCard highlighted>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div>
          <p className="eyebrow">Live API preview</p>
          <h3 className="font-display mt-1 text-xl uppercase sm:text-2xl">
            {data.home_area} → {data.destination_area}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {data.distance_km.toFixed(2)} km road distance
          </p>
        </div>
        <DataBadge kind="Real data" />
      </div>

      <div className="mt-4 space-y-2.5">
        {data.options.slice(0, 4).map((row) => (
          <div
            key={row.mode}
            className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-background/60 px-3.5 py-2.5"
          >
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-foreground">
              <ModeIcon mode={row.mode} className="size-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{row.label}</p>
              <div className="mt-0.5 flex items-center gap-2">
                <span className="text-xs text-muted-foreground tabular-nums">
                  {row.time_minutes} min
                </span>
                {row.data_badge && <DataBadge kind={row.data_badge} />}
              </div>
            </div>
            <span className="font-display text-base tabular-nums">
              {inr(row.cost)}
            </span>
            {row.best_for?.[0] && (
              <Badge variant="outline" className="rounded-full text-[10px]">
                {row.best_for[0]}
              </Badge>
            )}
          </div>
        ))}
      </div>
    </GlassCard>
  );
}

export function LandingBestTimePreview() {
  const [data, setData] = useState<BestTimeResponse | null>(null);

  useEffect(() => {
    let active = true;
    api
      .post<BestTimeResponse>("/api/ml/best-time", {
        origin_area: "Yelahanka",
        destination_area: "Sir M. Visvesvaraya Institute of Technology",
        usual_departure: "08:30",
        rain: false,
      })
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {
        if (active) setData(null);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!data) {
    return (
      <SplitFlap
        lines={["LEAVE --:--", "WAIT FOR API"]}
        label="BEST TIME TO LEAVE"
        badge="ML Predictor"
      />
    );
  }

  return (
    <SplitFlap
      lines={[
        `LEAVE ${formatClock(data.best_time)}`,
        data.savings_minutes > 0 ? `SAVE ${data.savings_minutes} MIN` : `${data.best_minutes} MIN TRIP`,
      ]}
      label={`BEST TIME · ${data.origin_area.toUpperCase()}`}
      badge="Live ML"
    />
  );
}
