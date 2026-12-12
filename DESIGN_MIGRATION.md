# Design migration: Tactical Print → Industrial

Status: **complete on branch `feat/industrial-design-system`**, not pushed, merged or deployed. Approved and carried out 2026-12-12. Results are in §12. Sections 2 to 10 are the approved plan; where the work differed, §12 says so.

## 1. Decisions

**Outcome:** (1) The six palette colours were confirmed and §4 was used. The reference screenshots never arrived. (2) The 15 missing components are not added; the tokens support them. (3) Light, dark and system, with a selector in the header. (4) Git was initialised, with a baseline commit on `main`.

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | The brief refers to a supplied token specification and screenshots. Neither was received, and the Behance page refuses automated access (403). Use the token values in §4? | Yes, unless the original specification is provided. It would replace §4. |
| 2 | 15 of the 24 components in the brief do not exist in this project (§2.2). Add them? | No. Nothing uses them, and Command, Chart and Calendar normally bring in new dependencies. The tokens will style them if they are added later. |
| 3 | The app is light only. How should people reach dark mode? | Follow the system setting, with a light/dark toggle in the header. The toggle is a small new control. |
| 4 | The project is not a git repository, so there is no diff, rollback or pull request. Create one? | Yes: `git init` and a baseline commit, after the explorer drawer work in progress is finished. |

## 2. Audit

### 2.1 Foundation

| Area | Today |
| --- | --- |
| Stack | React 19, Tailwind v4 (CSS-first, no config file), shadcn `base-nova` style, **Base UI** primitives, CVA, lucide |
| Global stylesheet | One file, `src/global.css`: brand tokens in `@theme`, shadcn tokens in `:root`, MapLibre control styles, reduced-motion rule |
| Fonts | Geist Sans (`@fontsource-variable/geist`), Geist Pixel and Geist Mono (`geist`). Headings use Pixel; controls, tables and labels use Mono. **Unchanged by this migration.** |
| Radius | All `--radius-*` tokens are already 0 |
| Dark mode | None. A `dark` variant is declared, but there is no `.dark` block, no toggle, and `color-scheme: light` is fixed. Some shadcn components have unused `dark:` classes. |
| Charts | No chart library. The only charts are `Progress` bars on `/network`, each with a visible label and value. `--chart-*` tokens exist but nothing uses them. |
| Design documentation | A comment in `global.css`, one line in `README.md`, checklist lines in `PHASE_1.md` and `PHASE_2.md` |

### 2.2 Components

**Present and in the brief (9):** Button, Card, Badge, Input, Checkbox, Tabs, Table, Progress, Alert.

**Present, not in the brief, also migrated (8):** Collapsible, Drawer, Label, Popover, Scroll Area, Spinner, Toggle, Toggle Group.

**In the brief, not in the project (15):** Textarea, Select, Radio Group, Switch, Sidebar, Accordion, Dialog, Sheet, Dropdown Menu, Tooltip, Pagination, Skeleton, Command, Chart, Calendar.

### 2.3 Where semantic tokens are bypassed

This is the main work. Components use the raw palette (`bg-paper`, `text-ink`, `border-ink`, `bg-signal`, `text-signal-ink`, `bg-surface`, `border-muted-ink`) about 290 times across some 35 files. Those values are fixed, so a `.dark` block alone would change almost nothing.

| Component | Overrides |
| --- | --- |
| Button | All variants except the `default` and `secondary` base colours. Every hover and pressed state. |
| Toggle | Hover, pressed and outline. Toggle Group inherits these. |
| Input | `border-ink`, `bg-paper` |
| Table | Header rule, row rule, row hover |
| Alert, Card, Checkbox, Popover, Progress | `border-ink` |
| Scroll Area, Drawer | Thumb and swipe handle colour |
| Badge, Tabs, Label, Collapsible, Spinner | None in the component. `StatusBadge` and the alert severity badge override Badge where they use it. |

Colours outside CSS:

| File | Content |
| --- | --- |
| `src/features/map/map-style.ts` | `COLORS` palette and one building colour, used by basemap, layers and sprites |
| `src/components/dither-rail.tsx` | Paper and ink as RGB arrays |
| `index.html`, `public/favicon.svg` | Theme colour, icon |

