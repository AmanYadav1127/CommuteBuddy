# CommuteBuddy UI Notes & Reference Adaptation Plan

**Reference inspected:** `/Users/aman/Downloads/skateboard-shop-e-commerce-landing-page-v2`  
- `README.md` (MIT License, Author: Kedhareswer Naidu)
- `src/index.css` (Tailwind CSS v4 `@import "tailwindcss"`, `@custom-variant dark`, CSS custom properties)
- `src/components/ui/slab-skate-shop-template.tsx` (1,776 lines: preloader, wall-to-counter camera, deck rack, frosted spec card, split-flap counter, blur-fade scroll reveals, reduced-motion handling, mobile `<760px` rules)

---

## 1. What We Will Borrow (Motion Ideas & Structural Craft)

1. **Typographic Voice & Discipline**
   - Oversized uppercase display headings using `Archivo Black` (`font-display`) paired with crisp tabular `Inter` (`font-sans`) for body, specs, and metrics.
   - Tight uppercase eyebrow labels (`10–11px`, `0.2em` tracking) above section headings and cards.
   - Notice in the reference: tabular numerals (`font-variant-numeric: tabular-nums`) on counters, times, and metrics prevent jitter during updates.

2. **Preloader Mechanics (Adapted to CommuteBuddy)**
   - Curtained 2-half split veil (`50.5%` top / bottom halves sliding apart smoothly with `cubic-bezier(.65,0,.2,1)`).
   - Real loading progress tracking + enforced minimum duration (`1.5s`, shortened to `<250ms` when `prefers-reduced-motion: reduce`), plus left-to-right wordmark clip-path paint reveal (`--p` variable) and zero layout shift (`sessionStorage` flag so it plays once per browser session).
   - Background-tab / stalled-frame resilience via `requestAnimationFrame` + fallback timer.

3. **Hero Wordmark Reveal & Tilted Cards Wall**
   - Wordmark (`Wordmark`) rises in from blur / clip reveal into hero placement.
   - 5 tilted interactive cards (`ModeCard`: **Bus, Metro, Auto, Cab, Bike**) arranged in an editorial arc/rack that drop in sequentially with slight swing (`cb-hang` keyframe + staggered `animation-delay`) and lift/straighten on hover/focus without enlarging low-res assets (`scale`/transform only).
   - Clicking or focusing a `ModeCard` lets the user inspect that commute mode (route estimate & availability rules) smoothly.

4. **Frosted Glass Spec Card (`GlassCard`)**
   - `24px` rounded surface using `backdrop-filter: blur(22px) saturate(1.15)` and subtle `color-mix` translucent borders & inner highlights (`inset 0 0 0 1px ...`) so content behind glows softly while keeping text contrast >= 4.5:1.
   - Staggered micro-entry (`opacity`, `translateY`, slight blur clear) on reveal, collapsed cleanly under `prefers-reduced-motion`.

5. **Mechanical Split-Flap Display (`SplitFlap`)**
   - Character-by-character flip cells (`perspective`, `rotateX(-80deg)` -> `0deg` top-origin flap) stepping briefly through glyph frames before settling cleanly on target characters.
   - Instant direct assignment when `prefers-reduced-motion: reduce` is enabled.
   - Used on the landing page for the clearly labeled **Sample** board (`LEAVE 8:00` / `SAVE 20 MIN`) and later on `/best-time` fed by real `/api/ml/best-time` API output.

6. **Scroll-Triggered Blur-Fade Reveals (`RevealOnScroll`) & Mobile Discipline**
   - `IntersectionObserver` (`threshold: 0.12`, unobserves once seen) transitioning elements from `opacity: 0; translateY(24px); filter: blur(6px)` to crisp resting state (`cubic-bezier(.2,.8,.2,1)`).
   - Responsive breakpoints (`<= 760px`) collapsing multi-column editorial grids cleanly into mobile stacks without horizontal overflow (`overflow-x: clip`), hiding non-essential chrome cleanly.

