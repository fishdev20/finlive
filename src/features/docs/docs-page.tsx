import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { getJson } from '@/lib/api'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { ErrorState, PixelLoader, SectionLabel } from '@/components/status'
import { cn } from '@/lib/utils'

interface OpenApiLite {
  info: { title: string; version: string; description: string }
  paths: Record<string, { get?: { summary?: string; parameters?: { name: string; in: string; description?: string }[] } }>
}

export function DocsPage() {
  const spec = useQuery({ queryKey: ['openapi'], queryFn: ({ signal }) => getJson<OpenApiLite>('/openapi.json', signal), staleTime: Infinity })
  const origin = typeof window === 'undefined' ? '' : window.location.origin

  return (
    <>
      <header className="border-b border-border p-4 sm:p-8">
        <p className="label">Documentation</p>
        <h1 className="mt-2 font-pixel text-5xl leading-none sm:text-6xl">Docs</h1>
        <p className="mt-4 max-w-2xl text-sm">
          This page is also negotiated: <code className="font-mono">Accept: text/markdown</code> returns llms.txt, <code className="font-mono">Accept: application/json</code> returns the OpenAPI document.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <a href="/llms.txt" className={buttonVariants({ variant: 'outline' })}>/llms.txt</a>
          <a href="/openapi.json" className={buttonVariants({ variant: 'outline' })}>/openapi.json</a>
          <Link to="/agent" className={buttonVariants({ variant: 'primary' })}>Try in the inspector</Link>
        </div>
      </header>

      <div className="grid gap-8 p-4 sm:p-8 lg:grid-cols-12">
        <section className="lg:col-span-5">
          <SectionLabel index="01">Content negotiation</SectionLabel>
          <pre tabIndex={0} className="mt-3 overflow-x-auto border border-border bg-foreground p-3 font-mono text-meta leading-relaxed text-background dark:bg-muted dark:text-foreground">
            {[
              `curl -H "Accept: text/html"        ${origin}/transport/trains`,
              `curl -H "Accept: text/markdown"    ${origin}/transport/trains`,
              `curl -H "Accept: application/json" ${origin}/transport/trains`,
              '',
              '# q-values and wildcards work:',
              `curl -H "Accept: text/markdown;q=0.9, application/json;q=0.5" ${origin}/network`,
              '',
              '# nothing acceptable → 406',
              `curl -i -H "Accept: image/png" ${origin}/network`,
            ].join('\n')}
          </pre>
          <ul className="mt-4 space-y-2 font-mono text-xs">
            <li>Responses carry <code>Vary: Accept</code> and <code>Cache-Control: private</code>.</li>
            <li><code>X-Data-Freshness</code>: fresh | stale. <code>X-Resource-Records</code>: primary record count.</li>
            <li>A <code>Link</code> header lists the other representations of the URL.</li>
            <li>/api/* is JSON only; unknown /api routes return a JSON 404.</li>
            <li>
              Negotiation selects a representation from the <code>Accept</code> header. It does not identify whether the requester is a person or an AI; User-Agent is not used.
            </li>
          </ul>

          <SectionLabel index="02" className="mt-8">
            Multimodal data
          </SectionLabel>
          <pre tabIndex={0} className="mt-3 overflow-x-auto border border-border bg-foreground p-3 font-mono text-meta leading-relaxed text-background dark:bg-muted dark:text-foreground">
            {[
              `curl -H "Accept: text/markdown" "${origin}/transport?mode=tram&limit=20"`,
              `curl "${origin}/api/vehicles?lat=60.1719&lon=24.9414&sort=distance&limit=1"`,
              `curl "${origin}/api/vehicles/hsl%3A22%2F1534"   # ids are URL-encoded`,
              `curl "${origin}/api/stops/hsl%3A1113131/departures?limit=5"`,
            ].join('\n')}
          </pre>
          <ul className="mt-4 space-y-2 font-mono text-xs">
            <li>Modes: train, bus, tram, metro, ferry. Providers: Digitraffic (railway), HSL (Helsinki region).</li>
            <li>Unknown is null: no speed is not 0 km/h, no delay is not on time. HSL realtime feeds carry no delay.</li>
            <li>
              <code>minDelay</code> is seconds on /api/vehicles and minutes on /api/trains.
            </li>
            <li>
              Commuter trains seen by both providers are merged only on the same line and scheduled departure; see <code>identity</code> and <code>identityNote</code>.
            </li>
            <li>
              Partial data is explained in <code>warnings</code>; failed providers appear in <code>freshness.sources</code>.
            </li>
          </ul>
        </section>
        <section className="lg:col-span-7">
          <SectionLabel index="03">Endpoints</SectionLabel>
          {spec.isPending && <PixelLoader className="mt-3" />}
          {spec.isError && <ErrorState error={spec.error} className="mt-3" />}
          {spec.data && (
            <ul className="mt-3 border-t border-border">
              {Object.entries(spec.data.paths).map(([p, op]) => (
                <li key={p} className="border-b border-border-subtle py-2">
                  <p className="font-mono text-xs">
                    <Badge variant="outline" className="mr-2 h-4 px-1">GET</Badge>
                    {p}
                  </p>
                  <p className="mt-1 text-sm">{op.get?.summary}</p>
                  {op.get?.parameters?.some((x) => x.in === 'query') && (
                    <p className={cn('mt-1 font-mono text-meta text-muted-foreground')}>
                      Query: {op.get.parameters.filter((x) => x.in === 'query').map((x) => x.name).join(', ')}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  )
}