### 2.4 One accent with three meanings

Signal orange currently means *selected* (map, route line), *delayed or warning* (badges, delay figures) and *brand* (wordmark, button hover). The brief requires status to be separate from brand, so each use is classified during migration rather than replaced by search.

### 2.5 Baseline

| Check | Result on 2026-12-12 |
| --- | --- |
| Typecheck | Failed mid-edit, then passed on a second run |
| ESLint | 1 error, in `src/features/map/explorer-panel.tsx` (file being edited at the time) |
| Vitest | 216 passed, 5 skipped |
| Playwright, build, "before" screenshots | **Not run.** They wait for a stable tree. |

Another session was moving the map explorer panels to a new `Drawer` during the audit. Typecheck, lint and the rest of the baseline will be taken again once that work is finished.

## 3. Principles

- **Yellow is a fill, never text or a thin line on a light surface.** `#FFD641` on white is 1.38:1. On black it is 14.7:1. Light-mode yellow always carries black text and a black edge.
- **Yellow means brand, primary action or selected.** It never means delayed or warning.
- **Black rectangles carry the structure.** Data panels are flat: 1px borders, no shadow.
- **Hard shadow is opt-in** and reserved for the main action on a page.
- **State is never colour alone.** The existing shape, fill, label and dash rules stay.

## 4. Tokens

Palette names: `sun #FFD641`, `black #030303`, `white #FDFDFD`, `grey #71717A`, `alto #DBDBDD`, `shark #1D1D20`.

| Token | Light | Dark |
| --- | --- | --- |
| `--background` / `--foreground` | `#FDFDFD` / `#030303` | `#030303` / `#FDFDFD` |
| `--card`, `--popover` / foreground | `#FDFDFD` / `#030303` | `#1D1D20` / `#FDFDFD` |
| `--primary` / foreground | `#FFD641` / `#030303` | `#FFD641` / `#030303` |
| `--secondary`, `--muted`, `--accent` | `#F1F1F2` | `#2A2A2E` |
| `--secondary-foreground`, `--accent-foreground` | `#030303` | `#FDFDFD` |
| `--muted-foreground` | `#5F5F67` | `#A1A1AA` |
| `--border` | `#030303` | `#71717A` |
| `--input` | `#030303` | `#85858E` |
| `--border-subtle` (new: table and list rules) | `#DBDBDD` | `#3F3F46` |
| `--ring` | `#030303` | `#FFD641` |
| `--destructive` / foreground | `#B42318` / `#FDFDFD` | `#FF8A7A` / `#030303` |
| `--warning` / foreground (new) | `#9A3412` / `#FDFDFD` | `#FF9F5A` / `#030303` |
| `--success` / foreground (new) | `#166534` / `#FDFDFD` | `#6FCF8E` / `#030303` |
| `--info` / foreground (new) | `#1D4ED8` / `#FDFDFD` | `#8AB4FF` / `#030303` |
| `--hard-shadow` (new) | `#030303` | `#DBDBDD` |
| `--chart-1` … `--chart-5` | `#030303`, `#FFD641`, `#71717A`, `#1D4ED8`, `#DBDBDD` | `#FDFDFD`, `#FFD641`, `#A1A1AA`, `#8AB4FF`, `#3F3F46` |
| `--sidebar-*` | Same as the matching base tokens | Same |
| `--radius` | `0` | `0` |

Yellow and Alto chart fills need an outline in light mode; `--chart-5` needs one in dark mode.

**Contrast, computed from the values above** (WCAG AA needs 4.5:1 for text, 3:1 for controls):

| Pair | Light | Dark |
| --- | --- | --- |
| Body text on background | 20.3 | 20.3 |
| Primary button text | 14.7 | 14.7 |
| Muted text on background | 6.2 | 8.1 |
| Muted text on muted surface | 5.6 | 5.6 |
| Control border | 20.3 | 4.6 (on card) |
| Destructive / warning / success / info text, on card | 6.5 / 7.2 / 7.0 / 6.6 | 7.3 / 8.3 / 8.8 / 8.1 |

Brand Grey `#71717A` passes as text on white (4.75) but not on a muted surface (4.28), so muted text is one step darker. These figures cover the tokens only. Rendered pages are tested in Stage 7.

