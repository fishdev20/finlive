/**
 * Minimal Markdown renderer for the inspector preview. Handles the subset the
 * agent renderers emit (headings, lists, pipe tables, paragraphs, inline code,
 * links). Output is React elements — no HTML injection.
 */
import type { ReactNode } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(`[^`]+`)|\[([^\]]+)\]\(([^)]+)\)|(\*\*[^*]+\*\*)/g
  let last = 0
  let m: RegExpExecArray | null
  let i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    if (m[1]) out.push(<code key={`${key}-${i++}`} className="bg-muted px-1">{m[1].slice(1, -1)}</code>)
    else if (m[2]) {
      const href = m[3]!
      const safe = href.startsWith('/') || /^https?:\/\//.test(href)
      out.push(
        safe ? (
          <a key={`${key}-${i++}`} href={href} className="underline underline-offset-2 hover:bg-primary hover:text-primary-foreground">
            {m[2]}
          </a>
        ) : (
          m[2]
        ),
      )
    } else if (m[4]) out.push(<strong key={`${key}-${i++}`}>{m[4].slice(2, -2)}</strong>)
    last = re.lastIndex
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

const cells = (row: string) =>
  row
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, '|'))

export function MarkdownPreview({ source }: { source: string }) {
  const lines = source.split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    const k = `b${i}`
    if (!line.trim()) {
      i++
      continue
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    if (h) {
      const level = h[1]!.length
      blocks.push(
        level === 1 ? (
          <h1 key={k} className="mt-2 font-pixel text-2xl">{inline(h[2]!, k)}</h1>
        ) : (
          <h2 key={k} className="mt-5 border-t border-border pt-1 font-mono text-xs uppercase tracking-wider">{inline(h[2]!, k)}</h2>
        ),
      )
      i++
      continue
    }
    if (line.startsWith('|')) {
      const rows: string[] = []
      while (i < lines.length && lines[i]!.startsWith('|')) rows.push(lines[i++]!)
      const [head, , ...body] = rows
      blocks.push(
        <Table key={k} className="my-2 w-auto text-meta">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {cells(head!).map((c, j) => (
                <TableHead key={j} className="h-auto py-1 pl-0 normal-case">
                  {inline(c, `${k}h${j}`)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {body.map((r, ri) => (
              <TableRow key={ri}>
                {cells(r).map((c, j) => (
                  <TableCell key={j} className="py-1 pl-0">
                    {inline(c, `${k}r${ri}c${j}`)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>,
      )
      continue
    }
    if (/^[-*]\s/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^[-*]\s/.test(lines[i]!)) items.push(lines[i++]!.slice(2))
      blocks.push(
        <ul key={k} className="my-2 list-[square] space-y-0.5 pl-5">
          {items.map((it, j) => <li key={j}>{inline(it, `${k}l${j}`)}</li>)}
        </ul>,
      )
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i]!.trim() && !/^(#|\||[-*]\s)/.test(lines[i]!)) para.push(lines[i++]!)
    blocks.push(<p key={k} className="my-2">{inline(para.join(' '), k)}</p>)
  }
  return <div className="font-mono text-xs leading-relaxed">{blocks}</div>
}
