import {
  Building2,
  CreditCard,
  Languages,
  Radio,
  ShieldCheck,
  Smartphone,
  Siren,
  Wifi,
} from "lucide-react";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const ITEMS = [
  {
    icon: Radio,
    title: "Live GPS tracking",
    text: "Share a live ride link so friends or family can follow the cab in real time.",
    tag: "High impact",
  },
  {
    icon: CreditCard,
    title: "In-app UPI payments",
    text: "Split the fare automatically and settle instantly with UPI or a wallet.",
    tag: "Payments",
  },
  {
    icon: Siren,
    title: "SOS button",
    text: "One tap to alert your emergency contact and Sir MVIT campus security with your live location.",
    tag: "Safety",
  },
  {
    icon: Building2,
    title: "Multi-college support",
    text: "Add more colleges in backend/config/colleges.json, then match students within each campus.",
    tag: "Scale",
  },
  {
    icon: Wifi,
    title: "Live BMTC & Metro feeds",
    text: "Replace placeholder config fares/stops with live BMTC GTFS and Namma Metro Blue Line (Airport line) data.",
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
    title: "Production SMTP / ID verification",
    text: "Replace the demo OTP banner with college SMTP email delivery and optional student ID checks.",
    tag: "Trust",
  },
];

export default function FutureScopePage() {
  return (
    <>
      <PageHeader
        title="Future Scope"
        description="CommuteBuddy is a zero-API-key Sir MVIT college mini project. Here is how it can grow into a production campus mobility platform."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ITEMS.map((item) => (
          <Card key={item.title}>
            <CardHeader className="pb-2">
              <span className="mb-2 flex size-10 items-center justify-center rounded-xl bg-gradient-to-br from-teal-500/15 to-blue-500/15 text-teal-600 dark:text-teal-300">
                <item.icon className="size-5" />
              </span>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base">{item.title}</CardTitle>
                <Badge variant="secondary" className="text-[10px]">
                  {item.tag}
                </Badge>
              </div>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">{item.text}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="mt-4 border-teal-500/20 bg-gradient-to-br from-teal-500/5 to-blue-500/5">
        <CardHeader>
          <CardTitle className="text-base">Suggested roadmap</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          <div className="flex gap-3">
            <Badge className="bg-teal-600 text-white">Now</Badge>
            <p>
              Sir MVIT mini-project: JSON config, USN + demo OTP auth, OSRM road
              distance cache, Kaggle daily ML + hourly multiplier, DBSCAN
              pickup/drop matching, commute logging &amp; OpenStreetMap.
            </p>
          </div>
          <div className="flex gap-3">
            <Badge variant="secondary">Next</Badge>
            <p>
              Production SMTP OTP, UPI fare splitting, live GPS sharing, SOS
              alerting and real student commute data collection.
            </p>
          </div>
          <div className="flex gap-3">
            <Badge variant="secondary">Later</Badge>
            <p>
              Live BMTC / Namma Metro Airport Blue Line feeds, multi-college
              rollout, Kannada localisation and a native mobile app.
            </p>
          </div>
        </CardContent>
      </Card>
    </>
  );
}
