import { useEffect, useRef } from 'react'
import {
  addProtocol,
  GeoJSONSource,
  Map as MapLibreMap,
  type RasterTileSource,
  type Map as MapLibreMapType,
  type MapMouseEvent,
  type StyleSpecification,
} from 'maplibre-gl'
import type { FeatureCollection, Geometry } from 'geojson'
import { Protocol } from 'pmtiles'
import {
  DNR_LAYERS,
  type DnrLayerId,
  type DnrProperties,
  type DnrSelection,
} from '../services/dnrLayers'
import {
  getHistoricalImageryTileUrl,
  type HistoricalImageryPeriod,
} from '../services/historicalImagery'
import { getRecentImageryTileUrl } from '../services/recentImagery'
import 'maplibre-gl/dist/maplibre-gl.css'

const protocol = new Protocol()
addProtocol('pmtiles', protocol.tile)

const TOPO_STYLE = 'https://tiles.openfreemap.org/styles/liberty'
const SATELLITE_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    imagery: {
      type: 'raster',
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      attribution:
        'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    },
  },
  layers: [{ id: 'imagery', type: 'raster', source: 'imagery' }],
}

const HISTORICAL_IMAGERY_SOURCE_ID = 'historical-imagery'
const HISTORICAL_IMAGERY_LAYER_ID = 'historical-imagery-layer'
const HISTORICAL_IMAGERY_ATTRIBUTION =
  'Iowa State University GIS Support & Research Facility and contributing data providers'
const RECENT_IMAGERY_SOURCE_ID = 'recent-satellite-imagery'
const RECENT_IMAGERY_LAYER_ID = 'recent-satellite-imagery-layer'
const RECENT_IMAGERY_ATTRIBUTION =
  'Landsat © USGS/NASA; Sentinel-2 © ESA/Copernicus; processed by Microsoft Planetary Computer'
const RECENT_IMAGERY_TILE_UPDATE_DELAY_MS = 300

function createHistoricalImageryStyle(
  period: HistoricalImageryPeriod,
): StyleSpecification {
  return {
    version: 8,
    sources: {
      [HISTORICAL_IMAGERY_SOURCE_ID]: {
        type: 'raster',
        tiles: [getHistoricalImageryTileUrl(period)],
        tileSize: 256,
        attribution: HISTORICAL_IMAGERY_ATTRIBUTION,
      },
    },
    layers: [
      {
        id: HISTORICAL_IMAGERY_LAYER_ID,
        type: 'raster',
        source: HISTORICAL_IMAGERY_SOURCE_ID,
      },
    ],
  }
}

function createRecentImageryStyle(date: string): StyleSpecification {
  return {
    version: 8,
    sources: {
      imagery: {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        attribution:
          'Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
      },
      [RECENT_IMAGERY_SOURCE_ID]: {
        type: 'raster',
        tiles: [getRecentImageryTileUrl(date)],
        tileSize: 256,
        minzoom: 9,
        maxzoom: 18,
        attribution: RECENT_IMAGERY_ATTRIBUTION,
      },
    },
    layers: [
      { id: 'imagery', type: 'raster', source: 'imagery' },
      {
        id: RECENT_IMAGERY_LAYER_ID,
        type: 'raster',
        source: RECENT_IMAGERY_SOURCE_ID,
        minzoom: 9,
      },
    ],
  }
}

