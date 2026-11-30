import {
  Bike,
  Brain,
  Bus,
  Car,
  Clock,
  GraduationCap,
  Leaf,
  Map,
  Route,
  ShieldCheck,
  TrainFront,
  Users,
} from "lucide-react";
import Link from "next/link";

import { CollegeDirectory } from "@/components/college-directory";
import { DataBadge } from "@/components/data-badge";
import { DemoButton } from "@/components/demo-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const FEATURES = [
  {
    icon: Route,
    title: "Compare commute modes",
    text: "BMTC bus, auto, cab, bike and Namma Metro (shown only when within 2 km of a station) for your campus.",
  },
  {
    icon: Users,
    title: "Multi-college carpool matching",
    text: "College-scoped by default (pickup <= 2 km, drop <= 2 km, ±20 min, same direction) with optional corridor sharing.",
  },
  {
    icon: Brain,
    title: "ML best time to leave",
    text: "Kaggle daily area-severity model × direction-aware hourly curve predicts 15-min slots (6–11 AM, 4–9 PM).",
  },
  {
    icon: Map,
    title: "OpenStreetMap + OSRM",
    text: "Real road distances cached per college in SQLite (with haversine fallback), campus pin and cluster colours.",
  },
  {
    icon: ShieldCheck,
    title: "USN detection & safety",
    text: "Auto-detects your college from email domain & VTU USN, hides phone until accepted, plus report & block.",
  },
  {
    icon: Leaf,
    title: "Log commutes & impact",
    text: "Log real arrival times & fares to improve the hourly curve and track savings and CO₂ avoided.",
  },
];

