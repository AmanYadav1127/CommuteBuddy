"use client";

import { Check, Palette } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export const PALETTES = [
  { id: "blue", label: "Ocean Blue", swatch: "#0a84ff" },
  { id: "purple", label: "Violet", swatch: "#bf5af2" },
  { id: "pink", label: "Rose Pink", swatch: "#ff375f" },
  { id: "green", label: "Emerald", swatch: "#30d158" },
  { id: "orange", label: "Amber", swatch: "#ff9f0a" },
  { id: "lime", label: "Electric Lime", swatch: "#e8ff59" },
] as const;

export type PaletteId = (typeof PALETTES)[number]["id"];

export function PaletteToggle() {
  const [palette, setPalette] = useState<PaletteId>("blue");

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("cb_palette") as PaletteId | null;
      if (saved && PALETTES.some((p) => p.id === saved)) {
        setPalette(saved);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.palette = palette;
    try {
      window.localStorage.setItem("cb_palette", palette);
    } catch {
      // ignore
    }
  }, [palette]);

  function apply(next: PaletteId) {
    setPalette(next);
  }

  const active = PALETTES.find((p) => p.id === palette) ?? PALETTES[0];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Change color palette"
          title={`Color palette: ${active.label}`}
          className="relative rounded-full"
        >
          <Palette className="size-4" aria-hidden="true" />
          <span
            aria-hidden="true"
            className="absolute bottom-1 right-1 size-2 rounded-full border border-background"
            style={{ backgroundColor: active.swatch }}
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44 rounded-2xl p-1.5">
        {PALETTES.map((p) => (
          <DropdownMenuItem
            key={p.id}
            onClick={() => apply(p.id)}
            className="flex items-center justify-between rounded-xl px-2.5 py-2 text-xs"
          >
            <span className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="size-3.5 rounded-full border border-black/15"
                style={{ backgroundColor: p.swatch }}
              />
              <span>{p.label}</span>
            </span>
            {palette === p.id && <Check className="size-3.5" aria-hidden="true" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
