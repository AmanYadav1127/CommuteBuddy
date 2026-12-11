"use client";

import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  Car,
  Check,
  Clock,
  Flag,
  Loader2,
  MapPin,
  MessageSquare,
  Phone,
  Share2,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { FareBreakdownBox } from "@/components/fare-breakdown";
import { ReportDialog } from "@/components/report-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { formatClock, formatDateLabel, inr } from "@/lib/format";
import type { Match } from "@/lib/types";
import { cn } from "@/lib/utils";

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

function ScoreRing({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, score));
  const r = 20;
  const circ = 2 * Math.PI * r;
  const offset = circ - (clamped / 100) * circ;

  return (
    <div
      className="relative flex size-14 shrink-0 items-center justify-center"
      aria-label={`Match score ${clamped}%`}
    >
      <svg className="size-14 -rotate-90" viewBox="0 0 48 48" aria-hidden="true">
        <circle
          cx="24"
          cy="24"
          r={r}
          fill="none"
          stroke="var(--border)"
          strokeWidth="3.5"
        />
        <circle
          cx="24"
          cy="24"
          r={r}
          fill="none"
          stroke="var(--lime)"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="font-display absolute text-xs tabular-nums text-foreground">
        {clamped}%
      </span>
    </div>
  );
}

export function MatchCard({
  match,
  onRequest,
  onReport,
  onBlock,
  requestBusy = false,
}: {
  match: Match;
  onRequest?: (match: Match) => void;
  onReport?: (match: Match) => void;
  onBlock?: (match: Match) => void;
  requestBusy?: boolean;
}) {
  const [flipping, setFlipping] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);

  useEffect(() => {
    if (!flipping) return;
    const t = window.setTimeout(() => setFlipping(false), 620);
    return () => clearTimeout(t);
  }, [flipping]);

  const isDriver = match.role === "driver";
  const collegeLabel = match.college_short_name || match.college || "campus";

  const shareText = `CommuteBuddy ride (${collegeLabel}): ${match.home_area} -> ${
    match.drop_area
  } at ${formatClock(match.departure_time)} with ${match.display_name}. Pickup diff ${
    match.pickup_km
  } km, drop diff ${match.drop_km} km. Split: ${inr(match.cost_split)} each (Score ${
    match.match_score
  }%).`;

  async function copyShare() {
    try {
      await navigator.clipboard.writeText(shareText);
      toast.success("Ride details copied — share with a trusted contact");
    } catch {
      toast.error("Could not copy. Please copy manually.");
    }
  }

  function handleJoin() {
    if (!onRequest) return;
    setFlipping(true);
    onRequest(match);
  }

  return (
    <GlassCard
      interactive
      highlighted={match.request_status === "accepted" || isDriver}
      className="min-w-0 p-5"
    >
      <div className="flex items-start gap-3.5">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--lime)] font-display text-sm text-[var(--lime-ink)]">
          {initials(match.display_name)}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="max-w-full truncate font-display text-sm uppercase tracking-tight text-foreground sm:text-base">
              {match.display_name}
            </p>
            {match.verified ? (
              <Badge
                variant="secondary"
                className="gap-1 rounded-full bg-emerald-500/15 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
              >
                <BadgeCheck className="size-3" aria-hidden="true" /> Verified
              </Badge>
            ) : (
              <Badge
                variant="secondary"
                className="gap-1 rounded-full bg-amber-500/15 text-[10px] font-semibold text-amber-700 dark:text-amber-300"
              >
                <AlertTriangle className="size-3" aria-hidden="true" /> Unverified
              </Badge>
            )}
            {isDriver && (
              <Badge className="gap-1 rounded-full bg-[var(--lime)] text-[10px] font-bold text-[var(--lime-ink)]">
                <Car className="size-3" aria-hidden="true" />
                Offering {match.seats_available ?? match.seats} seat
                {(match.seats_available ?? match.seats) > 1 ? "s" : ""}
              </Badge>
            )}
            {match.is_other_college && (
              <Badge
                variant="secondary"
                className="rounded-full bg-sky-500/15 text-[10px] text-sky-700 dark:text-sky-300"
              >
                Other college ({match.college_short_name || match.college})
              </Badge>
            )}
            {match.request_status === "accepted" && (
              <Badge className="rounded-full bg-emerald-600 text-[10px] text-white">
                Accepted
              </Badge>
            )}
            {match.request_status === "pending" && (
              <Badge variant="secondary" className="rounded-full text-[10px]">
                Pending
              </Badge>
            )}
          </div>

          <p className="mt-0.5 text-xs text-muted-foreground">
            {match.branch} · Semester {match.semester}
            {match.vehicle_type ? ` · ${match.vehicle_type.toUpperCase()}` : ""}
          </p>

          {/* Corridor route chip + pickup/drop/time difference chips */}
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-background/60 px-2.5 py-0.5 text-[11px] font-medium text-foreground">
              <MapPin className="size-3 shrink-0 lime-accent-text" aria-hidden="true" />
              <span className="truncate">
                {match.home_area} → {match.drop_area}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-background/60 px-2.5 py-0.5 text-[11px] text-muted-foreground tabular-nums">
              <Clock className="size-3" aria-hidden="true" />
              {match.ride_date ? `${formatDateLabel(match.ride_date)} · ` : ""}
              {formatClock(match.departure_time)} (±{match.time_diff_min} min)
            </span>
            {match.is_recurring && (
              <span className="inline-flex items-center rounded-full border border-border bg-background/60 px-2.5 py-0.5 text-[11px] text-muted-foreground">
                Repeating
              </span>
            )}
            <span className="inline-flex items-center rounded-full border border-border bg-background/60 px-2.5 py-0.5 text-[11px] text-muted-foreground tabular-nums">
              Pickup {match.pickup_km} km
            </span>
            <span className="inline-flex items-center rounded-full border border-border bg-background/60 px-2.5 py-0.5 text-[11px] text-muted-foreground tabular-nums">
              Drop {match.drop_km} km
            </span>
          </div>

          {match.phone && (
            <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Phone className="size-3" aria-hidden="true" />
              {match.request_status === "accepted" ? (
                <strong className="text-foreground tabular-nums">{match.phone}</strong>
              ) : (
                <span>{match.phone} (hidden until accepted)</span>
              )}
            </p>
          )}
        </div>

        <ScoreRing score={match.match_score} />
      </div>

      {/* Group-size price breakdown + actions */}
      <div className="mt-4 space-y-3">
        {match.fare_breakdown ? (
          <FareBreakdownBox
            breakdown={match.fare_breakdown}
            fareBadge={match.fare_badge || (isDriver ? "Estimate" : "Real data")}
            compact
          />
        ) : (
          <div className="rounded-2xl border border-border bg-background/55 px-3.5 py-2.5 text-xs">
            <span className="font-display text-sm tabular-nums lime-accent-text">
              {inr(match.cost_split)} each
            </span>{" "}
            <span className="text-muted-foreground">
              if the ride is full ({match.seats} people) · Total {inr(match.cab_total)}
            </span>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Your share can go up if fewer people join.
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={copyShare}
            className="rounded-full"
          >
            <Share2 className="size-3.5" aria-hidden="true" />
            Share
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Report ${match.display_name}`}
            title="Report user"
            onClick={() => (onReport ? onReport(match) : setReportOpen(true))}
            className="rounded-full"
          >
            <Flag className="size-3.5" aria-hidden="true" />
          </Button>
          {onBlock && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Block ${match.display_name}`}
              title="Block user"
              onClick={() => onBlock(match)}
              className="rounded-full"
            >
              <Ban className="size-3.5" aria-hidden="true" />
            </Button>
          )}
          {match.request_status === "accepted" && (
            <Button
              asChild
              size="sm"
              className="rounded-full bg-[var(--lime)] font-bold text-[var(--lime-ink)]"
            >
              <Link href={match.chat_id ? `/messages?chatId=${match.chat_id}` : "/messages"}>
                <MessageSquare className="size-3.5" aria-hidden="true" />
                Chat
              </Link>
            </Button>
          )}
          {onRequest && (
            <Button
              size="sm"
              disabled={
                match.request_status === "pending" ||
                match.request_status === "accepted" ||
                requestBusy
              }
              onClick={handleJoin}
              className={cn(
                "rounded-full font-bold transition-all",
                match.request_status === "none" &&
                  "bg-[var(--lime)] text-[var(--lime-ink)] hover:bg-[color-mix(in_oklab,var(--lime)_88%,#fff)]",
                flipping && "cb-request-flip"
              )}
            >
              {requestBusy ? (
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
              ) : match.request_status === "accepted" ||
                match.request_status === "pending" ? (
                <Check className="size-3.5" aria-hidden="true" />
              ) : (
                <UserPlus className="size-3.5" aria-hidden="true" />
              )}
              {match.request_status === "accepted"
                ? "Accepted"
                : match.request_status === "pending"
                ? "Requested"
                : "Request to join"}
            </Button>
          )}
        </div>
      </div>

      {!onReport && (
        <ReportDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          targetUserId={match.user_id}
          targetName={match.display_name}
          sourceType="ride"
          tripId={match.trip_id}
        />
      )}
    </GlassCard>
  );
}
