"use client";

import dynamic from "next/dynamic";

import { Skeleton } from "@/components/ui/skeleton";

const PinPickerInner = dynamic(
  () => import("@/components/pin-picker-inner"),
  {
    ssr: false,
    loading: () => <Skeleton className="h-52 w-full rounded-lg" />,
  }
);

export function CollegePinPicker({
  lat,
  lng,
  onChange,
}: {
  lat: number;
  lng: number;
  onChange: (lat: number, lng: number) => void;
}) {
  return (
    <div className="h-52 w-full overflow-hidden rounded-lg border">
      <PinPickerInner lat={lat} lng={lng} onChange={onChange} />
    </div>
  );
}
