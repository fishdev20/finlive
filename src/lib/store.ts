/**
 * Shared client-only state (Zustand). Remote data lives in TanStack Query.
 */
import { create } from 'zustand'
import type { OperationalStatus } from '@shared/domain'

export interface MapFilters {
  search: string
  trainTypes: string[]
  status: OperationalStatus | 'all'
  minSpeed: number | null
  maxSpeed: number | null
}

export const DEFAULT_FILTERS: MapFilters = { search: '', trainTypes: [], status: 'all', minSpeed: null, maxSpeed: null }

interface ExplorerState {
  filters: MapFilters
  setFilters: (patch: Partial<MapFilters>) => void
  resetFilters: () => void
  selectedTrainId: string | null
  selectTrain: (id: string | null) => void
  selectedStation: string | null
  selectStation: (code: string | null) => void
  sidebarOpen: boolean
  setSidebarOpen: (open: boolean) => void
  live: boolean
  setLive: (live: boolean) => void
  showStations: boolean
  setShowStations: (show: boolean) => void
}

export const useExplorer = create<ExplorerState>()((set) => ({
  filters: DEFAULT_FILTERS,
  setFilters: (patch) => set((s) => ({ filters: { ...s.filters, ...patch } })),
  resetFilters: () => set({ filters: DEFAULT_FILTERS }),
  selectedTrainId: null,
  selectTrain: (id) => set({ selectedTrainId: id, selectedStation: null }),
  selectedStation: null,
  selectStation: (code) => set({ selectedStation: code, selectedTrainId: null }),
  sidebarOpen: true,
  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  live: true,
  setLive: (live) => set({ live }),
  showStations: true,
  setShowStations: (show) => set({ showStations: show }),
}))

/** `digitraffic-rail:2026-12-11:9` → { date, number } */
export function parseTrainId(id: string) {
  const [, date, number] = id.split(':')
  return date && number ? { date, number } : null
}
