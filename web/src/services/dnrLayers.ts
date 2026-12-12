export type DnrLayerId =
  | 'hunting'
  | 'trout'
  | 'ramps'
  | 'fishingSpots'
  | 'parcels'
  | 'counties'
  | 'depths'

export type DnrProperties = Record<string, string | number | null>

export type DnrSelection = {
  layer: DnrLayerId
  properties: DnrProperties
  coordinates: [number, number]
}

export const DNR_LAYERS: Array<{
  id: DnrLayerId
  label: string
  sourceId: string
  sourceUrl: string
  color: string
}> = [
  {
    id: 'hunting',
    label: 'Public hunting areas',
    sourceId: 'hunting-areas',
    sourceUrl: '/data/public-hunting-areas.geojson',
    color: '#b66b2b',
  },
  {
    id: 'trout',
    label: 'Trout streams',
    sourceId: 'trout-streams',
    sourceUrl: '/data/trout-streams.geojson',
    color: '#277a93',
  },
  {
    id: 'ramps',
    label: 'Boat ramps',
    sourceId: 'boat-ramps',
    sourceUrl: '/data/public-boat-ramps.geojson',
    color: '#427452',
  },
  {
    id: 'fishingSpots',
    label: 'Fishing Atlas spots',
    sourceId: 'fishing-atlas-spots',
    sourceUrl: '/data/fishing-atlas-spots.geojson',
    color: '#b5653b',
  },
  {
    id: 'parcels',
    label: 'Property Lines',
    sourceId: 'parcel-polygons',
    sourceUrl: '/data/parcels.geojson',
    color: '#f59e0b',
  },
  {
    id: 'counties',
    label: 'County lines',
    sourceId: 'iowa-counties',
    sourceUrl: '/data/iowa-counties.geojson',
    color: '#79786e',
  },
  {
    id: 'depths',
    label: 'Lake depth contours',
    sourceId: 'lake-bathymetry',
    sourceUrl: '/data/bathymetry-contours.geojson',
    color: '#29d7f2',
  },
]
