# FinLive design system

Industrial minimalism: black structure on white (or the reverse), thin rectangles, flat panels, and one yellow. It is built on shadcn/ui (`base-nova`), Base UI and Tailwind CSS v4.

- Tokens: `src/global.css`
- Components: `src/components/ui`
- Live showcase: run `pnpm dev` and open `/design-system`, or use References › Design system in the header (the menu on small screens). Its table of contents marks the part you are reading, and section 15 previews every loading state, whole pages included. It is not in production builds.

## Rules

1. **Use semantic tokens, never colour values.** `bg-primary`, not `bg-[#ffd641]` or `bg-yellow-400`.
2. **Yellow means brand, primary action or selected.** Never delayed, never warning, never decoration.
3. **Yellow is a fill with black on it.** On white its contrast is 1.4:1, so it cannot be text, a thin line or a focus ring there. Give it a black edge (`border-primary-foreground`).
4. **Status is never colour alone.** It always has a label, a shape or a fill pattern as well.
5. **Panels are flat.** One thin border, no shadow. `shadow-hard` is for buttons, mainly the main action on a page.
6. **Corners are square.** A circle is used only where the shape has meaning: buses and stations.

## Colour

All standard shadcn variables are defined in `:root` (light) and `.dark`, including `--sidebar-*` and `--chart-*`. Palette: Bright Sun `#FFD641`, Black `#030303`, White `#FDFDFD`, Grey `#71717A`, Alto `#DBDBDD`, Shark `#1D1D20`.

| Use | Token |
| --- | --- |
| Page, panels, overlays | `background`, `card`, `popover` |
| Quiet fills, hover | `muted`, `accent`, `secondary` |
| Text, secondary text | `foreground`, `muted-foreground` |
| Frames and form controls | `border`, `input` |
| Brand, primary action, selected | `primary` + `primary-foreground` |
| Keyboard focus | `ring` (black in light, yellow in dark) |

Additions to the shadcn set:

| Token | Use |
| --- | --- |
| `border-subtle` | Row and list rules inside a frame |
| `warning`, `success`, `info`, `destructive-foreground` | Functional colours, each with a `-foreground` |
| `status-on-time`, `status-delayed`, `status-cancelled`, `status-unknown` | Service status |
| `health-ok`, `health-stale`, `health-error` | Provider and data freshness |
| `skeleton`, `skeleton-mark` | Loading placeholders: the fill, and the lines or squares drawn on it |
| `inverse`, `inverse-foreground` | Black that is the same in both themes: the fill of the `primary` button in dark mode |
| `raised`, `raised-foreground`, `raised-shadow` | The `secondary` button: white with a black shadow, or light grey with a dark one |
| `hard-shadow` | Colour of `shadow-hard` |
| `map-*` | Basemap colours |

Status and health tokens point at the functional colours today. They have their own names so that one can change without affecting the others.

Muted text is `#5F5F67` in light mode, not Grey. Grey on a muted surface is 4.28:1, below the 4.5:1 that text needs.

## Layout and wording

- **Left edge:** page content, the first cell of a stat row and text links all start on the page edge (16px on phones, 32px from 640px; stat rows from 768px).
- **Page titles** are `text-5xl`, `sm:text-6xl`, 8px under their label. The landing page is the exception.
- **Delays** come from `formatDelay` (`+51 min`, `On time`) and averages from `formatAverageDelay` (`5.7 min`). Do not shorten the unit. Only trains that count as late get the delay colour.
- **Section numbers** are for pages read in order: landing, docs and the inspector. Data pages have none.
- **Empty columns** are left out when no row has a value, and a notice says why.
- **Buttons** name what opens: "Open live trains", not "Explore".

## Type

| Face | Use |
| --- | --- |
| Geist Pixel (`font-pixel`, `font-heading`) | Page and panel titles, large figures |
| Geist Sans (`font-sans`) | Running text, button labels |
| Geist Mono (`font-mono`) | Toggles, inputs, tables, times, labels |

Sizes below body text: `text-meta` (11px) for hints and units, and the `.label` class for section and field names.

## Components

