"use client";

import { Building2, MapPin, Plus, Search, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { DataBadge } from "@/components/data-badge";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import type { CollegeItem } from "@/lib/types";
import { cn } from "@/lib/utils";

export function CollegeDirectory() {
  const [colleges, setColleges] = useState<CollegeItem[]>([]);
  const [query, setQuery] = useState("");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    api
      .get<CollegeItem[]>("/api/colleges")
      .then((rows) => {
        // Put Sir MVIT first cleanly, keeping the rest sorted alphabetically/seed order
        const sorted = [...rows].sort((a, b) => {
          const aMvit = a.short_name.toLowerCase() === "mvit" ? 0 : 1;
          const bMvit = b.short_name.toLowerCase() === "mvit" ? 0 : 1;
          return aMvit - bMvit;
        });
        setColleges(sorted);
      })
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, []);

  const filtered = colleges.filter((c) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.short_name.toLowerCase().includes(q) ||
      (c.area || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="relative mx-auto max-w-md">
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          aria-label="Filter Bengaluru colleges"
          placeholder="Search colleges (e.g. MVIT, RVCE, BMSCE)..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-11 rounded-full border-border bg-background/70 pl-10 pr-4 backdrop-blur-md"
        />
      </div>

      {!loaded ? (
        <div className="flex flex-wrap justify-center gap-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div
              key={i}
              className="h-14 w-56 animate-pulse rounded-full border border-border bg-secondary/50"
            />
          ))}
        </div>
      ) : colleges.length === 0 ? (
        <p className="text-center text-xs text-muted-foreground">
          Start the backend server to view live college chips and student counts.
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-center gap-3">
          {filtered.map((col) => {
            const isMvit = col.short_name.toLowerCase() === "mvit";
            return (
              <Link
                key={col.id}
                href={`/signup`}
                className={cn(
                  "group inline-flex items-center gap-3 rounded-full border px-4 py-2.5 text-left transition-all duration-200",
                  "hover:-translate-y-0.5 backdrop-blur-md",
                  isMvit
                    ? "border-[var(--lime)]/60 bg-[var(--lime)]/12 shadow-[0_12px_28px_-14px_rgba(232,255,89,0.4)]"
                    : "border-border bg-[var(--glass-bg)] hover:border-foreground/30"
                )}
              >
                <span
                  className={cn(
                    "inline-flex size-8 shrink-0 items-center justify-center rounded-full font-display text-[11px] uppercase",
                    isMvit
                      ? "bg-[var(--lime)] text-[var(--lime-ink)]"
                      : "bg-secondary text-foreground"
                  )}
                >
                  {col.short_name.slice(0, 4)}
                </span>

                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground sm:text-sm">
                    <span className="truncate max-w-[180px] sm:max-w-[240px]">
                      {col.name}
                    </span>
                    <DataBadge
                      kind={col.source?.toLowerCase().includes("verified") ? "Real data" : "Estimate"}
                    />
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="size-3" aria-hidden="true" />
                      {col.area || col.city}
                    </span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Users className="size-3" aria-hidden="true" />
                      {col.student_count} students
                    </span>
                    <span className="hidden items-center gap-1 sm:inline-flex">
                      <Building2 className="size-3" aria-hidden="true" />
                      {col.email_domains[0] ?? "Custom"}
                    </span>
                  </span>
                </span>
              </Link>
            );
          })}

          <Link
            href="/signup?addCollege=1"
            className="inline-flex items-center gap-2 rounded-full border border-dashed border-[var(--lime)]/70 bg-background/60 px-5 py-3 text-xs font-bold tracking-[0.14em] uppercase transition-all hover:-translate-y-0.5 hover:bg-[var(--lime)] hover:text-[var(--lime-ink)]"
          >
            <Plus className="size-4" aria-hidden="true" />
            Add my college
          </Link>
        </div>
      )}
    </div>
  );
}