const MODES = [
  { icon: Bus, label: "BMTC Bus" },
  { icon: TrainFront, label: "Namma Metro (if <2 km)" },
  { icon: Car, label: "Cab / Carpool" },
  { icon: Bike, label: "Bike" },
];

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b bg-background/80 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500 to-blue-600 text-white shadow-md">
              <GraduationCap className="size-5" />
            </span>
            <div className="leading-tight">
              <p className="text-sm font-bold tracking-tight">CommuteBuddy</p>
              <p className="text-[11px] text-muted-foreground">
                Supports any Bengaluru college
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <ThemeToggle />
            <Button variant="ghost" size="sm" asChild className="hidden sm:inline-flex">
              <Link href="/login">Log in</Link>
            </Button>
            <Button size="sm" asChild>
              <Link href="/signup">Sign up</Link>
            </Button>
          </div>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-teal-500/10 via-transparent to-blue-500/10" />
        <div className="relative mx-auto grid w-full max-w-6xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-2 lg:items-center lg:py-20">
          <div>
            <Badge variant="secondary" className="mb-4 gap-1.5">
              <GraduationCap className="size-3.5" />
              Supports any Bengaluru college (Sir MVIT, RVCE, BMSCE &amp; more)
            </Badge>
            <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl lg:text-6xl">
              Beat the traffic.
              <br />
              <span className="bg-gradient-to-r from-teal-600 to-blue-600 bg-clip-text text-transparent">
                Share the ride to campus.
              </span>
            </h1>
            <p className="mt-5 max-w-xl text-base text-muted-foreground sm:text-lg">
              Built for Bengaluru college students. Auto-detects your college
              from your email domain &amp; USN, compares commute modes honestly,
              predicts the best departure slot, and matches carpools safely.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <DemoButton />
              <Button size="lg" variant="outline" asChild>
                <Link href="/signup">Create an account</Link>
              </Button>
            </div>
            <div className="mt-8 flex flex-wrap gap-x-8 gap-y-3 text-sm">
              {[
                ["10", "Bengaluru colleges"],
                ["25", "Bengaluru areas"],
                ["30", "demo students (3 campuses)"],
              ].map(([value, label]) => (
                <div key={label}>
                  <p className="text-xl font-bold text-teal-600 dark:text-teal-300">
                    {value}
                  </p>
                  <p className="text-xs text-muted-foreground">{label}</p>
                </div>
              ))}
            </div>
          </div>

          <Card className="border-teal-500/20 shadow-xl">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">
                    Yelahanka → Sir MVIT (Default Campus)
                  </CardTitle>
                  <CardDescription>
                    Airport Road Corridor · 7.6 km road distance
                  </CardDescription>
                </div>
                <Badge className="bg-teal-600 text-white">5 matches</Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {[
                { icon: Bus, label: "BMTC Bus", time: "42 min", cost: "₹25", tag: "Cheapest" },
                { icon: Bike, label: "Two-Wheeler / Bike", time: "22 min", cost: "₹24", tag: "Fastest" },
                { icon: Car, label: "Cab (split 4 ways)", time: "28 min", cost: "₹49", tag: "Carpool" },
              ].map((row) => (
                <div
                  key={row.label}
                  className="flex items-center gap-3 rounded-lg border bg-background/60 px-3 py-2.5"
                >
                  <span className="flex size-8 items-center justify-center rounded-lg bg-teal-500/10 text-teal-600 dark:text-teal-300">
                    <row.icon className="size-4" />
                  </span>
                  <span className="flex-1 text-sm font-medium">{row.label}</span>
                  <span className="text-xs text-muted-foreground">{row.time}</span>
                  <span className="text-sm font-semibold">{row.cost}</span>
                  <Badge variant="secondary" className="text-[10px]">
                    {row.tag}
                  </Badge>
                </div>
              ))}
              <div className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                No Namma Metro within 2 km of Sir MVIT — RVCE/BMSCE campuses show Metro when stations are within 2 km.
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-blue-500/10 px-3 py-2 text-xs text-blue-700 dark:text-blue-300">
                <span className="flex items-center gap-1.5">
                  <Clock className="size-4" />
                  Transparent data sources:
                </span>
                <span className="flex gap-1">
                  <DataBadge kind="Real data" />
                  <DataBadge kind="Estimate" />
                  <DataBadge kind="Assumed" />
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Searchable College Directory */}
      <section className="border-y bg-muted/30">
        <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-14 sm:px-6">
          <div className="text-center">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Supported Bengaluru Colleges
            </h2>
            <p className="mx-auto mt-2 max-w-2xl text-sm text-muted-foreground">
              Search active campuses and see student counts. Your college missing?
              Submit it during signup with a map pin!
            </p>
          </div>
          <CollegeDirectory />
        </div>
      </section>

      <section className="border-b bg-background">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-center gap-x-10 gap-y-4 px-4 py-6 sm:px-6">
          <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Honest mode availability
          </span>
          {MODES.map((mode) => (
            <span
              key={mode.label}
              className="flex items-center gap-2 text-sm font-medium text-muted-foreground"
            >
              <mode.icon className="size-4" /> {mode.label}
            </span>
          ))}
        </div>
      </section>

      <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
        <div className="mb-10 text-center">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Everything a Bengaluru student commute needs
          </h2>
          <p className="mx-auto mt-2 max-w-2xl text-sm text-muted-foreground">
            Zero paid APIs, zero API keys. Uses local Kaggle traffic data,
            public OSRM routing (cached in SQLite), scikit-learn and OpenStreetMap.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => (
            <Card key={feature.title}>
              <CardHeader className="pb-2">
                <span className="mb-2 flex size-10 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500/15 to-blue-500/15 text-teal-600 dark:text-teal-300">
                  <feature.icon className="size-5" />
                </span>
                <CardTitle className="text-base">{feature.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">{feature.text}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <footer className="mt-auto border-t">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:px-6">
          <p>CommuteBuddy · Multi-college Bengaluru mini project</p>
          <p>Next.js + FastAPI + scikit-learn + OSRM + OpenStreetMap</p>
        </div>
      </footer>
    </div>
  );
}