const FILL_LAYER_ID = 'hunting-fill'
const OUTLINE_LAYER_ID = 'hunting-outline'
const TROUT_LAYER_ID = 'trout-lines'
const TROUT_HIT_LAYER_ID = 'trout-lines-hit'
const RAMPS_LAYER_ID = 'boat-ramp-points'
const FISHING_SPOTS_HIT_LAYER_ID = 'fishing-atlas-spots-hit'
const FISHING_SPOTS_LAYER_ID = 'fishing-atlas-spots-points'
const COUNTY_CASE_LAYER_ID = 'county-lines-case'
const COUNTY_LINES_LAYER_ID = 'county-lines'
const DEPTHS_LINE_LAYER_ID = 'bathymetry-contours-line'
const DEPTHS_INDEX_LAYER_ID = 'bathymetry-contours-index'
const DEPTHS_HIT_LAYER_ID = 'bathymetry-contours-hit'
const DEPTHS_LABEL_LAYER_ID = 'bathymetry-contours-label'
const PARCEL_FILL_LAYER_ID = 'parcel-fill'
const PARCEL_OUTLINE_LAYER_ID = 'parcel-outline'
const PARCEL_MIN_ZOOM = 13
const PARCELS_USE_PMTILES = import.meta.env.VITE_PARCELS_FORMAT === 'pmtiles'
const PARCELS_VECTOR_LAYER = 'parcels'
const PARCELS_INDEX_URL = '/data/parcels/index.json'
const PARCELS_FALLBACK_URL = '/data/parcels.geojson'
const PARCEL_CACHE_LIMIT = 3
const EMPTY_PARCEL_COLLECTION: ParcelFeatureCollection = {
  type: 'FeatureCollection',
  features: [],
}

type ParcelProperties = Record<string, string | number | null>
type ParcelFeatureCollection = FeatureCollection<Geometry, ParcelProperties>
type ParcelCountyIndexEntry = {
  county: string
  file: string
  bounds: [number, number, number, number]
  feature_count: number
}

const LAYER_IDS: Record<DnrLayerId, string[]> = {
  hunting: [FILL_LAYER_ID, OUTLINE_LAYER_ID],
  trout: [TROUT_LAYER_ID, TROUT_HIT_LAYER_ID],
  ramps: [RAMPS_LAYER_ID],
  fishingSpots: [FISHING_SPOTS_HIT_LAYER_ID, FISHING_SPOTS_LAYER_ID],
  parcels: [PARCEL_FILL_LAYER_ID, PARCEL_OUTLINE_LAYER_ID],
  counties: [COUNTY_CASE_LAYER_ID, COUNTY_LINES_LAYER_ID],
  depths: [
    DEPTHS_LINE_LAYER_ID,
    DEPTHS_INDEX_LAYER_ID,
    DEPTHS_HIT_LAYER_ID,
    DEPTHS_LABEL_LAYER_ID,
  ],
}

export type Basemap = 'topo' | 'satellite' | 'history' | 'recent'

type Props = {
  basemap: Basemap
  historicalPeriod: HistoricalImageryPeriod
  recentImageryDate: string | null
  visibleLayers: Record<DnrLayerId, boolean>
  onSelect: (selection: DnrSelection | null) => void
  onReady: (map: MapLibreMapType) => void
  onError: (message: string) => void
}

const FISHING_SPOT_ICONS = [
  { type: 'Fish Attractor', id: 'fishing-spot-fish', color: '#b5653b' },
  { type: 'Fish Cleaning Station', id: 'fishing-spot-cleaning', color: '#8065a6' },
  { type: 'Fishing Access', id: 'fishing-spot-access', color: '#287f78' },
  { type: 'Parking', id: 'fishing-spot-parking', color: '#586b78' },
] as const

