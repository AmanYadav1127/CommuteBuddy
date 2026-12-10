"use client";

import { GraduationCap, Home, MapPin, RefreshCw, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { useAuth } from "@/components/auth-provider";
import { CommuteMap } from "@/components/commute-map";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { clusterColor, formatClock } from "@/lib/format";
import type { Area, College, MatchResponse } from "@/lib/types";

export default function MapPage() {
  const { user } = useAuth();
  const [college, setCollege] = useState<College | null>(null);
  const [areas, setAreas] = useState<Area[]>([]);
  const [matches, setMatches] = useState<MatchResponse | null>(null);
  const [homeRoute, setHomeRoute] = useState<[number, number][] | undefined>(undefined);
  const [routeSource, setRouteSource] = useState<string>("loading");
  const [markerRoutes, setMarkerRoutes] = useState<Record<string, [number, number][]>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const [col, areaList, matchData] = await Promise.all([
        api.get<College>("/api/college"),
        api.get<Area[]>("/api/areas"),
        api.get<MatchResponse>("/api/matches?window=20"),
      ]);
      setCollege(col);
      setAreas(areaList);
      setMatches(matchData);

      const areaMap = new Map(areaList.map((a) => [a.name, a]));
      const hArea = user ? areaMap.get(user.home_area) : undefined;
      if (hArea) {
        api
          .get<{ points: [number, number][]; source: string }>(
            `/api/route/geometry?lat1=${hArea.lat}&lng1=${hArea.lng}&lat2=${col.lat}&lng2=${col.lng}`
          )
          .then((geo) => {
            setHomeRoute(geo.points);
            setRouteSource(geo.source);
          })
          .catch(() => {
            setHomeRoute(undefined);
            setRouteSource("haversine_fallback");
          });
      }

      // Fetch real road paths for up to 6 unique match corridors sequentially/cached
      const pairs = new Map<
        string,
        { lat1: number; lng1: number; lat2: number; lng2: number }
      >();
      for (const m of matchData.matches || []) {
        const a = areaMap.get(m.home_area);
        if (!a) continue;
        const dA = areaMap.get(m.drop_area);
        const lat2 = dA?.lat ?? col.lat;
        const lng2 = dA?.lng ?? col.lng;
        const key = `${a.lat.toFixed(4)},${a.lng.toFixed(4)}->${lat2.toFixed(4)},${lng2.toFixed(4)}`;
        if (!pairs.has(key) && pairs.size < 6) {
          pairs.set(key, { lat1: a.lat, lng1: a.lng, lat2, lng2 });
        }
      }
      Promise.all(
        Array.from(pairs.entries()).map(async ([key, coords]) => {
          try {
            const g = await api.get<{ points: [number, number][] }>(
              `/api/route/geometry?lat1=${coords.lat1}&lng1=${coords.lng1}&lat2=${coords.lat2}&lng2=${coords.lng2}`
            );
            return [key, g.points] as const;
          } catch {
            return null;
          }
        })
      ).then((entries) => {
        const next: Record<string, [number, number][]> = {};
        for (const item of entries) {
          if (item) next[item[0]] = item[1];
        }
        setMarkerRoutes(next);
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the map");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  const areaByName = new Map(areas.map((a) => [a.name, a]));
  const homeArea = user ? areaByName.get(user.home_area) : undefined;
  const collegeTitle = college?.short_name || college?.name || "Campus";

  const markers =
    matches?.matches
      .map((match) => {
        const area = areaByName.get(match.home_area);
        if (!area || !college) return null;
        const dropArea = areaByName.get(match.drop_area);
        const dLat = dropArea?.lat ?? college.lat;
        const dLng = dropArea?.lng ?? college.lng;
        const key = `${area.lat.toFixed(4)},${area.lng.toFixed(4)}->${dLat.toFixed(4)},${dLng.toFixed(4)}`;
        return {
          id: match.user_id,
          name: match.display_name,
          area: match.home_area,
          lat: area.lat,
          lng: area.lng,
          dropLat: dLat,
          dropLng: dLng,
          cluster: match.cluster_id,
          departure: formatClock(match.departure_time),
          score: match.match_score,
          routePoints: markerRoutes[key],
        };
      })
      .filter((m): m is NonNullable<typeof m> => m !== null) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Corridor geometry"
        title="Campus Route Map"
        description="Campus pin, pickup-to-drop corridors, and matched classmates on OpenStreetMap coloured by DBSCAN cluster."
      >
        <Button variant="outline" size="sm" onClick={load} className="rounded-full">
          <RefreshCw className="size-4" aria-hidden="true" /> Refresh
        </Button>
      </PageHeader>

      {loading ? (
        <Skeleton className="h-[480px] w-full rounded-[24px]" />
      ) : error || !college || !matches || !homeArea ? (
        <EmptyState
          icon={MapPin}
          title="Could not load the map"
          description={
            error ??
            "Your home area was not found. Update your pickup area on Profile and retry."
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={load} className="rounded-full">
                Retry
              </Button>
              <Button variant="outline" asChild className="rounded-full">
                <Link href="/profile">Update Profile</Link>
              </Button>
            </div>
          }
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-4">
          <GlassCard className="p-3 lg:col-span-3">
            <div className="overflow-hidden rounded-2xl border border-border">
              <CommuteMap
                college={college}
                home={{ name: homeArea.name, lat: homeArea.lat, lng: homeArea.lng }}
                homeRoute={homeRoute}
                markers={markers}
              />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-4 px-2 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="size-3 rounded-full bg-[var(--lime)]" />{" "}
                {collegeTitle}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-3 rounded-full bg-sky-500" /> Your pickup
              </span>
              <span className="flex items-center gap-1.5">
                <Users className="size-3.5" aria-hidden="true" />{" "}
                {markers.length} matched classmates
              </span>
              <span>
                {routeSource === "osrm"
                  ? "Road path: Real OSRM driving geometry"
                  : "Road path: straight fallback"}
              </span>
              <span>Tiles © OpenStreetMap (no API key)</span>
            </div>
          </GlassCard>

          <GlassCard className="h-fit space-y-4">
            <div>
              <p className="eyebrow">Key</p>
              <h2 className="font-display mt-1 text-base uppercase tracking-tight">
                Map legend
              </h2>
            </div>

            <div className="space-y-3 text-sm">
              <div className="flex items-start gap-2.5">
                <GraduationCap
                  className="mt-0.5 size-4 shrink-0 lime-accent-text"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold">{collegeTitle}</p>
                  <p className="text-xs text-muted-foreground">
                    {college.area}, {college.city}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5">
                <Home
                  className="mt-0.5 size-4 shrink-0 text-sky-400"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold">Your pickup</p>
                  <p className="text-xs text-muted-foreground">{homeArea.name}</p>
                </div>
              </div>
            </div>

            <div className="border-t border-border pt-3">
              <p className="mb-2.5 text-xs font-bold tracking-[0.14em] uppercase text-muted-foreground">
                Matched classmates
              </p>
              {markers.length === 0 ? (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    No matched classmates on this window yet.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    asChild
                    className="w-full rounded-full text-xs"
                  >
                    <Link href="/matches">Adjust trip on Matches</Link>
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  {markers.map((marker) => (
                    <div
                      key={marker.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background/50 px-2.5 py-1.5"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: clusterColor(marker.cluster) }}
                        />
                        <span className="truncate text-xs font-medium">
                          {marker.name}
                        </span>
                      </span>
                      <Badge
                        variant="secondary"
                        className="rounded-full text-[10px] tabular-nums"
                      >
                        C{marker.cluster}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </GlassCard>
        </div>
      )}
    </div>
  );
}
