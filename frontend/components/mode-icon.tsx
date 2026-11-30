import {
  Bike,
  Bus,
  Car,
  CarTaxiFront,
  TrainFront,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  bus: Bus,
  metro: TrainFront,
  auto: CarTaxiFront,
  cab: Car,
  bike: Bike,
};

export function ModeIcon({
  mode,
  className = "size-5",
}: {
  mode: string;
  className?: string;
}) {
  const Icon = ICONS[mode] ?? Car;
  return <Icon className={className} />;
}