function createFishingSpotIcon(
  icon: (typeof FISHING_SPOT_ICONS)[number],
): ImageData {
  const size = 48
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Unable to create Fishing Atlas map icons.')

  context.beginPath()
  context.arc(size / 2, size / 2, 21, 0, Math.PI * 2)
  context.fillStyle = icon.color
  context.fill()
  context.lineWidth = 3
  context.strokeStyle = '#fffdf8'
  context.stroke()
  context.lineCap = 'round'
  context.lineJoin = 'round'

  if (icon.type === 'Fish Attractor') {
    context.fillStyle = '#fffdf8'
    context.beginPath()
    context.ellipse(25, 24, 11, 7, 0, 0, Math.PI * 2)
    context.fill()
    context.beginPath()
    context.moveTo(15, 24)
    context.lineTo(7, 18)
    context.lineTo(7, 30)
    context.closePath()
    context.fill()
    context.beginPath()
    context.moveTo(23, 18)
    context.lineTo(28, 12)
    context.lineTo(31, 19)
    context.fill()
    context.fillStyle = icon.color
    context.beginPath()
    context.arc(31, 22, 1.5, 0, Math.PI * 2)
    context.fill()
  } else if (icon.type === 'Fish Cleaning Station') {
    context.strokeStyle = '#fffdf8'
    context.lineWidth = 3
    context.beginPath()
    context.moveTo(16, 33)
    context.lineTo(31, 15)
    context.lineTo(35, 18)
    context.lineTo(20, 36)
    context.stroke()
    context.beginPath()
    context.moveTo(14, 14)
    context.lineTo(14, 28)
    context.moveTo(10, 14)
    context.lineTo(10, 21)
    context.moveTo(18, 14)
    context.lineTo(18, 21)
    context.moveTo(10, 21)
    context.quadraticCurveTo(14, 26, 18, 21)
    context.moveTo(14, 26)
    context.lineTo(14, 34)
    context.stroke()
  } else if (icon.type === 'Fishing Access') {
    context.strokeStyle = '#fffdf8'
    context.lineWidth = 3
    context.beginPath()
    context.arc(19, 17, 4, 0, Math.PI * 2)
    context.moveTo(19, 22)
    context.lineTo(19, 32)
    context.lineTo(13, 37)
    context.moveTo(19, 30)
    context.lineTo(26, 35)
    context.moveTo(19, 25)
    context.lineTo(26, 22)
    context.lineTo(32, 11)
    context.quadraticCurveTo(36, 8, 36, 13)
    context.moveTo(31, 32)
    context.quadraticCurveTo(35, 29, 39, 32)
    context.moveTo(30, 37)
    context.quadraticCurveTo(35, 34, 40, 37)
    context.stroke()
  } else {
    context.fillStyle = '#fffdf8'
    context.font = 'bold 25px Arial, sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText('P', 24, 25)
  }

  return context.getImageData(0, 0, size, size)
}

function addFishingSpotIcons(map: MapLibreMapType) {
  for (const icon of FISHING_SPOT_ICONS) {
    if (!map.hasImage(icon.id)) {
      map.addImage(icon.id, createFishingSpotIcon(icon), { pixelRatio: 2 })
    }
  }
}

function syncParcelLayer(map: MapLibreMapType, enabled: boolean) {
  const shouldLoad = enabled && map.getZoom() >= PARCEL_MIN_ZOOM
  if (!shouldLoad) {
    for (const layerId of [PARCEL_OUTLINE_LAYER_ID, PARCEL_FILL_LAYER_ID]) {
      if (map.getLayer(layerId)) map.removeLayer(layerId)
    }
    if (map.getSource('parcel-polygons')) map.removeSource('parcel-polygons')
    return
  }

  if (!map.getSource('parcel-polygons')) {
    map.addSource(
      'parcel-polygons',
      PARCELS_USE_PMTILES
        ? {
            type: 'vector',
            url: 'pmtiles:///data/parcels.pmtiles',
          }
        : {
            type: 'geojson',
            data: EMPTY_PARCEL_COLLECTION,
            maxzoom: PARCEL_MIN_ZOOM,
          },
    )
  }
  if (!map.getLayer(PARCEL_FILL_LAYER_ID)) {
    map.addLayer({
      id: PARCEL_FILL_LAYER_ID,
      type: 'fill',
      source: 'parcel-polygons',
      ...(PARCELS_USE_PMTILES
        ? { 'source-layer': PARCELS_VECTOR_LAYER }
        : {}),
      minzoom: PARCEL_MIN_ZOOM,
      paint: {
        'fill-color': '#f59e0b',
        'fill-opacity': 0.02,
      },
    })
  }
  if (!map.getLayer(PARCEL_OUTLINE_LAYER_ID)) {
    map.addLayer({
      id: PARCEL_OUTLINE_LAYER_ID,
      type: 'line',
      source: 'parcel-polygons',
      ...(PARCELS_USE_PMTILES
        ? { 'source-layer': PARCELS_VECTOR_LAYER }
        : {}),
      minzoom: PARCEL_MIN_ZOOM,
      paint: {
        'line-color': '#f59e0b',
        'line-width': ['interpolate', ['linear'], ['zoom'], 13, 1, 17, 1.8],
        'line-opacity': 0.95,
      },
    })
  }
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null
}

