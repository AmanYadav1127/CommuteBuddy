import {
  ArrowRight,
  Bike,
  Bus,
  Car,
  CheckCircle2,
  Clock,
  GraduationCap,
  IndianRupee,
  MapPin,
  ShieldCheck,
  TrainFront,
  Users,
} from "lucide-react";
import Link from "next/link";

import { CollegeDirectory } from "@/components/college-directory";
import { DataBadge } from "@/components/data-badge";
import { DemoButton } from "@/components/demo-button";
import { LandingModeWall } from "@/components/landing-mode-wall";
import { ThemeToggle } from "@/components/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { Preloader } from "@/components/ui/preloader";
import { RevealOnScroll } from "@/components/ui/reveal-on-scroll";
import { SplitFlap } from "@/components/ui/split-flap";
import { Wordmark } from "@/components/ui/wordmark";

const SAMPLE_ROUTE_MODES = [
  {
    icon: Bus,
    name: "BMTC Bus",
    time: "42 min",
    cost: "₹25",
    tag: "Cheapest",
    badge: "Estimate",
  },
  {
    icon: Bike,
    name: "Two-Wheeler / Bike",
    time: "22 min",
    cost: "₹24",
    tag: "Fastest solo",
    badge: "Estimate",
  },
  {
    icon: IndianRupee,
    name: "Auto Rickshaw",
    time: "24 min",
    cost: "₹125",
    tag: "Direct gate",
    badge: "Estimate",
  },
  {
    icon: Car,
    name: "Cab Carpool (4-way split)",
    time: "28 min",
    cost: "₹49",
    tag: "Best shared",
    badge: "Estimate",
  },
];

const CARPOOL_STEPS = [
  {
    num: "01",
    icon: MapPin,
    title: "Post your corridor",
    body: "Pick your home area or drop a map pin. Set departure time, days, and default college gate.",
  },
  {
    num: "02",
    icon: ShieldCheck,
    title: "Verify your campus",
    body: "College emails match USN and auto-verify via OTP. Personal emails carry an explicit Unverified label.",
  },
  {
    num: "03",
    icon: Users,
    title: "Match within 2 km",
    body: "Matched on pickup ≤ 2 km, drop ≤ 2 km, and ±20 min. Phone numbers stay hidden until you accept.",
  },
];

