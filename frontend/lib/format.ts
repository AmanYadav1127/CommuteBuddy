// Display helpers shared across pages.

export function inr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

export function formatClock(value: string): string {
  // Consistent 24-hour HH:MM format across the application
  const [h, m] = value.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return value;
  const clampedH = Math.max(0, Math.min(23, h));
  const clampedM = Math.max(0, Math.min(59, m));
  return `${String(clampedH).padStart(2, "0")}:${String(clampedM).padStart(2, "0")}`;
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

export function todayIsoLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(
    dt.getDate()
  ).padStart(2, "0")}`;
}

export function formatDateLabel(value?: string | null): string {
  if (!value) return "";
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return value;
  const dt = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(today.getTime() + 86400000);
  if (dt.getTime() === today.getTime()) return "Today";
  if (dt.getTime() === tomorrow.getTime()) return "Tomorrow";
  return dt.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

export function statusBadge(status: string): string {
  if (status === "accepted") return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  if (status === "open") return "bg-sky-500/15 text-sky-700 dark:text-sky-300";
  if (status === "declined" || status === "rejected")
    return "bg-red-500/10 text-red-700 dark:text-red-300";
  if (status === "cancelled") return "bg-zinc-500/15 text-zinc-600 dark:text-zinc-300";
  return "bg-amber-500/10 text-amber-700 dark:text-amber-300";
}

export function clusterColor(clusterId: number): string {
  const palette = ["#0d9488", "#2563eb", "#7c3aed", "#db2777", "#ea580c", "#65a30d"];
  if (clusterId < 0) return "#64748b";
  return palette[clusterId % palette.length];
}
