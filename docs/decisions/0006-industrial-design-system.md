# 0006. Industrial design system on semantic tokens

- **Status:** Accepted, implemented
- **Date:** 2026-12-12, recorded 2026-12-14

## Context

The first design used orange for selected, delayed and brand at once, used fixed colours and had no dark theme.

## Decision

Use the industrial system in [DESIGN_SYSTEM.md](../../DESIGN_SYSTEM.md): semantic tokens for both themes, and yellow only for brand, primary action and selection. Status and health have their own tokens and never rely on colour alone.

## Consequences

- Themes change in one file, `src/global.css`.
- MapLibre cannot read CSS variables, so `src/features/map/map-style.ts` copies the tokens when the theme changes.
- Exceptions are listed in the design system document.
