import { createCn } from "cn/config"

/**
 * Class merging that knows the project's custom font sizes (src/global.css),
 * so `text-meta` next to `text-foreground` is not dropped as a clashing colour,
 * and the hard shadow, so `shadow-none` can remove it.
 */
export const cn = createCn({
  extend: { classGroups: { "font-size": [{ text: ["meta", "caption", "display"] }], shadow: [{ shadow: ["hard"] }] } },
})
