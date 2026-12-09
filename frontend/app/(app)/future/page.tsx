import {
  CreditCard,
  Globe2,
  Languages,
  Radio,
  ShieldCheck,
  Smartphone,
  Siren,
  Wifi,
} from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { GlassCard } from "@/components/ui/glass-card";
import { RevealOnScroll } from "@/components/ui/reveal-on-scroll";

const ITEMS = [
  {
    icon: Globe2,
    title: "Cross-city expansion",
    text: "Multi-college support is already live across Bengaluru; expand to Mysuru, Hubballi, Mangaluru and other VTU cities.",
    tag: "Scale",
  },
  {
    icon: Radio,
    title: "Live GPS tracking",
    text: "Share a live ride link so friends or family can follow the carpool in real time.",
    tag: "High impact",
  },
  {
    icon: CreditCard,
    title: "In-app UPI payments",
    text: "Split the fare automatically and settle instantly with UPI or a student wallet.",
    tag: "Payments",
  },
  {
    icon: Siren,
    title: "SOS button",
    text: "One tap to alert your emergency contact and campus security with your live location.",
    tag: "Safety",
  },
  {
    icon: Wifi,
    title: "Live BMTC & Metro feeds",
    text: "Replace placeholder config fares/stops with live BMTC GTFS and Namma Metro arrival feeds.",
    tag: "Data",
  },
  {
    icon: Smartphone,
    title: "Mobile app",
    text: "A React Native / Flutter client against the same FastAPI backend with push notifications.",
    tag: "Product",
  },
  {
    icon: Languages,
    title: "Kannada language support",
    text: "Localise the whole interface with i18n so more students across Karnataka can use it comfortably.",
    tag: "Accessibility",
  },
  {
    icon: ShieldCheck,
    title: "Production SMTP / ID checks",
    text: "Replace the demo OTP banner with college SMTP email delivery and optional student ID checks.",
    tag: "Trust",
  },
];

export default function FutureScopePage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Product roadmap"
        title="Future Scope"
        description="Multi-college support and driver/rider carpool modes are live. Here is the production roadmap ahead."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ITEMS.map((item, idx) => (
          <RevealOnScroll key={item.title} delayMs={idx * 45}>
            <GlassCard interactive className="h-full">
              <div className="flex items-start justify-between gap-2">
                <span className="flex size-10 items-center justify-center rounded-2xl border border-border bg-secondary/70 text-foreground">
                  <item.icon className="size-5 lime-accent-text" aria-hidden="true" />
                </span>
                <Badge variant="secondary" className="rounded-full text-[10px]">
                  {item.tag}
                </Badge>
              </div>
              <h2 className="font-display mt-4 text-base uppercase tracking-tight">
                {item.title}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                {item.text}
              </p>
            </GlassCard>
          </RevealOnScroll>
        ))}
      </div>

      <RevealOnScroll delayMs={120}>
        <GlassCard highlighted>
          <p className="eyebrow">Milestones</p>
          <h2 className="font-display mt-1 text-lg uppercase tracking-tight">
            Suggested roadmap
          </h2>

          <div className="mt-4 space-y-3 text-sm text-muted-foreground">
            <div className="flex items-start gap-3">
              <Badge className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]">
                Now
              </Badge>
              <p>
                Multi-college Bengaluru platform: DB Colleges table + admin
                approval, USN + OTP auth, Shared vs Solo route planner + Offer a
                seat, OSRM road distance cache, Kaggle ML × hourly curve, DBSCAN
                matching &amp; OpenStreetMap.
              </p>
            </div>
            <div className="flex items-start gap-3">
              <Badge variant="secondary" className="rounded-full">
                Next
              </Badge>
              <p>
                Production SMTP OTP, UPI fare splitting, live GPS sharing, SOS
                alerting and real student commute data collection.
              </p>
            </div>
            <div className="flex items-start gap-3">
              <Badge variant="secondary" className="rounded-full">
                Later
              </Badge>
              <p>
                Live BMTC / Namma Metro feeds, cross-city rollout, Kannada
                localisation and a native mobile app.
              </p>
            </div>
          </div>
        </GlassCard>
      </RevealOnScroll>
    </div>
  );
}
