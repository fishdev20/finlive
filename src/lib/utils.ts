import { createCn } from "cn/config"

/**
 * Class merging that knows the project's custom font sizes (src/global.css),
 * so `text-meta` next to `text-ink` is not dropped as a clashing colour.
 */
export const cn = createCn({
  extend: { classGroups: { "font-size": [{ text: ["meta", "caption", "display"] }] } },
})
