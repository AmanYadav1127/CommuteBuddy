"use client";

import dynamic from "next/dynamic";

import { Skeleton } from "@/components/ui/skeleton";
import type { College } from "@/lib/types";
import type { MapMarker } from "@/components/map-view";

const MapView = dynamic(() => import("@/components/map-view"), {
  ssr: false,
  loading: () => <Skeleton className="h-[480px] w-full rounded-xl" />,
});

export function CommuteMap({
  college,
  home,
  homeRoute,
  markers,
}: {
  college: College;
  home: { name: string; lat: number; lng: number };
  homeRoute?: [number, number][];
  markers: MapMarker[];
}) {
  return (
    <div className="h-[480px] w-full overflow-hidden rounded-xl border">
      <MapView college={college} home={home} homeRoute={homeRoute} markers={markers} />
    </div>
  );
}
