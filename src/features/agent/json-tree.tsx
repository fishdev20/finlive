/** JSON tree on shadcn Collapsible: each object/array is a keyboard-operable disclosure. */
import { ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'

function Leaf({ value }: { value: unknown }) {
  if (value === null) return <span className="text-muted-foreground">null</span>
  if (typeof value === 'string') return <span className="break-all">"{value}"</span>
  if (typeof value === 'number') return <span className="text-signal-ink">{value}</span>
  if (typeof value === 'boolean') return <span className="underline decoration-dotted">{String(value)}</span>
  return <span>{String(value)}</span>
}

export function JsonTree({ value, name, depth = 0 }: { value: unknown; name?: string; depth?: number }) {
  const label = name !== undefined ? <span className="text-muted-foreground">{name}: </span> : null
  if (value === null || typeof value !== 'object') {
    return (
      <div className="pl-4">
        {label}
        <Leaf value={value} />
      </div>
    )
  }
  const entries = Array.isArray(value) ? value.map((v, i) => [String(i), v] as const) : Object.entries(value)
  const summary = Array.isArray(value) ? `[${entries.length}]` : `{${entries.length}}`
  return (
    <Collapsible defaultOpen={depth < 2} className="pl-4">
      <CollapsibleTrigger className="group/json -ml-4 flex cursor-pointer items-center gap-0.5 text-left select-none hover:bg-surface">
        <ChevronRight aria-hidden className="size-3.5 text-muted-foreground transition-transform group-aria-expanded/json:rotate-90" />
        {label}
        <span className="text-muted-foreground">{summary}</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        {entries.slice(0, 200).map(([k, v]) => (
          <JsonTree key={k} name={k} value={v} depth={depth + 1} />
        ))}
        {entries.length > 200 && <div className="pl-4 text-muted-foreground">… {entries.length - 200} more</div>}
      </CollapsibleContent>
    </Collapsible>
  )
}
