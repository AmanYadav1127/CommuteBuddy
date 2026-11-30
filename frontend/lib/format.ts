// Display helpers shared across pages.

export function inr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

export function formatClock(value: string): string {
  // "08:30" -> "8:30 AM"
  const [h, m] = value.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return value;
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

export const MODE_META: Record<
  string,
  { label: string; color: string; badge: string }
> = {
  bus: { label: "BMTC Bus", color: "text-emerald-600", badge: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
  metro: { label: "Namma Metro", color: "text-violet-600", badge: "bg-violet-500/10 text-violet-700 dark:text-violet-300" },
  auto: { label: "Auto", color: "text-amber-600", badge: "bg-amber-500/10 text-amber-700 dark:text-amber-300" },
  cab: { label: "Cab", color: "text-blue-600", badge: "bg-blue-500/10 text-blue-700 dark:text-blue-300" },
  bike: { label: "Bike", color: "text-teal-600", badge: "bg-teal-500/10 text-teal-700 dark:text-teal-300" },
};

export function statusBadge(status: string): string {
  if (status === "accepted") return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  if (status === "declined") return "bg-red-500/10 text-red-700 dark:text-red-300";
  return "bg-amber-500/10 text-amber-700 dark:text-amber-300";
}

export function clusterColor(clusterId: number): string {
  const palette = ["#0d9488", "#2563eb", "#7c3aed", "#db2777", "#ea580c", "#65a30d"];
  if (clusterId < 0) return "#64748b";
  return palette[clusterId % palette.length];
}