## 5. Mapping from the old palette

| Old | New |
| --- | --- |
| `bg-paper` | `bg-background`, or `bg-card` / `bg-popover` by surface |
| `text-ink`, `border-ink` | `text-foreground`, `border-border` (`border-input` on form controls) |
| `bg-ink text-paper` | `bg-foreground text-background` |
| `bg-surface` | `bg-muted` |
| `border-muted-ink/…`, `.rule` | `border-border-subtle` |
| `bg-muted-ink` | `bg-muted-foreground` |
| `bg-signal` for selected or brand | `bg-primary` + `text-primary-foreground` |
| `bg-signal` for delayed or warning | `bg-warning` + `text-warning-foreground` |
| `text-signal-ink` on delay figures | `text-warning` |
| `text-signal-ink` on HTTP errors | `text-destructive` |
| `text-signal-ink` on link hover and other emphasis | `text-foreground` with a heavier underline or weight |

The old palette names are removed at the end. A search for them must return nothing.

## 6. Components

Props, variant names, sizes, refs, slots and Base UI primitives do not change. Only class strings do.

| Component | Change |
| --- | --- |
| Button `default` | Yellow, black text, black border; inverts to foreground/background on hover |
| Button `signal` | Same colours plus the hard shadow; pressing moves it into the shadow. The variant exists but nothing uses it today, so it becomes the opt-in for important actions. |
| Button, other variants | Same behaviour on semantic tokens |
| Toggle, Toggle Group | Pressed = foreground fill, as now |
| Checkbox | Checked = yellow fill, black tick; border stays `--input` |
| Input | Semantic border and background; invalid state keeps border and ring |
| Badge | `default` gets a border so yellow has an edge on white. Link variant uses foreground text, not yellow. |
| Tabs | Remove `shadow-sm`; the active tab is marked by a border or underline |
| Table | `--border-subtle` row rules; selected row = muted fill plus a yellow edge |
| Progress | Foreground fill, not yellow, so it reads on white |
| Card, Alert, Popover, Drawer | Semantic borders, flat. Remove the drawer overlay blur and leftover `rounded-*` classes. |
| Scroll Area, Spinner, Label, Collapsible | Token swap only |

Two circles stay round on purpose: the bus glyph and the station symbol, where the shape carries meaning.

## 7. Application and map

| Area | Change |
| --- | --- |
| Header | Semantic tokens; yellow pixel in the wordmark; theme toggle if approved |
| Explorer lists | Selected row: yellow fill, black text (now black fill) |
| Status badges and delay figures | Warning colour for delayed. On time stays neutral; cancelled keeps its strike-through; unknown keeps its dashed border. |
| Disruptions | `warning` → warning token, `severe` → destructive token; labels stay |
| Landing | Main action uses `signal`. The dithered scene is redrawn in theme colours. "Paper-and-ink map" copy changes. |
| Agent Inspector, Docs | Token swap. Markdown and JSON output are not touched. |
| Favicon, browser theme colour | New palette |

**Basemap.** Positron stays and is recoloured at load as now: white and grey land, Alto water, grey rail. Dark mode recolours the same style in place, so the map is not recreated and the position is kept. `COLORS` becomes one palette per theme.

**Markers.** Mode stays as shape and delay as fill. Only *selected* is yellow, with a black outline. In dark mode the neutral markers invert.

**Route line.** Yellow alone would disappear on the light map, so it gets a black casing layer underneath.

**Attribution** keeps its text, position and behaviour.

## 8. Showcase

Route `/design-system`, lazy loaded and registered only when `import.meta.env.DEV` is true or an e2e-only build flag is set. A normal production build must not contain it. It renders the real components in every supported state, in both themes, along with tokens, type, icons, status indicators, progress charts and the real map sprites.

## 9. Verification

1. `pnpm check`, `pnpm build`, `pnpm test:e2e` after Stages 3, 4 and 5, not only at the end.
2. Add Playwright checks: both themes on every page, theme persistence, visible focus, reduced motion, no horizontal overflow on mobile.
3. Add `@axe-core/playwright` (development only) for automated accessibility checks in both themes. This finds only some WCAG issues, so a manual keyboard pass is also recorded.
4. Screenshots of each page on desktop and mobile, before and after, from the same fixture data, in `docs/screenshots/`.
5. Confirm the files in `worker/` and `shared/` are unchanged.

