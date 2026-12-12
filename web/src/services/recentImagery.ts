export type RecentImagerySource = 'landsat' | 'sentinel'

export type RecentImageryDate = {
  date: string
  source: RecentImagerySource
  bestTileCloudCover: number
  hasCenterCoverage: boolean
}

export type RecentImageryCatalog = {
  dates: RecentImageryDate[]
  isPartial: boolean
}

export async function fetchRecentImageryDates(
  signal?: AbortSignal,
): Promise<RecentImageryCatalog> {
  const response = await fetch('/api/recent-imagery?dates=1&version=2', {
    signal,
  })
  if (!response.ok) {
    const message = await response.text()
    throw new Error(message || `Unable to load imagery dates (${response.status}).`)
  }

  const result: unknown = await response.json()
  if (!isRecentImageryCatalog(result)) {
    throw new Error('Recent imagery service returned invalid date data.')
  }
  return result
}

export function getRecentImageryTileUrl(date: string): string {
  return `/api/recent-imagery?date=${encodeURIComponent(date)}&z={z}&x={x}&y={y}`
}

function isRecentImageryCatalog(
  value: unknown,
): value is RecentImageryCatalog {
  if (!isRecord(value) || !Array.isArray(value.dates)) {
    return false
  }

  return (
    typeof value.isPartial === 'boolean' &&
    value.dates.every(
      (entry) =>
        isRecord(entry) &&
        typeof entry.date === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(entry.date) &&
        (entry.source === 'landsat' || entry.source === 'sentinel') &&
        typeof entry.bestTileCloudCover === 'number' &&
        Number.isFinite(entry.bestTileCloudCover) &&
        typeof entry.hasCenterCoverage === 'boolean',
    )
  )
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
