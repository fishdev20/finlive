---
name: design-system-review
description: Review FinLive pages or components against the design system, accessibility and both themes, without changing any file. Use when styles, components, page layout or interface text changed.
---

# Design system review

Review only. `DESIGN_SYSTEM.md` is the source of the rules, including its list of exceptions.

1. Read `DESIGN_SYSTEM.md` and the changed interface files.
2. Check:
   - **Colour:** semantic tokens only; yellow only for brand, primary or selected, as a fill with black on it
   - **Status:** always a label, shape or pattern as well as colour
   - **Shape:** square corners, flat panels, hard shadow on buttons only
   - **Type and layout:** the right typeface, shared left edge, standard page titles
   - **Wording:** delay formats, buttons that name what opens, plain text
   - **States:** loading, empty, error, stale and partial
   - **Accessibility:** keyboard use, visible focus, names for controls, contrast, reduced motion
   - **Reuse:** existing components before new ones, and new ones added to the showcase
3. If you can run the app, look at it in light and dark, at phone and desktop width. Otherwise say that the review covers the code only.
4. `pnpm test:e2e` includes automatic accessibility checks. They find only some problems.

## Report

Start with the verdict. Then list the findings by severity, with file, line, the rule and what to change. Say what you looked at and what you did not.
