import type { DnrProperties, DnrSelection } from '../services/dnrLayers'

type Props = {
  selection: DnrSelection | null
  onClose: () => void
}

const FISHING_SPOT_FIELD_LABELS: Record<string, string> = {
  dnr_object_id: 'DNR feature ID',
  name: 'Name',
  type: 'Type',
  utm_x: 'UTM X',
  utm_y: 'UTM Y',
  latitude: 'Latitude',
  longitude: 'Longitude',
  county: 'County',
  water_area_id: 'Water area ID',
  fish_attractor_id: 'Fish attractor ID',
  admin_boundary_id: 'Admin boundary ID',
  edit_by: 'Edited by',
  edit_date: 'Last edited',
  recreation_asset_id: 'Recreation asset ID',
  state_park_id: 'State park ID',
  county_recreation_land_id: 'County recreation land ID',
  recreation_asset_type: 'Recreation asset type',
}

function valueText(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null
  return String(value)
}

function safeExternalUrl(value: string | number | null | undefined): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}

function fishingSpotFields(properties: DnrProperties): Array<[string, string]> {
  const fields: Array<[string, string]> = []
  for (const [key, value] of Object.entries(properties)) {
    const text =
      key === 'edit_date' && typeof value === 'number'
        ? new Date(value).toLocaleString()
        : valueText(value)
    if (text !== null) {
      fields.push([FISHING_SPOT_FIELD_LABELS[key] ?? key, text])
    }
  }
  return fields
}

export default function FeatureSheet({ selection, onClose }: Props) {
  if (!selection) return null

  const { layer, properties } = selection
  const fishingSpotTitle =
    layer === 'fishingSpots'
      ? [valueText(properties.type), valueText(properties.name)]
          .filter(Boolean)
          .join(' · ')
      : null
  const title =
    fishingSpotTitle ||
    valueText(properties.name) ||
    (layer === 'depths' ? valueText(properties.lake_name) : null) ||
    (layer === 'hunting'
      ? 'Public hunting area'
      : layer === 'trout'
        ? 'Trout stream'
        : layer === 'ramps'
          ? 'Boat ramp'
          : layer === 'fishingSpots'
            ? 'Fishing Atlas spot'
          : layer === 'parcels'
            ? 'Parcel'
            : layer === 'counties'
              ? 'County'
              : 'Lake depth contour')
  const detailUrl = safeExternalUrl(properties.regulations_url)
  const infoUrl = safeExternalUrl(properties.details_url)
  const parcelSourceVintage =
    layer === 'parcels' ? valueText(properties.source_vintage) : null
  const fields =
    layer === 'hunting'
      ? [
          ['County', valueText(properties.county)],
          [
            'Acres',
            typeof properties.acres === 'number'
              ? properties.acres.toLocaleString()
              : valueText(properties.acres),
          ],
          ['Managed by', valueText(properties.managing_entity)],
        ]
      : layer === 'trout'
        ? [
            ['Water type', valueText(properties.type)],
            ['Regulations', valueText(properties.regulations)],
          ]
        : layer === 'ramps'
          ? [
              ['County', valueText(properties.county)],
              ['Ramp type', valueText(properties.type)],
            ]
          : layer === 'fishingSpots'
            ? fishingSpotFields(properties)
            : layer === 'parcels'
              ? [
                  ['Owner name', valueText(properties.owner_name)],
                  ['Parcel ID', valueText(properties.parcel_id)],
                  [
                    'Acreage',
                    typeof properties.acres === 'number'
                      ? properties.acres.toLocaleString()
                      : valueText(properties.acres),
                  ],
                  ['County', valueText(properties.county)],
                ]
              : layer === 'counties'
                ? [['County', valueText(properties.county)]]
                : [
                    ['Lake', valueText(properties.lake_name)],
                    ['County', valueText(properties.county)],
                    [
                      'Contour depth',
                      `${valueText(properties.depth_ft) ?? 'Unknown'} ft`,
                    ],
                  ]

  return (
    <section className="feature-sheet" aria-label={`${title} details`}>
      <div className="sheet-grabber" aria-hidden="true" />
      <button
        className="sheet-close"
        type="button"
        onClick={onClose}
        aria-label="Close details"
      >
        ×
      </button>
      <span className={`feature-kicker feature-kicker-${layer}`}>
        {layer === 'hunting'
          ? 'Public hunting area'
          : layer === 'trout'
            ? 'Trout stream'
            : layer === 'ramps'
              ? 'Public boat ramp'
              : layer === 'fishingSpots'
                ? 'Iowa DNR Fishing Atlas'
                : layer === 'parcels'
                  ? 'Private property parcel'
                  : layer === 'counties'
                    ? 'County boundary'
                    : 'Iowa DNR bathymetry'}
      </span>
      <h2>{title}</h2>
      <dl className="feature-facts">
        {fields.map(([label, value]) =>
          value ? (
            <div className="feature-fact" key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ) : null,
        )}
      </dl>
      {(detailUrl || infoUrl) && (
        <div className="sheet-links">
          {detailUrl && (
            <a href={detailUrl} target="_blank" rel="noreferrer">
              Regulations
              <span aria-hidden="true">↗</span>
            </a>
          )}
          {infoUrl && infoUrl !== detailUrl && (
            <a href={infoUrl} target="_blank" rel="noreferrer">
              More information
              <span aria-hidden="true">↗</span>
            </a>
          )}
        </div>
      )}
      {layer === 'parcels' && (
        <>
          {parcelSourceVintage && (
            <p className="parcel-source-vintage">{parcelSourceVintage}</p>
          )}
          <p className="parcel-disclaimer">
            Boundary lines are approximate tax parcel data and are not a legal
            property survey. Verify current ownership and access with the county.
          </p>
        </>
      )}
      {layer === 'depths' && (
        <p className="parcel-source-vintage">
          Iowa DNR depth contours and shaded bands are available only for
          selected lakes. Bands show ranges between mapped contours, not a
          continuous depth survey.
        </p>
      )}
      <p className="coordinate-line">
        {selection.coordinates[1].toFixed(5)}° N,{' '}
        {Math.abs(selection.coordinates[0]).toFixed(5)}° W
      </p>
    </section>
  )
}
