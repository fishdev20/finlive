# Industrial design system, with light and dark themes

> **Historical document.** Describes the design work only. The branch has since gained API, data and loading changes, so do not use this text for its pull request. Write a new one with the `prepare-pr` skill.

Replaces the Tactical Print look with an industrial one: black and white structure, thin rectangles, flat panels, and yellow for brand, primary actions and selection. Adds dark mode. Detail pages get a back link. No API or data changes: `worker/`, `shared/` and `tests/` are untouched.

## What changed

- **Theme:** the full shadcn token set for light and dark, plus tokens for service status and provider health. About 290 fixed colour usages now use semantic tokens.
- **Orange split up:** it used to mean selected, delayed and brand at once. Selection and brand are now yellow. Delays, cancellations and stale data have their own colours.
- **Dark mode:** light, dark or system (default), chosen in the header or the mobile menu. It covers the map, markers and landing illustration, and does not flash on load.
- **Buttons:** yellow, white and black versions, each with an optional solid shadow, and bold sans labels. The main action is yellow in light mode and black with yellow in dark mode.
- **Back link:** on train, station, vehicle, stop and route pages. It returns to the previous page with its filters, or to the parent list when the page was opened directly.
- **Polish:** shared left edge, one page title size, one delay format, plainer landing text, alerts in two columns with a colour, icon and word for each severity, and empty departure columns left out. The data source table on the Network page now fits, with four columns that used to be off screen.
- **Timeline:** the train timetable shows the journey as a line of stops: passed, being travelled now, next and ahead.
- **Map:** same basemap, recoloured in place. Route lines have a black casing so yellow reads on white.
- **Showcase:** `/design-system`, in development and e2e builds only. CI checks that production does not contain it.

## Bugs fixed on the way

- Keyboard focus rings were missing on buttons, inputs, toggles and tabs. In Tailwind v4, `outline-none` cancelled `focus-visible:outline-2`.
- Scrolling tables and code blocks could not be reached by keyboard in every browser.

## Worth checking in review

- `src/global.css`: the tokens, and the soft shadows switched off globally
- `src/features/map/map-style.ts`: reads colours from CSS at load and on theme change
- `src/lib/theme.ts` and the inline script in `index.html`, which repeat the same rule

## Testing

| Check | Before | After |
| --- | --- | --- |
| Typecheck, lint, production build | Pass | Pass |
| Unit and integration | 216 passed, 5 skipped | 216 passed, 5 skipped |
| Playwright | 40 passed | 93 passed (40 existing, 53 new) |

New tests cover the back link, theme choice and persistence, no flash, map recolouring, visible focus, reduced motion, and axe WCAG A/AA rules on every page in both themes.

Not tested: screen readers, Safari and Firefox. The axe result is not a claim of WCAG conformance.

Adds one development dependency, `@axe-core/playwright`. Screenshots are in `docs/screenshots/before` and `docs/screenshots/after`. Rules are in `DESIGN_SYSTEM.md`.
