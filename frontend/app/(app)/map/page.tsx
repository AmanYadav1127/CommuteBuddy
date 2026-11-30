"use client";

import { GraduationCap, Home, MapPin, RefreshCw, Users } from "lucide-react";
import { useEffect, useState } from "react";

import { useAuth } from "@/components/auth-provider";
import { CommuteMap } from "@/components/commute-map";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { clusterColor, formatClock } from "@/lib/format";
import type {
  Area,
  College,
  MatchResponse,
} from "@/lib/types";

export default function MapPage() {
  const { user } = useAuth();
  const [college, setCollege] = useState<College | null>(null);
  const [areas, setAreas] = useState<Area[]>([]);
  const [matches, setMatches] = useState<MatchResponse | null>(null);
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

  const markers =
    matches?.matches
      .map((match) => {
        const area = areaByName.get(match.home_area);
        if (!area || !college) return null;
        const dropArea = areaByName.get(match.drop_area);
        return {
          id: match.user_id,
          name: match.display_name,
          area: match.home_area,
          lat: area.lat,
          lng: area.lng,
          dropLat: dropArea?.lat ?? college.lat,
          dropLng: dropArea?.lng ?? college.lng,
          cluster: match.cluster_id,
          departure: formatClock(match.departure_time),
          score: match.match_score,
        };
      })
      .filter((m): m is NonNullable<typeof m> => m !== null) ?? [];

  return (
    <>
      <PageHeader
        title="Map"
        description="Sir MVIT pin, pickup-to-drop lines, and matched classmates on OpenStreetMap coloured by DBSCAN cluster."
      >
        <Button variant="outline" size="sm" onClick={load}>
          <RefreshCw className="size-4" /> Refresh
        </Button>
      </PageHeader>

      {loading ? (
        <Skeleton className="h-[480px] w-full rounded-xl" />
      ) : error || !college || !matches || !homeArea ? (
        <EmptyState
          icon={MapPin}
          title="Could not load the map"
          description={
            error ??
            "Your home area was not found. Update your profile and try again."
          }
          action={<Button onClick={load}>Retry</Button>}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-4">
          <div className="lg:col-span-3">
            <CommuteMap
              college={college}
              home={{ name: homeArea.name, lat: homeArea.lat, lng: homeArea.lng }}
              markers={markers}
            />
            <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="size-3 rounded-full bg-teal-700" /> Sir MVIT
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-3 rounded-full bg-blue-600" /> Your pickup
              </span>
              <span className="flex items-center gap-1.5">
                <Users className="size-3.5" /> {markers.length} matched students
              </span>
              <span>Lines = pickup-to-drop · Tiles © OpenStreetMap (no key)</span>
            </div>
          </div>

          <Card className="h-fit">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Map legend</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-start gap-2">
                <GraduationCap className="mt-0.5 size-4 text-teal-700" />
                <div>
                  <p className="font-medium">{college.short_name || college.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {college.area}, {college.city}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Home className="mt-0.5 size-4 text-blue-600" />
                <div>
                  <p className="font-medium">Your pickup</p>
                  <p className="text-xs text-muted-foreground">{homeArea.name}</p>
                </div>
              </div>

              <div className="border-t pt-3">
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Matched students
                </p>
                {markers.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No matches to plot yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {markers.map((marker) => (
                      <div
                        key={marker.id}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="size-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: clusterColor(marker.cluster) }}
                          />
                          <span className="truncate text-xs">
                            {marker.name}
                          </span>
                        </span>
                        <Badge variant="secondary" className="text-[10px]">
                          C{marker.cluster}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
