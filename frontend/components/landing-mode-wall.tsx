"use client";

import { Bike, Bus, Car, IndianRupee, TrainFront } from "lucide-react";
import { useState } from "react";

import { GlassCard } from "@/components/ui/glass-card";
import { ModeCard } from "@/components/ui/mode-card";

const MODE_ITEMS = [
  {
    id: "bus",
    name: "Bus",
    tagline: "BMTC feeder & Kempegowda trunk buses with student pass support.",
    metric: "Sample: ₹25 · 42 min",
    badgeText: "Sample estimate",
    tiltDeg: -5,
    delayMs: 80,
    accentGradient:
      "bg-gradient-to-br from-emerald-500/15 via-transparent to-transparent",
    detail:
      "Sample BMTC fare range uses configurable corridor brackets in backend/config/fares.json (marked as placeholder estimate until verified).",
  },
  {
    id: "metro",
    name: "Metro",
    tagline: "Namma Metro shown honestly only when station is within 2 km.",
    metric: "Sample: ₹35 · 26 min",
    badgeText: "Distance gated",
    tiltDeg: -2.2,
    delayMs: 170,
    accentGradient:
      "bg-gradient-to-br from-cyan-400/15 via-transparent to-transparent",
    detail:
      "Honest availability rule: Metro is hidden for Sir MVIT (>2 km from Green/Yellow line) and shown automatically for campuses like RVCE & BMSCE.",
  },
  {
    id: "auto",
    name: "Auto",
    tagline: "Point-to-point meter & last-mile auto estimate from station or gate.",
    metric: "Sample: ₹125 · 24 min",
    badgeText: "Sample estimate",
    tiltDeg: 0.6,
    delayMs: 260,
    accentGradient:
      "bg-gradient-to-br from-[#e8ff59]/18 via-transparent to-transparent",
    detail:
      "Calculated from OSRM road distance (cached in SQLite, haversine × 1.3 fallback) × Bengaluru auto meter slab.",
  },
  {
    id: "cab",
    name: "Cab",
    tagline: "4-seat cab carpool split cleanly between verified campus classmates.",
    metric: "Sample: ₹49 split · 28 min",
    badgeText: "Sample split",
    tiltDeg: 2.8,
    delayMs: 350,
    accentGradient:
      "bg-gradient-to-br from-amber-400/15 via-transparent to-transparent",
    detail:
      "Matching splits cab fares dynamically by active cluster size (up to 4 seats) among verified students going to the same college.",
  },
  {
    id: "bike",
    name: "Bike",
    tagline: "Two-wheeler fuel & CO₂ baseline comparison against shared modes.",
    metric: "Sample: ₹24 · 22 min",
    badgeText: "Sample estimate",
    tiltDeg: 5.2,
    delayMs: 440,
    accentGradient:
      "bg-gradient-to-br from-violet-400/15 via-transparent to-transparent",
    detail:
      "Includes per-km petrol cost estimate and lets you compare solo riding vs shared bus/carpool savings.",
  },
] as const;

function modeIcon(id: string) {
  switch (id) {
    case "bus":
      return <Bus className="size-5" aria-hidden="true" />;
    case "metro":
      return <TrainFront className="size-5" aria-hidden="true" />;
    case "auto":
      return <IndianRupee className="size-5" aria-hidden="true" />;
    case "cab":
      return <Car className="size-5" aria-hidden="true" />;
    default:
      return <Bike className="size-5" aria-hidden="true" />;
  }
}

export function LandingModeWall() {
  const [selectedId, setSelectedId] = useState<string>("cab");
  const active =
    MODE_ITEMS.find((item) => item.id === selectedId) ?? MODE_ITEMS[3];

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 lg:gap-4 py-4">
        {MODE_ITEMS.map((item) => (
          <ModeCard
            key={item.id}
            id={item.id}
            name={item.name}
            tagline={item.tagline}
            metric={item.metric}
            badgeText={item.badgeText}
            icon={modeIcon(item.id)}
            accentGradient={item.accentGradient}
            tiltDeg={item.tiltDeg}
            delayMs={item.delayMs}
            selected={active.id === item.id}
            onSelect={() => setSelectedId(item.id)}
          />
        ))}
      </div>

      <GlassCard className="mx-auto max-w-3xl py-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-[var(--lime)] text-[var(--lime-ink)]">
              {modeIcon(active.id)}
            </span>
            <div>
              <p className="text-xs font-bold tracking-[0.18em] uppercase text-muted-foreground">
                Selected mode · Sample preview
              </p>
              <p className="font-display text-base uppercase text-foreground">
                {active.name} — {active.metric}
              </p>
            </div>
          </div>
          <span className="inline-flex w-fit rounded-full border border-border bg-background/70 px-3 py-1 text-[11px] font-medium text-muted-foreground">
            Interactive card wall
          </span>
        </div>
        <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
          {active.detail}
        </p>
      </GlassCard>
    </div>
  );
}