`pnpm test:e2e` leaves a fixture build in `dist/`, so `pnpm build` runs last.

## 10. Risks

| Risk | Handling |
| --- | --- |
| Work overlaps with the explorer drawer change | Start after it is finished and committed |
| Delay colour mistaken for selection | Each `signal` use is classified by hand (§2.4) |
| Flash of the wrong theme on load | Small inline script in `index.html` sets the class before first paint |
| Yellow spreads and loses meaning | `default` buttons are few today (about six); toggles and progress bars stay neutral |
| Map layers differ after a theme change | One function applies the palette at load and on change; tested in both directions |

## 11. Implementation checklist

**Before editing**
- [x] Decisions in §1 answered
- [x] Explorer drawer work finished; baseline commit made
- [x] Baseline typecheck, lint, tests, e2e and build recorded
- [x] "Before" screenshots captured

**Stage 2: theme**
- [x] Light and dark tokens, functional colours, hard-shadow utility
- [x] Theme class, system preference, toggle and no-flash script
- [x] Fonts confirmed unchanged

**Stage 3: components**
- [x] 17 existing components moved to semantic tokens
- [x] All states checked in both themes

**Stage 4: application**
- [x] Shell and navigation
- [x] Both map explorers, panels and lists
- [x] Train, vehicle, route, station and stop pages
- [x] Network and disruptions
- [x] Agent Inspector, Docs, Landing
- [x] Old palette names removed

**Stage 5: map and charts**
- [x] Basemap, sprites and layers in both themes
- [x] Route casing; attribution checked
- [x] Progress charts checked

**Stages 6 and 7**
- [x] Showcase, absent from the production build
- [x] Full test run, axe and automated keyboard checks
- [ ] Manual screen reader, Safari and Firefox pass (not done)
- [x] "After" screenshots
- [x] `DESIGN_SYSTEM.md`, README updates, pull request description

Nothing is deployed or merged as part of this work.

## 12. Results

| Check | Baseline (`main`) | After |
| --- | --- | --- |
| Typecheck, ESLint, production build | Pass | Pass |
| Vitest, unit and integration | 216 passed, 5 skipped | 216 passed, 5 skipped |
| Playwright | 40 passed | 92 passed: the 40 existing and 52 new |
| `worker/`, `shared/`, `tests/` | | No changes |

The 5 skipped tests are opt-in benchmarks and were skipped before too.

### Accessibility

| Check | Result |
| --- | --- |
| axe, WCAG 2.2 A and AA rules, 15 pages plus open panels, both themes | No violations |
| Focus indicator on the first 40 Tab stops of 4 pages, both themes | Visible on all |
| Theme selector by keyboard; focus returns when it closes | Pass |
| Reduced motion | No looping animation left running |
| Mobile: no horizontal overflow on content pages | Pass |
| Screen readers, Safari, Firefox | **Not tested** |

axe finds only part of what WCAG asks, so this is not a conformance claim. Text over the map canvas cannot be checked automatically.

Two existing faults were found and fixed: focus rings were missing on most controls, and some scrolling areas could not be reached by keyboard.

### Differences from the plan

- **Warning** is `#9C4A00` in light mode, not `#9A3412`, which looked too close to the cancelled red. Contrast is 6.1:1 on white and 5.5:1 on muted.
- **On time** is green in badges. The plan kept it neutral, but the approval asked for its own status colour. On the map it stays black or white.
- **Soft shadows are switched off in the theme**, so components added later are flat as well.
- **Buttons** were revised once the reference images arrived: 2px edges, bold sans labels, a black `inverse` variant, an optional `raised` shadow, and a main action that turns black with yellow in dark mode.
- **Detail pages** have a back bar, added on request. It was not part of the plan.
- **Code panels** use a grey surface in dark mode. Inverting them gave a large white block.

### Remaining fixed colours

All old palette names are gone from `src/`. The exceptions and their reasons are listed in `DESIGN_SYSTEM.md`.

### Screenshots

`docs/screenshots/before` (light) and `docs/screenshots/after` (light and dark), desktop and mobile, from the same fixtures. There is no dark "before" because the old design had no dark mode.
