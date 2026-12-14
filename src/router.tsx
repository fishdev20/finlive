import { Outlet, createRootRoute, createRoute, createRouter, lazyRouteComponent, Link } from '@tanstack/react-router'
import { z } from 'zod'
import { BackBar } from '@/components/back-bar'
import { SiteHeader } from '@/components/site-header'
import { LandingPage } from '@/features/landing/landing-page'
import { LoadingAnnouncer } from '@/components/loading'
import {
  RoutePageSkeleton,
  StationPageSkeleton,
  StopPageSkeleton,
  TrainPageSkeleton,
  TrainsMapPageSkeleton,
  TransportPageSkeleton,
  VehiclePageSkeleton,
} from '@/components/page-skeletons'
import { PixelLoader } from '@/components/status'
import { buttonVariants } from '@/components/ui/button'

// Route-level code splitting: MapLibre (~800 KB) only loads on pages with a map.
const TrainsMapPage = lazyRouteComponent(() => import('@/features/map/trains-map-page'), 'TrainsMapPage')
const TrainPage = lazyRouteComponent(() => import('@/features/train/train-page'), 'TrainPage')
const StationPage = lazyRouteComponent(() => import('@/features/station/station-page'), 'StationPage')
const NetworkPage = lazyRouteComponent(() => import('@/features/network/network-page'), 'NetworkPage')
const AgentPage = lazyRouteComponent(() => import('@/features/agent/agent-page'), 'AgentPage')
const DocsPage = lazyRouteComponent(() => import('@/features/docs/docs-page'), 'DocsPage')
const TransportPage = lazyRouteComponent(() => import('@/features/transport/transport-page'), 'TransportPage')
const VehiclePage = lazyRouteComponent(() => import('@/features/transport/vehicle-page'), 'VehiclePage')
const RoutesPage = lazyRouteComponent(() => import('@/features/transport/routes-page'), 'RoutesPage')
const RoutePage = lazyRouteComponent(() => import('@/features/transport/routes-page'), 'RoutePage')
const StopPage = lazyRouteComponent(() => import('@/features/transport/stop-page'), 'StopPage')
const DisruptionsPage = lazyRouteComponent(() => import('@/features/transport/disruptions-page'), 'DisruptionsPage')

/** Explorer filters in the URL; kept here so the explorer chunk stays lazy. */
const transportSearch = z.object({
  mode: z.string().optional(),
  provider: z.string().optional(),
  route: z.string().optional(),
  search: z.string().optional(),
  minDelay: z.coerce.number().optional(),
  lat: z.coerce.number().optional(),
  lon: z.coerce.number().optional(),
  radius: z.coerce.number().optional(),
  selected: z.string().optional(),
})

const rootRoute = createRootRoute({
  component: () => (
    <div className="flex min-h-svh flex-col">
      <a href="#main" className="sr-only z-50 border border-primary-foreground bg-primary px-3 py-2 text-primary-foreground font-mono text-xs focus:not-sr-only focus:absolute focus:top-2 focus:left-2">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main" className="flex flex-1 flex-col">
        <BackBar />
        <Outlet />
      </main>
      <LoadingAnnouncer />
    </div>
  ),
  notFoundComponent: () => (
    <div className="flex flex-1 flex-col items-start gap-4 p-8">
      <p className="label">404</p>
      <h1 className="font-pixel text-5xl">Off the map</h1>
      <p className="text-sm">There is no page at this address.</p>
      <Link to="/" className={buttonVariants({ variant: 'link' })}>
        Back to FinLive
      </Link>
    </div>
  ),
})

const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: LandingPage })
const trainsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/transport/trains', component: TrainsMapPage, pendingComponent: TrainsMapPageSkeleton })
const trainRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/transport/trains/$date/$number',
  component: TrainPage,
  pendingComponent: TrainPageSkeleton,
  staticData: { parent: '/transport/trains' },
})
const stationRoute = createRoute({ getParentRoute: () => rootRoute, path: '/stations/$code', component: StationPage, pendingComponent: StationPageSkeleton, staticData: { parent: '/transport/trains' } })
const networkRoute = createRoute({ getParentRoute: () => rootRoute, path: '/network', component: NetworkPage })
const agentRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/agent',
  validateSearch: z.object({ path: z.string().optional() }),
  component: AgentPage,
})
const docsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/docs', component: DocsPage })

// ---- Phase 2 ----
const transportRoute = createRoute({ getParentRoute: () => rootRoute, path: '/transport', validateSearch: transportSearch, component: TransportPage, pendingComponent: TransportPageSkeleton })
// Mode presets: the same explorer with the mode fixed (see transport-page.tsx).
const presetRoutes = (['buses', 'trams', 'metro', 'ferries'] as const).map((slug) =>
  createRoute({ getParentRoute: () => rootRoute, path: `/transport/${slug}`, validateSearch: transportSearch, component: TransportPage, pendingComponent: TransportPageSkeleton }),
)
const vehicleRoute = createRoute({ getParentRoute: () => rootRoute, path: '/transport/vehicles/$id', component: VehiclePage, pendingComponent: VehiclePageSkeleton, staticData: { parent: '/transport' } })
const routesRoute = createRoute({ getParentRoute: () => rootRoute, path: '/routes', component: RoutesPage })
const routeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/routes/$id', component: RoutePage, pendingComponent: RoutePageSkeleton, staticData: { parent: '/routes' } })
const stopRoute = createRoute({ getParentRoute: () => rootRoute, path: '/stops/$id', component: StopPage, pendingComponent: StopPageSkeleton, staticData: { parent: '/transport' } })
const disruptionsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/disruptions', component: DisruptionsPage })

// Development only: left out of production builds. The e2e build sets the flag so the page can be tested.
const showcaseRoutes =
  import.meta.env.DEV || import.meta.env.VITE_SHOWCASE === '1'
    ? [createRoute({ getParentRoute: () => rootRoute, path: '/design-system', component: lazyRouteComponent(() => import('@/features/showcase/showcase-page'), 'ShowcasePage') })]
    : []

const routeTree = rootRoute.addChildren([
  indexRoute,
  trainsRoute,
  trainRoute,
  stationRoute,
  networkRoute,
  agentRoute,
  docsRoute,
  transportRoute,
  ...presetRoutes,
  vehicleRoute,
  routesRoute,
  routeRoute,
  stopRoute,
  disruptionsRoute,
  ...showcaseRoutes,
])

export const router = createRouter({
  routeTree,
  // Plain query strings, the same ones the Worker reads for agents. The default JSON
  // encoding turns ?route=15 into a number and writes the text "15" as %2215%22.
  parseSearch: (query) => Object.fromEntries(new URLSearchParams(query)),
  stringifySearch: (search) => {
    const query = new URLSearchParams(Object.entries(search).flatMap(([k, v]) => (v === undefined || v === null ? [] : [[k, String(v)]]))).toString()
    return query ? `?${query}` : ''
  },
  defaultPreload: 'intent',
  scrollRestoration: true,
  defaultPendingComponent: () => <PixelLoader label="Loading" className="p-8" />,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