export default function LandingPage() {
  return (
    <div className="relative flex min-h-screen flex-col bg-background text-foreground">
      <Preloader />

      {/* Subtle architectural grid & radial ambient light */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -top-48 left-1/2 h-[540px] w-[780px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--lime)_14%,transparent),transparent)] blur-3xl" />
      </div>

      {/* 1. Navigation */}
      <header className="sticky top-0 z-40 border-b border-border bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex size-10 items-center justify-center rounded-xl bg-[var(--lime)] text-[var(--lime-ink)] shadow-sm">
              <GraduationCap className="size-6" aria-hidden="true" />
            </span>
            <span className="font-display text-sm uppercase tracking-tight sm:text-base">
              CommuteBuddy
            </span>
          </Link>

          <nav
            aria-label="Sections"
            className="hidden items-center gap-1 md:flex"
          >
            {[
              ["#modes", "Modes"],
              ["#sample-route", "Route"],
              ["#best-time", "Best Time"],
              ["#carpool", "Carpool"],
              ["#colleges", "Colleges"],
            ].map(([href, label]) => (
              <a
                key={href}
                href={href}
                className="rounded-full px-3.5 py-1.5 text-[11px] font-bold tracking-[0.16em] uppercase text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                {label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <ThemeToggle />
            <Button
              variant="ghost"
              size="sm"
              asChild
              className="hidden sm:inline-flex rounded-full"
            >
              <Link href="/login">Log in</Link>
            </Button>
            <Button
              size="sm"
              asChild
              className="rounded-full bg-[var(--lime)] px-4 font-bold text-[var(--lime-ink)] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]"
            >
              <Link href="/signup">Sign up</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* 2. Hero with oversized "Commute Buddy" wordmark */}
        <section className="relative overflow-hidden border-b border-border px-4 pb-16 pt-14 sm:px-6 sm:pb-24 sm:pt-20">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-center text-center">
            <Wordmark size="hero" align="center" />

            <p className="mt-7 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Built for Bengaluru campus commutes across{" "}
              <strong className="font-semibold text-foreground">
                Sir MVIT, RVCE, BMSCE &amp; beyond
              </strong>
              . Compare real road times, pick smarter departure slots, and share
              verified rides — with zero paid APIs and honest data badges.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <DemoButton label="Try demo" />
              <Button
                size="lg"
                variant="outline"
                asChild
                className="rounded-full px-6"
              >
                <Link href="/signup">
                  Create account
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>

            <div className="mt-10 grid w-full max-w-2xl grid-cols-3 gap-4 border-t border-border pt-7">
              {[
                ["10", "Bengaluru campuses"],
                ["25", "Traffic corridors"],
                ["15m", "Departure slots"],
              ].map(([val, lbl]) => (
                <div key={lbl}>
                  <p className="font-display text-2xl tabular-nums lime-accent-text sm:text-3xl">
                    {val}
                  </p>
                  <p className="mt-1 text-[11px] font-semibold tracking-[0.14em] uppercase text-muted-foreground">
                    {lbl}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Continuous kinetic ticker */}
        <div
          aria-hidden="true"
          className="overflow-hidden border-b border-border bg-[var(--lime)] py-3 text-[var(--lime-ink)]"
        >
          <div className="cb-ticker-track font-display text-sm uppercase tracking-[0.08em] sm:text-base">
            {[0, 1].map((dup) => (
              <span key={dup} className="whitespace-nowrap pr-4">
                BMTC Bus ✶ Namma Metro (&lt;2 km rule) ✶ Auto Meter ✶ Verified
                Campus Carpools ✶ ML Best Departure Time ✶ Zero Paid API Keys ✶&nbsp;
              </span>
            ))}
          </div>
        </div>

        {/* 3. Wall of 5 tilted mode cards (Bus, Metro, Auto, Cab, Bike) */}
        <section
          id="modes"
          className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-24"
        >
          <RevealOnScroll>
            <div className="mb-10 flex flex-col justify-between gap-4 md:flex-row md:items-end">
              <div>
                <span className="eyebrow">Mode wall · 05 Options</span>
                <h2 className="font-display mt-2 text-3xl uppercase tracking-tight sm:text-5xl">
                  Five ways to reach class.
                </h2>
              </div>
              <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
                Each mode drops into place with honest Bengaluru heuristics.
                Select any tilted card to inspect how fares and station distance
                rules are calculated.
              </p>
            </div>
          </RevealOnScroll>

          <LandingModeWall />
        </section>

        {/* 4. Frosted glass card with a sample route labelled "Sample estimate" */}
        <section
          id="sample-route"
          className="border-y border-border bg-secondary/35 px-4 py-16 sm:px-6 sm:py-24"
        >
          <div className="mx-auto grid w-full max-w-6xl items-center gap-10 lg:grid-cols-[0.95fr_1.15fr]">
            <RevealOnScroll>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="eyebrow">Route preview</span>
                  <Badge className="rounded-full bg-[var(--lime)] text-[var(--lime-ink)] font-bold">
                    Sample estimate
                  </Badge>
                </div>
                <h2 className="font-display mt-3 text-3xl uppercase tracking-tight sm:text-5xl">
                  Yelahanka to Sir MVIT at a glance.
                </h2>
                <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
                  Every route comparison separates real road geometry from cost
                  estimates and assumed hourly traffic curves. Never guess where
                  a number came from.
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground">
                    Live app data badges:
                  </span>
                  <DataBadge kind="Real data" />
                  <DataBadge kind="Estimate" />
                  <DataBadge kind="Assumed" />
                </div>

                <div className="mt-7 flex flex-wrap gap-3">
                  <Button asChild variant="outline" className="rounded-full">
                    <Link href="/planner">
                      Open live Route Planner
                      <ArrowRight className="size-4" aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              </div>
            </RevealOnScroll>

            <RevealOnScroll delayMs={120}>
              <GlassCard highlighted>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                  <div>
                    <p className="eyebrow">Sample estimate · Offline preview</p>
                    <h3 className="font-display mt-1 text-xl uppercase sm:text-2xl">
                      Yelahanka → Sir MVIT
                    </h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Airport Road Corridor · 7.56 km sample route
                    </p>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <Badge
                      variant="secondary"
                      className="rounded-full border border-[var(--lime)]/45 bg-[var(--lime)]/12 text-[11px] font-bold lime-accent-text"
                    >
                      Sample estimate
                    </Badge>
                    <span className="text-[11px] text-muted-foreground">
                      Not live trip telemetry
                    </span>
                  </div>
                </div>

                <div className="mt-4 space-y-2.5">
                  {SAMPLE_ROUTE_MODES.map((row) => (
                    <div
                      key={row.name}
                      className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-background/60 px-3.5 py-2.5"
                    >
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-foreground">
                        <row.icon className="size-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">{row.name}</p>
                        <div className="mt-0.5 flex items-center gap-2">
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {row.time}
                          </span>
                          <DataBadge kind={row.badge} />
                        </div>
                      </div>
                      <span className="font-display text-base tabular-nums">
                        {row.cost}
                      </span>
                      <Badge variant="outline" className="rounded-full text-[10px]">
                        {row.tag}
                      </Badge>
                    </div>
                  ))}
                </div>

                <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-border bg-background/50 px-3.5 py-2.5 text-xs text-muted-foreground">
                  <TrainFront className="mt-0.5 size-4 shrink-0 lime-accent-text" aria-hidden="true" />
                  <span>
                    <strong className="text-foreground">Metro notice:</strong>{" "}
                    No Namma Metro station within 2 km of Sir MVIT — shown
                    automatically on RVCE, BMSCE &amp; city campuses.
                  </span>
                </div>
              </GlassCard>
            </RevealOnScroll>
          </div>
        </section>

        {/* 5. "Best time to leave" section with SplitFlap board */}
        <section
          id="best-time"
          className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-24"
        >
          <div className="grid items-center gap-10 lg:grid-cols-[1.15fr_0.95fr]">
            <RevealOnScroll>
              <SplitFlap
                lines={["LEAVE 8:00", "SAVE 20 MIN"]}
                label="BEST TIME TO LEAVE · SAMPLE"
                badge="Sample estimate"
              />
            </RevealOnScroll>

            <RevealOnScroll delayMs={120}>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="eyebrow">ML Departure Predictor</span>
                  <DataBadge kind="Real data" label="Area Model" />
                  <DataBadge kind="Assumed" label="Hourly Curve" />
                </div>
                <h2 className="font-display mt-3 text-3xl uppercase tracking-tight sm:text-5xl">
                  Leave earlier. Skip the bottleneck.
                </h2>
                <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
                  Combines the Bengaluru Kaggle area severity model with a
                  direction-aware hourly multiplier across every 15-minute slot
                  between 6–11 AM and 4–9 PM, with a rain toggle.
                </p>
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <Button
                    asChild
                    className="rounded-full bg-[var(--lime)] px-5 font-bold text-[var(--lime-ink)] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]"
                  >
                    <Link href="/best-time">
                      <Clock className="size-4" aria-hidden="true" />
                      Check live departure slots
                    </Link>
                  </Button>
                </div>
              </div>
            </RevealOnScroll>
          </div>
        </section>

        {/* 6. 3-step carpool section */}
        <section
          id="carpool"
          className="border-y border-border bg-secondary/35 px-4 py-16 sm:px-6 sm:py-24"
        >
          <div className="mx-auto w-full max-w-6xl">
            <RevealOnScroll>
              <div className="mb-12 flex flex-col justify-between gap-4 md:flex-row md:items-end">
                <div>
                  <span className="eyebrow">Carpool workflow · 03 Steps</span>
                  <h2 className="font-display mt-2 text-3xl uppercase tracking-tight sm:text-5xl">
                    Verify. Match. Split the cab.
                  </h2>
                </div>
                <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
                  College-scoped by default so Sir MVIT matches Sir MVIT, RVCE
                  matches RVCE — with optional cross-college corridor sharing.
                </p>
              </div>
            </RevealOnScroll>

            <div className="grid gap-5 md:grid-cols-3">
              {CARPOOL_STEPS.map((step, idx) => (
                <RevealOnScroll key={step.num} delayMs={idx * 90}>
                  <GlassCard interactive className="h-full">
                    <div className="flex items-center justify-between">
                      <span className="font-display text-3xl lime-accent-text">
                        {step.num}
                      </span>
                      <span className="flex size-10 items-center justify-center rounded-2xl border border-border bg-background/70">
                        <step.icon className="size-5" aria-hidden="true" />
                      </span>
                    </div>
                    <h3 className="font-display mt-5 text-xl uppercase tracking-tight">
                      {step.title}
                    </h3>
                    <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
                      {step.body}
                    </p>
                  </GlassCard>
                </RevealOnScroll>
              ))}
            </div>
          </div>
        </section>

        {/* 7. College chips section (Sir MVIT first, other colleges + "Add my college") */}
        <section
          id="colleges"
          className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-24"
        >
          <RevealOnScroll>
            <div className="mb-10 text-center">
              <span className="eyebrow">Multi-college network</span>
              <h2 className="font-display mt-2 text-3xl uppercase tracking-tight sm:text-5xl">
                Built for Bengaluru campuses.
              </h2>
              <p className="mx-auto mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                Sir MVIT is verified from an exact campus pin; seeded partner
                campuses are clearly badged as estimates until verified. Don’t
                see your college? Add it with a map pin.
              </p>
            </div>
          </RevealOnScroll>

          <CollegeDirectory />
        </section>

        {/* 8. Closing CTA */}
        <section className="border-t border-border bg-secondary/40 px-4 py-16 sm:px-6 sm:py-24">
          <RevealOnScroll>
            <GlassCard
              highlighted
              className="mx-auto flex w-full max-w-4xl flex-col items-center p-8 text-center sm:p-12"
            >
              <span className="inline-flex items-center gap-2 rounded-full border border-border bg-background/70 px-3.5 py-1 text-xs font-semibold text-muted-foreground">
                <CheckCircle2 className="size-3.5 lime-accent-text" aria-hidden="true" />
                One-click Sir MVIT demo student session
              </span>

              <h2 className="font-display mt-5 text-3xl uppercase tracking-tight sm:text-5xl">
                Ready for your next 8 AM lecture?
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                Sign in with the pre-seeded Sir MVIT student profile to test live
                OSRM routing, Best Time predictions, and classmate carpool
                matches immediately.
              </p>

              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                <DemoButton label="Try demo" />
                <Button
                  size="lg"
                  variant="outline"
                  asChild
                  className="rounded-full px-6"
                >
                  <Link href="/login">Student / Admin login</Link>
                </Button>
              </div>
            </GlassCard>
          </RevealOnScroll>
        </section>
      </main>

      {/* 9. Footer */}
      <footer className="border-t border-border bg-background px-4 pb-10 pt-14 sm:px-6">
        <div className="mx-auto w-full max-w-6xl space-y-8">
          <Wordmark size="footer" animate={false} align="left" />

          <div className="rounded-2xl border border-border/70 bg-secondary/30 p-4 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold uppercase tracking-wider text-foreground">
                Future Scope
              </span>
              <Link href="/future" className="font-semibold text-foreground hover:underline">
                View full roadmap →
              </Link>
            </div>
            <p className="mt-1.5 leading-relaxed">
              Cross-city VTU expansion · Live GPS ride tracking · In-app UPI split payments ·
              Campus SOS alert · Live BMTC &amp; Namma Metro arrival feeds · Mobile app ·
              Kannada i18n · Production SMTP &amp; student ID verification.
            </p>
          </div>

          <div className="flex flex-col justify-between gap-4 border-t border-border pt-6 text-xs text-muted-foreground sm:flex-row sm:items-center">
            <p>
              CommuteBuddy · Multi-college Bengaluru mini project · No paid APIs
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <Link href="/future" className="hover:text-foreground">
                Future Scope
              </Link>
              <span>Next.js · FastAPI · scikit-learn · OSRM</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
