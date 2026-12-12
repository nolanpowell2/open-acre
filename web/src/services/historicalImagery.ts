export const HISTORICAL_IMAGERY_PERIODS = [
  {
    id: '1930s',
    label: '1930s (1936-1941)',
    pickerHint: 'Black-and-white aerial photos',
    description: 'Photos captured 1936-1941. Black-and-white aerial imagery.',
  },
  {
    id: '1950s',
    label: '1950s',
    pickerHint: 'Aerial photos',
    description: 'Aerial photos captured in the 1950s.',
  },
  {
    id: '1960s',
    label: '1960s',
    pickerHint: 'Aerial photos',
    description: 'Aerial photos captured in the 1960s.',
  },
  {
    id: '1970s',
    label: '1970s (1967-1974)',
    pickerHint: 'Photos captured May 1967-October 1974',
    description: 'Photos captured May 1967-October 1974.',
  },
  {
    id: '1980s',
    label: '1980s (1981-1986)',
    pickerHint: 'Color infrared photos',
    description: 'Photos captured May 1981-August 1986. Color infrared imagery.',
  },
  {
    id: '1990s',
    label: '1990s (1990-2000)',
    pickerHint: 'Digital orthophoto quads',
    description: 'Digital orthophoto quads from aerial photos captured 1990-2000.',
  },
] as const

export type HistoricalImageryPeriod =
  (typeof HISTORICAL_IMAGERY_PERIODS)[number]['id']

export const DEFAULT_HISTORICAL_IMAGERY_PERIOD: HistoricalImageryPeriod =
  '1930s'

export function getHistoricalImageryPeriod(
  id: HistoricalImageryPeriod,
) {
  const period = HISTORICAL_IMAGERY_PERIODS.find(
    (candidate) => candidate.id === id,
  )
  if (!period) {
    throw new Error(`Unknown historical imagery period: ${id}`)
  }
  return period
}

export function getHistoricalImageryTileUrl(
  id: HistoricalImageryPeriod,
) {
  return `/api/historical-imagery?period=${id}&bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256%2C256&format=jpgpng&transparent=true&f=image`
}
