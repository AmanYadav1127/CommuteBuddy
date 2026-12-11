"use client";

import { Loader2, MapPin, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import type { Area } from "@/lib/types";
import { cn } from "@/lib/utils";

interface ExtraOption {
  value: string;
  label: string;
  sublabel?: string;
  searchTerms?: string[];
}

interface AreaAutocompleteProps {
  areas: Area[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  extraOption?: ExtraOption | null;
  className?: string;
  id?: string;
}

export function AreaAutocomplete({
  areas,
  value,
  onChange,
  placeholder = "Type area, bus stop, short name, or pin code...",
  extraOption = null,
  className,
  id,
}: AreaAutocompleteProps) {
  const displayFor = (val: string) => {
    if (!val) return "";
    if (extraOption && val === extraOption.value) return extraOption.label;
    return val;
  };

  const [query, setQuery] = useState(() => displayFor(value));
  const [open, setOpen] = useState(false);
  const [liveResults, setLiveResults] = useState<
    Array<{
      name: string;
      lat: number;
      lng: number;
      corridor?: string | null;
      pincode?: string | null;
      source?: string;
    }>
  >([]);
  const [searching, setSearching] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(displayFor(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, extraOption?.value, extraOption?.label]);

  useEffect(() => {
    const q = query.trim();
    const isExactSelected =
      q.toLowerCase() === displayFor(value).toLowerCase() ||
      q.toLowerCase() === value.toLowerCase();
    if (!open || q.length < 2 || isExactSelected) {
      setLiveResults([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      api
        .get<
          Array<{
            name: string;
            lat: number;
            lng: number;
            corridor?: string | null;
            pincode?: string | null;
            source?: string;
          }>
        >(`/api/areas/search?q=${encodeURIComponent(q)}`)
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, open, value]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery(displayFor(value));
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const isExactSelected =
      q === displayFor(value).toLowerCase() || q === value.toLowerCase();
    const needle = !q || isExactSelected ? "" : q;

    const list: Array<{
      value: string;
      label: string;
      pincode?: string | null;
      corridor?: string | null;
      lat?: number;
      lng?: number;
      isExtra?: boolean;
      isLive?: boolean;
    }> = [];

    if (extraOption) {
      const extraHay = [
        extraOption.label,
        extraOption.value,
        extraOption.sublabel || "",
        ...(extraOption.searchTerms || []),
      ]
        .join(" ")
        .toLowerCase();
      if (!needle || extraHay.includes(needle)) {
        list.push({
          value: extraOption.value,
          label: extraOption.label,
          corridor: extraOption.sublabel || "Campus",
          isExtra: true,
        });
      }
    }

    for (const a of areas) {
      const pincode = a.pincode || null;
      const aliases = a.aliases || [];

      if (!needle) {
        list.push({
          value: a.name,
          label: a.name,
          pincode,
          corridor: a.corridor,
        });
        continue;
      }

      const hay = [a.name, pincode || "", a.corridor || "", ...aliases]
        .join(" ")
        .toLowerCase();

      if (hay.includes(needle)) {
        list.push({
          value: a.name,
          label: a.name,
          pincode,
          corridor: a.corridor,
        });
      }
    }

    const seenNames = new Set(list.map((i) => i.value.toLowerCase()));
    if (needle) {
      for (const r of liveResults) {
        if (seenNames.has(r.name.toLowerCase())) continue;
        seenNames.add(r.name.toLowerCase());
        list.push({
          value: r.name,
          label: r.name,
          pincode: r.pincode,
          corridor: r.corridor,
          lat: r.lat,
          lng: r.lng,
          isLive: r.source !== "local",
        });
      }
    }

    return list.slice(0, 18);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas, liveResults, query, value, extraOption]);

  return (
    <div ref={containerRef} className={cn("relative", className)}>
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
            aria-label="Clear area search"
            onClick={() => {
              setQuery("");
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
          className="absolute left-0 z-50 mt-1.5 max-h-64 w-full min-w-[260px] overflow-y-auto rounded-2xl border border-border bg-popover p-1.5 shadow-xl"
        >
          {searching && (
            <div className="flex items-center gap-2 px-3 py-1.5 text-[11px] text-muted-foreground">
              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
              Searching Bengaluru places &amp; pin codes...
            </div>
          )}
          {suggestions.length === 0 && !searching ? (
            <p className="px-3 py-2.5 text-xs text-muted-foreground">
              No matching city, bus stop, or pin code found.
            </p>
          ) : (
            suggestions.map((item) => {
              const selected = item.value === value;
              return (
                <button
                  key={`${item.isExtra ? "extra" : "area"}-${item.value}`}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseDown={async (e) => {
                    e.preventDefault();
                    setQuery(item.label);
                    setOpen(false);
                    if (item.isLive && item.lat && item.lng) {
                      try {
                        await api.post("/api/areas/ensure", {
                          name: item.value,
                          lat: item.lat,
                          lng: item.lng,
                          corridor: item.corridor || "Bengaluru",
                        });
                      } catch {
                        // ignore ensure failure
                      }
                    }
                    onChange(item.value);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors",
                    selected
                      ? "bg-[var(--lime)] font-semibold text-[var(--lime-ink)]"
                      : "hover:bg-secondary/80 text-popover-foreground"
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <MapPin className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
                    <span className="truncate font-medium">{item.label}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5 text-[10px] opacity-80">
                    {item.pincode && (
                      <span className="rounded-md bg-background/60 px-1.5 py-0.5 font-mono">
                        {item.pincode}
                      </span>
                    )}
                    {item.corridor && (
                      <span className="hidden max-w-[120px] truncate sm:inline">
                        {item.corridor}
                      </span>
                    )}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