function parseParcelCollection(value: unknown, url: string): ParcelFeatureCollection {
  const record = recordValue(value)
  if (
    !record ||
    record.type !== 'FeatureCollection' ||
    !Array.isArray(record.features)
  ) {
    throw new Error(`Parcel data from ${url} is not a GeoJSON FeatureCollection.`)
  }
  return value as ParcelFeatureCollection
}

function parseParcelIndex(value: unknown): ParcelCountyIndexEntry[] {
  const record = recordValue(value)
  if (!record || !Array.isArray(record.counties)) {
    throw new Error('Parcel county index is malformed.')
  }

  return record.counties.map((entry: unknown) => {
    const county = recordValue(entry)
    if (
      !county ||
      typeof county.county !== 'string' ||
      typeof county.file !== 'string' ||
      !county.file.startsWith('/data/parcels/') ||
      !county.file.endsWith('.geojson') ||
      !Array.isArray(county.bounds) ||
      county.bounds.length !== 4 ||
      !county.bounds.every(
        (coordinate: unknown) =>
          typeof coordinate === 'number' && Number.isFinite(coordinate),
      ) ||
      typeof county.feature_count !== 'number'
    ) {
      throw new Error('Parcel county index contains an invalid entry.')
    }

    return {
      county: county.county,
      file: county.file,
      bounds: county.bounds as [number, number, number, number],
      feature_count: county.feature_count,
    }
  })
}

function boundsIntersect(
  bounds: [number, number, number, number],
  mapBounds: ReturnType<MapLibreMapType['getBounds']>,
) {
  return (
    bounds[0] <= mapBounds.getEast() &&
    bounds[2] >= mapBounds.getWest() &&
    bounds[1] <= mapBounds.getNorth() &&
    bounds[3] >= mapBounds.getSouth()
  )
}

let parcelIndexPromise: Promise<ParcelCountyIndexEntry[] | null> | null = null
const parcelDataCache = new Map<string, ParcelFeatureCollection>()
const parcelRequests = new Map<string, Promise<ParcelFeatureCollection>>()

async function fetchParcelIndex(): Promise<ParcelCountyIndexEntry[] | null> {
  const response = await fetch(PARCELS_INDEX_URL)
  if (response.status === 404) return null
  if (!response.ok) {
    throw new Error(`Parcel index request failed (${response.status}).`)
  }
  return parseParcelIndex(await response.json())
}

function getParcelIndex() {
  if (!parcelIndexPromise) {
    parcelIndexPromise = fetchParcelIndex().catch((error: unknown) => {
      parcelIndexPromise = null
      throw error
    })
  }
  return parcelIndexPromise
}

async function fetchParcelFile(url: string): Promise<ParcelFeatureCollection> {
  const cached = parcelDataCache.get(url)
  if (cached) {
    parcelDataCache.delete(url)
    parcelDataCache.set(url, cached)
    return cached
  }

  const pending = parcelRequests.get(url)
  if (pending) return pending

  const request = fetch(url).then(async (response) => {
    if (!response.ok) {
      throw new Error(`Parcel data request failed (${response.status}): ${url}`)
    }
    return parseParcelCollection(await response.json(), url)
  })
  parcelRequests.set(url, request)
  try {
    const collection = await request
    parcelDataCache.set(url, collection)
    while (parcelDataCache.size > PARCEL_CACHE_LIMIT) {
      const oldest = parcelDataCache.keys().next().value
      if (oldest === undefined) break
      parcelDataCache.delete(oldest)
    }
    return collection
  } finally {
    parcelRequests.delete(url)
  }
}

async function fetchVisibleParcelData(
  bounds: ReturnType<MapLibreMapType['getBounds']>,
): Promise<ParcelFeatureCollection> {
  const index = await getParcelIndex()
  if (!index) return fetchParcelFile(PARCELS_FALLBACK_URL)

  const counties = index.filter((entry) => boundsIntersect(entry.bounds, bounds))
  const collections = await Promise.all(
    counties.map((entry) => fetchParcelFile(entry.file)),
  )
  return {
    type: 'FeatureCollection',
    features: collections.flatMap((collection) => collection.features),
  }
}

