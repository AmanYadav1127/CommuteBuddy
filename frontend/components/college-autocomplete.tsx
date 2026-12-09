"use client";

import { GraduationCap, Loader2, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import type { CollegeItem } from "@/lib/types";
import { cn } from "@/lib/utils";

interface LiveCollegeSuggestion {
  id: number | null;
  name: string;
  short_name: string;
  area?: string | null;
  city?: string;
  lat: number;
  lng: number;
  source?: string;
}

interface CollegeAutocompleteProps {
  colleges: CollegeItem[];
  value: string;
  onChange: (collegeId: string) => void;
  placeholder?: string;
  id?: string;
}

export function CollegeAutocomplete({
  colleges,
  value,
  onChange,
  placeholder = "Type any college name or short form...",
  id,
}: CollegeAutocompleteProps) {
  const [extraSelectedLabel, setExtraSelectedLabel] = useState("");
  const selected = colleges.find((c) => String(c.id) === value);
  const selectedLabel = selected
    ? `${selected.short_name} — ${selected.name}`
    : extraSelectedLabel;

  const [query, setQuery] = useState(selectedLabel);
  const [open, setOpen] = useState(false);
  const [liveResults, setLiveResults] = useState<LiveCollegeSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(selectedLabel);
  }, [selectedLabel]);

  useEffect(() => {
    const q = query.trim();
    const isExact = q.toLowerCase() === selectedLabel.toLowerCase();
    if (!open || q.length < 2 || isExact) {
      setLiveResults([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      api
        .get<LiveCollegeSuggestion[]>(
          `/api/colleges/search?q=${encodeURIComponent(q)}`
        )
        .then((rows) => {
          if (!cancelled) setLiveResults(rows);
        })
        .catch(() => {
          if (!cancelled) setLiveResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open, selectedLabel]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery(selectedLabel);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [selectedLabel]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const isExact = q === selectedLabel.toLowerCase();
    const needle = !q || isExact ? "" : q;

    const local: LiveCollegeSuggestion[] = (!needle
      ? colleges
      : colleges.filter((c) => {
          const hay = [
            c.short_name,
            c.name,
            c.area || "",
            ...(c.email_domains || []),
          ]
            .join(" ")
            .toLowerCase();
          return hay.includes(needle);
        })
    )
      .slice(0, 18)
      .map((c) => ({
        id: c.id,
        name: c.name,
        short_name: c.short_name,
        area: c.area,
        lat: c.lat,
        lng: c.lng,
        source: "local",
      }));

    const seen = new Set(local.map((c) => c.name.toLowerCase()));
    if (needle) {
      for (const r of liveResults) {
        if (!seen.has(r.name.toLowerCase())) {
          seen.add(r.name.toLowerCase());
          local.push(r);
        }
      }
    }
    return local.slice(0, 20);
  }, [colleges, liveResults, query, selectedLabel]);

  async function pickCollege(c: LiveCollegeSuggestion) {
    if (c.id !== null) {
      onChange(String(c.id));
      setExtraSelectedLabel("");
      setQuery(`${c.short_name} — ${c.name}`);
      setOpen(false);
      return;
    }
    try {
      const saved = await api.post<CollegeItem>("/api/colleges/ensure", {
        name: c.name,
        short_name: c.short_name,
        area: c.area || "Bengaluru",
        city: c.city || "Bengaluru",
        lat: c.lat,
        lng: c.lng,
      });
      onChange(String(saved.id));
      const label = `${saved.short_name} — ${saved.name}`;
      setExtraSelectedLabel(label);
      setQuery(label);
      setOpen(false);
    } catch {
      // ignore
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <Search
          className="pointer-events-none absolute left-3 size-3.5 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          placeholder={placeholder}
          value={query}
          className="rounded-xl pl-8 pr-8 text-sm"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
        />
        {query && (
          <button
            type="button"
            aria-label="Clear college"
            onClick={() => {
              setQuery("");
              setExtraSelectedLabel("");
              onChange("");
              setOpen(true);
            }}
            className="absolute right-2.5 rounded-full p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 z-50 mt-1.5 max-h-64 w-full overflow-y-auto rounded-2xl border border-border bg-popover p-1.5 shadow-xl"
        >
          {searching && (
            <div className="flex items-center gap-2 px-3 py-1.5 text-[11px] text-muted-foreground">
              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
              Searching Bengaluru colleges...
            </div>
          )}
          {matches.length === 0 && !searching ? (
            <p className="px-3 py-2.5 text-xs text-muted-foreground">
              No matching college found. Click &ldquo;Add my college&rdquo; above to pin it.
            </p>
          ) : (
            matches.map((c) => {
              const isSelected = c.id !== null && String(c.id) === value;
              return (
                <button
                  key={`${c.id ?? "live"}-${c.name}`}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pickCollege(c);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors",
                    isSelected
                      ? "bg-[var(--lime)] font-semibold text-[var(--lime-ink)]"
                      : "hover:bg-secondary/80 text-popover-foreground"
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <GraduationCap className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
                    <span className="truncate">
                      <strong>{c.short_name}</strong> — {c.name}
                    </span>
                  </span>
                  {c.area && (
                    <span className="hidden max-w-[130px] shrink-0 truncate text-[10px] opacity-75 sm:inline">
                      {c.area}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
