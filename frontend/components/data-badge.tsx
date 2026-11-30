import { Badge } from "@/components/ui/badge";

export type DataBadgeKind = "Real data" | "Estimate" | "Assumed" | string;

export function DataBadge({
  kind,
  label,
}: {
  kind: DataBadgeKind;
  label?: string;
}) {
  const normalized = kind.toLowerCase();
  let cls = "bg-amber-500/15 text-amber-700 dark:text-amber-300";
  let text = kind;

  if (normalized.includes("real")) {
    cls = "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
    text = "Real data";
  } else if (normalized.includes("assumed")) {
    cls = "bg-orange-500/15 text-orange-700 dark:text-orange-300";
    text = "Assumed";
  } else if (normalized.includes("estimate") || normalized.includes("user")) {
    cls = "bg-amber-500/15 text-amber-700 dark:text-amber-300";
    text = "Estimate";
  }

  return (
    <Badge variant="secondary" className={`text-[10px] font-medium ${cls}`}>
      {label ? `${label}: ${text}` : text}
    </Badge>
  );
}