export default function MapCanvas({
  basemap,
  historicalPeriod,
  recentImageryDate,
  visibleLayers,
  onSelect,
  onReady,
  onError,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMapType | null>(null)
  const updateParcelsRef = useRef<() => void>(() => {})
  const hasRecentImageryDate = recentImageryDate !== null
  const latestRef = useRef({
    basemap,
    historicalPeriod,
    recentImageryDate,
    visibleLayers,
    onSelect,
    onReady,
    onError,
  })

  useEffect(() => {
    latestRef.current = {
      basemap,
      historicalPeriod,
      recentImageryDate,
      visibleLayers,
      onSelect,
      onReady,
      onError,
    }
  }, [
    basemap,
    historicalPeriod,
    recentImageryDate,
    visibleLayers,
    onSelect,
    onReady,
    onError,
  ])

  useEffect(() => {
    if (!containerRef.current) return

    const map = new MapLibreMap({
      container: containerRef.current,
      style: TOPO_STYLE,
      center: [-93.45, 42],
      zoom: 5.35,
      minZoom: 5,
      maxZoom: 18,
    })
    mapRef.current = map

    let parcelLoadGeneration = 0
    const updateParcelLayers = () => {
      const generation = ++parcelLoadGeneration
      const enabled = latestRef.current.visibleLayers.parcels
      if (!map.isStyleLoaded()) return

      syncParcelLayer(map, enabled)
      if (PARCELS_USE_PMTILES || !enabled || map.getZoom() < PARCEL_MIN_ZOOM) {
        return
      }

      void fetchVisibleParcelData(map.getBounds())
        .then((collection) => {
          if (generation !== parcelLoadGeneration) return
          const source = map.getSource('parcel-polygons')
          if (!source) throw new Error('Parcel map source disappeared before data loaded.')
          if (!(source instanceof GeoJSONSource)) {
            throw new Error('Parcel GeoJSON source is unavailable.')
          }
          source.setData(collection)
        })
        .catch((error: unknown) => {
          if (generation !== parcelLoadGeneration) return
          const message =
            error instanceof Error ? error.message : String(error)
          latestRef.current.onError(`Unable to load parcel data: ${message}`)
        })
    }
    updateParcelsRef.current = updateParcelLayers

    const addDataLayers = () => {
      const current = latestRef.current
      if (current.basemap === 'history') {
        const source = map.getSource<RasterTileSource>(
          HISTORICAL_IMAGERY_SOURCE_ID,
        )
        source?.setTiles([
          getHistoricalImageryTileUrl(current.historicalPeriod),
        ])
      }
      if (current.basemap === 'recent' && current.recentImageryDate) {
        const source = map.getSource<RasterTileSource>(
          RECENT_IMAGERY_SOURCE_ID,
        )
        source?.setTiles([
          getRecentImageryTileUrl(current.recentImageryDate),
        ])
      }
      const addGeoJsonSource = (
        sourceId: string,
        sourceUrl: string,
      ) => {
        if (!map.getSource(sourceId)) {
          map.addSource(sourceId, {
            type: 'geojson',
            data: sourceUrl,
          })
        }
      }

      for (const layer of DNR_LAYERS) {
        if (layer.id === 'parcels') continue
        addGeoJsonSource(layer.sourceId, layer.sourceUrl)
      }
      addFishingSpotIcons(map)

      if (!map.getLayer(FILL_LAYER_ID)) {
        map.addLayer({
          id: FILL_LAYER_ID,
          type: 'fill',
          source: 'hunting-areas',
          paint: {
            'fill-color': '#c47a34',
            'fill-opacity': 0.18,
          },
        })
      }
      if (!map.getLayer(OUTLINE_LAYER_ID)) {
        map.addLayer({
          id: OUTLINE_LAYER_ID,
          type: 'line',
          source: 'hunting-areas',
          paint: {
            'line-color': '#a55e25',
            'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.8, 12, 2],
            'line-opacity': 0.9,
          },
        })
      }
      if (!map.getLayer(TROUT_LAYER_ID)) {
        map.addLayer({
          id: TROUT_LAYER_ID,
          type: 'line',
          source: 'trout-streams',
          paint: {
            'line-color': [
              'match',
              ['get', 'type'],
              'Catchable Trout Waters',
              '#197fa0',
              'Restrictive Regulation Stream',
              '#d18b36',
              'Fingerling Stocked or Natural Reproduction',
              '#7252a3',
              '#197fa0',
            ],
            'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.4, 12, 3.2],
            'line-opacity': 0.95,
          },
        })
      }
      if (!map.getLayer(TROUT_HIT_LAYER_ID)) {
        map.addLayer({
          id: TROUT_HIT_LAYER_ID,
          type: 'line',
          source: 'trout-streams',
          paint: {
            'line-color': '#000000',
            'line-width': 14,
            'line-opacity': 0.01,
          },
        })
      }
      if (!map.getLayer(RAMPS_LAYER_ID)) {
        map.addLayer({
          id: RAMPS_LAYER_ID,
          type: 'circle',
          source: 'boat-ramps',
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3.5, 12, 6],
            'circle-color': '#427452',
            'circle-stroke-color': '#fffdf8',
            'circle-stroke-width': 1.5,
          },
        })
      }
      if (!map.getLayer(COUNTY_CASE_LAYER_ID)) {
        map.addLayer(
          {
            id: COUNTY_CASE_LAYER_ID,
            type: 'line',
            source: 'iowa-counties',
            paint: {
              'line-color': '#171a18',
              'line-width': ['interpolate', ['linear'], ['zoom'], 5, 3.2, 12, 4.8],
              'line-opacity': 0.95,
            },
          },
          FILL_LAYER_ID,
        )
      }
      if (!map.getLayer(COUNTY_LINES_LAYER_ID)) {
        map.addLayer(
          {
            id: COUNTY_LINES_LAYER_ID,
            type: 'line',
            source: 'iowa-counties',
            paint: {
              'line-color': '#ffe066',
              'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.4, 12, 2],
              'line-opacity': 1,
            },
            layout: {
              visibility: current.visibleLayers.counties ? 'visible' : 'none',
            },
          },
          FILL_LAYER_ID,
        )
      }
      map.setLayoutProperty(
        COUNTY_CASE_LAYER_ID,
        'visibility',
        current.visibleLayers.counties ? 'visible' : 'none',
      )
      if (!map.getLayer(DEPTHS_LINE_LAYER_ID)) {
        map.addLayer({
          id: DEPTHS_LINE_LAYER_ID,
          type: 'line',
          source: 'lake-bathymetry',
          minzoom: 9,
          filter: ['!=', ['%', ['get', 'depth_ft'], 10], 0],
          paint: {
            'line-color': '#17394d',
            'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.65, 15, 1],
            'line-opacity': 0.82,
          },
        })
      }
      if (!map.getLayer(DEPTHS_INDEX_LAYER_ID)) {
        map.addLayer({
          id: DEPTHS_INDEX_LAYER_ID,
          type: 'line',
          source: 'lake-bathymetry',
          minzoom: 9,
          filter: ['==', ['%', ['get', 'depth_ft'], 10], 0],
          paint: {
            'line-color': '#102f43',
            'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.9, 15, 1.3],
            'line-opacity': 0.92,
          },
        })
      }
      if (!map.getLayer(DEPTHS_HIT_LAYER_ID)) {
        map.addLayer({
          id: DEPTHS_HIT_LAYER_ID,
          type: 'line',
          source: 'lake-bathymetry',
          minzoom: 9,
          paint: {
            'line-color': '#000000',
            'line-width': 12,
            'line-opacity': 0.01,
          },
        })
      }
      if (!map.getLayer(DEPTHS_LABEL_LAYER_ID)) {
        map.addLayer({
          id: DEPTHS_LABEL_LAYER_ID,
          type: 'symbol',
          source: 'lake-bathymetry',
          minzoom: 12,
          layout: {
            'symbol-placement': 'line-center',
            'text-field': [
              'concat',
              ['to-string', ['get', 'depth_ft']],
              ' ft',
            ],
            'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10, 16, 12],
            'text-allow-overlap': false,
          },
          paint: {
            'text-color': '#f7fbfd',
            'text-halo-color': '#17394d',
            'text-halo-width': 1.6,
          },
        })
      }
      if (!map.getLayer(FISHING_SPOTS_HIT_LAYER_ID)) {
        map.addLayer({
          id: FISHING_SPOTS_HIT_LAYER_ID,
          type: 'circle',
          source: 'fishing-atlas-spots',
          minzoom: 12,
          paint: {
            'circle-radius': 14,
            'circle-color': '#000000',
            'circle-opacity': 0.01,
          },
        })
      }
      if (!map.getLayer(FISHING_SPOTS_LAYER_ID)) {
        map.addLayer({
          id: FISHING_SPOTS_LAYER_ID,
          type: 'symbol',
          source: 'fishing-atlas-spots',
          minzoom: 12,
          layout: {
            'icon-image': [
              'match',
              ['get', 'type'],
              'Fish Attractor',
              'fishing-spot-fish',
              'Fish Cleaning Station',
              'fishing-spot-cleaning',
              'Fishing Access',
              'fishing-spot-access',
              'Parking',
              'fishing-spot-parking',
              'fishing-spot-fish',
            ],
            'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.7, 16, 1],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            'icon-anchor': 'center',
          },
        })
      }

      for (const layer of DNR_LAYERS) {
        if (layer.id === 'parcels') continue
        for (const mapLayerId of LAYER_IDS[layer.id]) {
          if (map.getLayer(mapLayerId)) {
            map.setLayoutProperty(
              mapLayerId,
              'visibility',
              current.visibleLayers[layer.id] ? 'visible' : 'none',
            )
          }
        }
      }
      syncParcelLayer(map, current.visibleLayers.parcels)
      updateParcelLayers()
      current.onReady(map)
    }

    const handleClick = (event: MapMouseEvent) => {
      const availableLayers = [
        FILL_LAYER_ID,
        TROUT_HIT_LAYER_ID,
        TROUT_LAYER_ID,
        RAMPS_LAYER_ID,
        FISHING_SPOTS_LAYER_ID,
        FISHING_SPOTS_HIT_LAYER_ID,
        COUNTY_CASE_LAYER_ID,
        COUNTY_LINES_LAYER_ID,
        DEPTHS_LINE_LAYER_ID,
        DEPTHS_INDEX_LAYER_ID,
        DEPTHS_HIT_LAYER_ID,
        DEPTHS_LABEL_LAYER_ID,
        PARCEL_FILL_LAYER_ID,
        PARCEL_OUTLINE_LAYER_ID,
      ].filter((id) => map.getLayer(id))
      const features = map.queryRenderedFeatures(event.point, {
        layers: availableLayers,
      })
      const feature = features[0]
      if (!feature) {
        latestRef.current.onSelect(null)
        return
      }

      const layer: DnrLayerId =
        feature.layer.id === FILL_LAYER_ID
          ? 'hunting'
          : feature.layer.id === TROUT_LAYER_ID ||
              feature.layer.id === TROUT_HIT_LAYER_ID
            ? 'trout'
            : feature.layer.id === FISHING_SPOTS_LAYER_ID
              ? 'fishingSpots'
              : feature.layer.id === FISHING_SPOTS_HIT_LAYER_ID
                ? 'fishingSpots'
                : feature.layer.id === COUNTY_LINES_LAYER_ID
                  ? 'counties'
                  : feature.layer.id === DEPTHS_LINE_LAYER_ID ||
                      feature.layer.id === DEPTHS_INDEX_LAYER_ID ||
                      feature.layer.id === DEPTHS_HIT_LAYER_ID ||
                      feature.layer.id === DEPTHS_LABEL_LAYER_ID
                    ? 'depths'
                    : feature.layer.id === PARCEL_FILL_LAYER_ID ||
                        feature.layer.id === PARCEL_OUTLINE_LAYER_ID
                      ? 'parcels'
                      : 'ramps'
      const properties = (feature.properties ?? {}) as DnrProperties
      const coordinates = map.unproject(event.point).toArray() as [number, number]
      latestRef.current.onSelect({
        layer,
        properties,
        coordinates,
      })
    }

    const handleMouseMove = (event: MapMouseEvent) => {
      const availableLayers = [
        FILL_LAYER_ID,
        TROUT_HIT_LAYER_ID,
        TROUT_LAYER_ID,
        RAMPS_LAYER_ID,
        FISHING_SPOTS_LAYER_ID,
        FISHING_SPOTS_HIT_LAYER_ID,
        COUNTY_CASE_LAYER_ID,
        COUNTY_LINES_LAYER_ID,
        DEPTHS_LINE_LAYER_ID,
        DEPTHS_INDEX_LAYER_ID,
        DEPTHS_HIT_LAYER_ID,
        DEPTHS_LABEL_LAYER_ID,
        PARCEL_FILL_LAYER_ID,
        PARCEL_OUTLINE_LAYER_ID,
      ].filter((id) => map.getLayer(id))
      const hasFeature =
        availableLayers.length > 0 &&
        map.queryRenderedFeatures(event.point, { layers: availableLayers }).length > 0
      map.getCanvas().style.cursor = hasFeature ? 'pointer' : ''
    }

    map.on('style.load', addDataLayers)
    map.on('zoomend', updateParcelLayers)
    map.on('moveend', updateParcelLayers)
    map.on('click', handleClick)
    map.on('mousemove', handleMouseMove)
    map.on('error', (event) => {
      const message = event.error?.message
      if (message) latestRef.current.onError(message)
    })

    return () => {
      parcelLoadGeneration += 1
      updateParcelsRef.current = () => {}
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const style =
      basemap === 'topo'
        ? TOPO_STYLE
        : basemap === 'satellite'
          ? SATELLITE_STYLE
          : basemap === 'history'
            ? createHistoricalImageryStyle(
                latestRef.current.historicalPeriod,
              )
            : hasRecentImageryDate && latestRef.current.recentImageryDate
              ? createRecentImageryStyle(
                  latestRef.current.recentImageryDate,
                )
              : SATELLITE_STYLE
    map.setStyle(style)
  }, [basemap, hasRecentImageryDate])

  useEffect(() => {
    const map = mapRef.current
    if (!map || basemap !== 'history') return
    const source = map.getSource<RasterTileSource>(
      HISTORICAL_IMAGERY_SOURCE_ID,
    )
    source?.setTiles([getHistoricalImageryTileUrl(historicalPeriod)])
  }, [basemap, historicalPeriod])

  useEffect(() => {
    const map = mapRef.current
    if (!map || basemap !== 'recent' || !recentImageryDate) return

    const updateRecentTiles = () => {
      if (
        latestRef.current.basemap !== 'recent' ||
        !latestRef.current.recentImageryDate
      ) {
        return
      }
      const source = map.getSource<RasterTileSource>(
        RECENT_IMAGERY_SOURCE_ID,
      )
      source?.setTiles([
        getRecentImageryTileUrl(latestRef.current.recentImageryDate),
      ])
    }

    const timeoutId = window.setTimeout(() => {
      if (map.getSource(RECENT_IMAGERY_SOURCE_ID)) {
        updateRecentTiles()
      } else {
        map.once('style.load', updateRecentTiles)
      }
    }, RECENT_IMAGERY_TILE_UPDATE_DELAY_MS)

    return () => {
      window.clearTimeout(timeoutId)
      map.off('style.load', updateRecentTiles)
    }
  }, [basemap, recentImageryDate])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    for (const layer of DNR_LAYERS) {
      if (layer.id === 'parcels') continue
      for (const mapLayerId of LAYER_IDS[layer.id]) {
        if (map.getLayer(mapLayerId)) {
          map.setLayoutProperty(
            mapLayerId,
            'visibility',
            visibleLayers[layer.id] ? 'visible' : 'none',
          )
        }
      }
    }
    updateParcelsRef.current()
  }, [visibleLayers])

  return <div ref={containerRef} className="map-canvas" aria-label="Map of Iowa" />
}