7. **Compositor-Friendly CSS + Web Animations API + Light/Dark Theme Tokens**
   - Zero heavy animation dependencies (pure CSS transitions/keyframes + Web Animations API + `IntersectionObserver`).
   - `.dark` + `:root` CSS variable theming supporting CommuteBuddy's dark graphite (`#0e1311`), warm off-white (`#f2efe6`), and single lime accent (`#e8ff59`) palette plus an accessible light mode.
   - Full MIT attribution comment placed in adapted UI component headers (`SplitFlap`, `Preloader`, `ModeCard`, `RevealOnScroll`).

---

## 2. What We Will NOT Borrow

1. **Branding, Copy, Domain Data & E-Commerce Flows**
   - No `Slab Skate Co.`, skate decks (`Onyx`, `Chalk`, `Garnet`, `Fern`, `Teak`), `$` prices, shopping cart, checkout drawer, fake payment form, workshop/lookbook copy, or author portfolio bio/email.
2. **External Image Assets / Hotlinks**
   - Zero requests to `kedhar-components.pages.dev` or any `.webp` deck/skatepark photos.
   - All visuals built exclusively with CSS gradients, crisp hairlines, inline SVGs (transit/route motifs), and structured typography.
3. **Hardcoded CSS-in-JS `<style>{CSS}</style>` String Blobs & Global Locks**
   - Rather than embedding 900-line minified CSS strings inside TSX components or replacing Tailwind/shadcn configs, keyframes and tokens will live cleanly in `frontend/app/globals.css` alongside Tailwind v4 utilities and shadcn/ui components.
   - No permanent scroll-locking bugs or 100svh world-panning traps on internal app pages; `Preloader` unlocks body cleanly and is skipped on repeat navigations (`sessionStorage`) and reduced motion.
4. **Hardcoded Red Accent & Low-Contrast Pale Text**
   - Replaces `#c8203a` red and rose plaster tones with CommuteBuddy's `#0e1311` graphite, `#f2efe6` warm off-white, and `#e8ff59` lime accent, enforcing >= 4.5:1 contrast across both dark and light themes and preserving every existing `Real data`, `Estimate`, and `Assumed` badge.
5. **Preserved Core Data & API Bindings**
   - Keeps existing FastAPI endpoints, `AuthProvider`, `DemoButton`, `CollegeDirectory`, OSRM/Kaggle/Best-Time responses, `Real data` / `Estimate` / `Assumed` badges, and recharts charts intact, with additive `ride_limits` (`auto_max_riders: 3`, `cab_max_riders: 4`) and optional `role="driver"|"rider"` trip fields.

---

## 3. Internal App-Page Design & Carpool-Focused Refinements

- **App Shell & Mobile Navigation:** Floating frosted-glass sidebar (`md:flex`) with `#e8ff59` lime active pill, college-scoped top header, `Archivo Black` `PageHeader` titles, route fade/slide transitions (`cb-page-enter`), and a fixed 5-tab mobile bottom bar under `<760px`.
- **Dashboard:** Hero strip with greeting + usual route + quick CTAs; 4 count-up KPI `StatCard`s with inline sparklines; solid-color Recharts bar charts including **`Carpool (your share)`** alongside **`Cab alone`** so monthly savings are clear; admin accounts excluded from `Recent matches`.
- **Route Planner (`/planner`):** Explicitly splits modes into **Shared rides** (`Cab` max 4, `Auto` max 3, `Own Car Pool`) showing `"Split among N riders"` + per-rider cost, and **Solo options** (`BMTC Bus`, `Namma Metro`, `Bike`) showing individual fare with zero cost splitting and a separate **"Travel together"** stop-meetup callout for Bus & Metro.
- **Carpool Matches (`/matches`):** Adds the **"Offer a seat"** toggle (`role="driver"`, `vehicle_type`, `seats_available`, `fuel_cost`), circular SVG match-score ring on `MatchCard`, pickup/drop/time chips, `"Request to join"` button with brief 3D kickflip transition (`cb-request-flip`), and admin/demo-admin exclusion.
- **Best Time to Leave (`/best-time`):** Feeds real `POST /api/ml/best-time` output (`LEAVE HH:MM` / `SAVE X MIN`) directly into `<SplitFlap />` while preserving the Recharts slot chart, rain auto-refetch skeletons, data badges, and dev Sanity Check panel.
