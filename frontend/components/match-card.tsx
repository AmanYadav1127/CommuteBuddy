"use client";

import {
  AlertTriangle,
  BadgeCheck,
  Ban,
  Clock,
  Flag,
  MapPin,
  Phone,
  Share2,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatClock, inr } from "@/lib/format";
import type { Match } from "@/lib/types";

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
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
  const shareText = `CommuteBuddy ride (Sir MVIT): ${match.home_area} -> ${
    match.drop_area
  } at ${formatClock(match.departure_time)} with ${
    match.display_name
  }. Pickup diff ${match.pickup_km} km, drop diff ${match.drop_km} km. ${
    match.seats
  } riders splitting ${inr(match.cab_total)} cab = ${inr(
    match.cost_split
  )} each (Score ${match.match_score}%).`;

  async function copyShare() {
    try {
      await navigator.clipboard.writeText(shareText);
      toast.success("Ride details copied — share with a trusted contact");
    } catch {
      toast.error("Could not copy. Please copy manually.");
    }
  }

  return (
    <Card className="transition-shadow hover:shadow-md">
      <CardContent className="p-4">
        <div className="flex items-start gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal-500 to-blue-600 text-sm font-bold text-white">
            {initials(match.display_name)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="truncate text-sm font-semibold">
                {match.display_name}
              </p>
              {match.verified ? (
                <Badge
                  variant="secondary"
                  className="gap-1 bg-emerald-500/15 text-[10px] text-emerald-700 dark:text-emerald-300"
                >
                  <BadgeCheck className="size-3" /> Verified
                </Badge>
              ) : (
                <Badge
                  variant="secondary"
                  className="gap-1 bg-amber-500/15 text-[10px] text-amber-700 dark:text-amber-300"
                >
                  <AlertTriangle className="size-3" /> Unverified
                </Badge>
              )}
              {match.is_other_college && (
                <Badge
                  variant="secondary"
                  className="bg-blue-500/15 text-[10px] text-blue-700 dark:text-blue-300"
                >
                  Other college ({match.college_short_name || match.college})
                </Badge>
              )}
              {match.request_status === "accepted" && (
                <Badge className="bg-teal-600 text-[10px] text-white">
                  Accepted
                </Badge>
              )}
              {match.request_status === "pending" && (
                <Badge variant="secondary" className="text-[10px]">
                  Pending
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {match.branch} · Semester {match.semester}
            </p>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-1">
                <MapPin className="size-3.5" /> {match.home_area} → {match.drop_area}
              </span>
              <span className="flex items-center gap-1">
                <Clock className="size-3.5" /> {formatClock(match.departure_time)} (±
                {match.time_diff_min} min)
              </span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              <span>Pickup: {match.pickup_km} km</span>
              <span>Drop: {match.drop_km} km</span>
              {match.phone && (
                <span className="flex items-center gap-1">
                  <Phone className="size-3" />{" "}
                  {match.request_status === "accepted" ? (
                    <strong className="text-foreground">{match.phone}</strong>
                  ) : (
                    <span>{match.phone} (hidden until accepted)</span>
                  )}
                </span>
              )}
            </div>
          </div>
          <div className="text-right">
            <p className="text-lg font-bold text-teal-600 dark:text-teal-300">
              {match.match_score}%
            </p>
            <p className="text-[10px] text-muted-foreground">match</p>
          </div>
        </div>

        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-gradient-to-r from-teal-500 to-blue-500"
            style={{ width: `${match.match_score}%` }}
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2">
          <div className="text-xs">
            <span className="text-muted-foreground">Cost split: </span>
            <span className="font-semibold">{inr(match.cost_split)} each</span>
            <span className="text-muted-foreground">
              {" "}
              ({inr(match.cab_total)} cab ÷ {match.seats})
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button variant="outline" size="sm" onClick={copyShare}>
              <Share2 className="size-3.5" /> Share
            </Button>
            {onReport && (
              <Button
                variant="ghost"
                size="sm"
                title="Report user"
                onClick={() => onReport(match)}
              >
                <Flag className="size-3.5" />
              </Button>
            )}
            {onBlock && (
              <Button
                variant="ghost"
                size="sm"
                title="Block user"
                onClick={() => onBlock(match)}
              >
                <Ban className="size-3.5" />
              </Button>
            )}
            <Button
              size="sm"
              disabled={
                match.request_status === "pending" ||
                match.request_status === "accepted" ||
                requestBusy
              }
              onClick={() => onRequest?.(match)}
            >
              <UserPlus className="size-3.5" />
              {match.request_status === "accepted"
                ? "Accepted"
                : match.request_status === "pending"
                ? "Requested"
                : "Request to join"}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
