"use client";

import { Building2, MapPin, Search, Users } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import type { CollegeItem } from "@/lib/types";

export function CollegeDirectory() {
  const [colleges, setColleges] = useState<CollegeItem[]>([]);
  const [query, setQuery] = useState("");

  useEffect(() => {
    api
      .get<CollegeItem[]>("/api/colleges")
      .then(setColleges)
      .catch(() => undefined);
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
    <div className="space-y-4">
      <div className="relative mx-auto max-w-md">
        <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
        <Input
          placeholder="Search Bengaluru colleges (e.g. MVIT, RVCE, BMSCE)..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="pl-9"
        />
      </div>

      {colleges.length === 0 ? (
        <p className="text-center text-xs text-muted-foreground">
          Start the backend server to view all registered colleges and student counts.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((col) => (
            <Card key={col.id} className="transition-shadow hover:shadow-md">
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{col.name}</p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                      <MapPin className="size-3 shrink-0" /> {col.area || col.city}
                    </p>
                  </div>
                  <Badge variant="secondary" className="shrink-0 text-[10px]">
                    {col.short_name}
                  </Badge>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1 font-medium text-teal-600 dark:text-teal-300">
                    <Users className="size-3.5" /> {col.student_count} students
                  </span>
                  <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Building2 className="size-3" /> {col.email_domains[0] ?? "Custom"}
                  </span>
                </div>
                {col.common_areas.length > 0 && (
                  <p className="mt-2 truncate text-[11px] text-muted-foreground">
                    Common pickups: {col.common_areas.slice(0, 3).join(", ")}
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