| Component | Notes |
| --- | --- |
| Button | Bold Geist Sans capitals. `primary`: the main action, once per page; yellow in light mode, black with a yellow edge and text in dark mode. `secondary`: the second choice beside it. Both always have the hard shadow and sink on hover. `default`: solid, the action of a form or panel. `outline`: everything else. `subtle`: small steps such as previous and next; the current one is black, or yellow in dark mode. Only `primary` and `secondary` have a shadow and move. `default`, `outline`, `subtle`, `destructive` and `ghost` stay flat and in place, and only their background changes a little under the pointer. `link` has a yellow line that grows into a full yellow fill. |
| Timeline | `TimelineStop` draws a stop and its piece of line inside a list or table row. Solid is passed, yellow with a black casing is the stretch being travelled, dashed is ahead. The row also says the state in words. |
| Service notices | `AlertList`. A solid band carries the severity: `destructive` severe, `warning` warning, `info` info, neutral when unrated, always with an icon and a word. A notice that does not apply now is outlined and dashed. Most serious first. |
| Back bar | `BackBar` in the root layout. A route gets it by setting `staticData: { parent: '/routes' }`. It returns to the previous page in the app, or to the parent list when the page was opened directly. |
| Toggle, Toggle Group | Pressed is solid foreground, not yellow, so filter bars stay calm |
| Checkbox | Checked is yellow with a black tick |
| Badge | Use `outline` for repeated metadata. `default` is yellow. |
| Table | `data-state="selected"` gives a grey fill and a yellow edge |
| Progress | Foreground fill, always next to a printed value |
| Scroll Area | Fades 24px at the top or bottom while more content is hidden on that side |
| Skeleton | Only while there is no data, never during a refresh. `default` for text, `scan` for the main item of a view (once), `hatch` for map areas and unavailable content, `pixel` for large figures, `static` for repeated rows. Use the ready compositions in `src/components/skeletons.tsx` and `page-skeletons.tsx`. Reasons: `docs/LOADING_STATES.md`. |

**Adding a shadcn component:** run `pnpm dlx shadcn@latest add <name>`, and check the diff if it offers to overwrite an existing file. Colours, square corners and flat shadows follow from the tokens, because the `--radius-*` tokens are 0 and `--shadow-2xs` to `--shadow-2xl` are empty. Then:

- Check for `rounded-full` (Switch and Radio use it on purpose).
- Do not combine `outline-none` with `focus-visible:outline-2`. In Tailwind v4 the first cancels the second and the focus ring disappears.
- Add the component to the showcase.

## Themes

Light, dark and system. System is the default. The choice is stored in `localStorage` as `finlive-theme`.

- `src/lib/theme.ts` holds the logic. `useTheme()` returns the resolved theme for code that draws pixels.
- A small script in `index.html` applies the theme before first paint. It repeats the rule in `theme.ts`, so change both together.

## Map

MapLibre cannot read CSS variables. `readMapColors()` in `src/features/map/map-style.ts` reads the tokens at load and on every theme change, then recolours the basemap, markers and layers in place.

| Marker | Meaning |
| --- | --- |
| Shape | Mode: square train, square with M metro, diamond tram, circle bus, triangle ferry, dashed square unknown |
| Solid | On time |
| Grey | Delay unknown |
| Hollow, thick edge in the delay colour | Delayed |
| Hollow, thin edge in the cancelled colour | Cancelled |
| Yellow with a black edge | Selected |

Route lines are yellow on a black casing. Attribution must stay visible: the map data licences require it.

## Dithering

`DitherRail` draws in the two theme colours, with a darker night version in dark mode. `bg-dither` is for empty states. Use both for illustration only, never behind text or data.

## Exceptions

Colour values outside the tokens, each for a reason:

| Where | Why |
| --- | --- |
| `index.html` theme colour, `public/favicon.svg` | Read before or outside the stylesheet |
| `dither-rail.tsx` greyscale | Brightness input for the dither, not a displayed colour |
| `text-white mix-blend-difference` in `ModeGlyph` | White is what makes the blend invert the M on any fill |
| Yellow line in `Skeleton variant="scan"` | Too thin to carry meaning, and it carries none: the loading message is in words |
| Yellow "Loading map" label | Marks the one thing the view is waiting for; it is a fill with black text, and it goes when the map appears |
| Yellow line under `Button variant="link"` | Too thin to be the only sign on white: the bold capitals, and usually an icon, show that it is a button |
| `bg-black/50` in the drawer overlay | Standard shadcn scrim, the same in both themes |
