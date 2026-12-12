import { DNR_LAYERS, type DnrLayerId } from '../services/dnrLayers'

type Props = {
  visibleLayers: Record<DnrLayerId, boolean>
  onToggle: (layer: DnrLayerId) => void
}

export default function LayerPanel({ visibleLayers, onToggle }: Props) {
  return (
    <section className="layer-panel" aria-label="Map layers">
      <div className="panel-heading">
        <span className="eyebrow">Explore Iowa</span>
        <h1>Map layers</h1>
      </div>
      <div className="layer-list">
        {DNR_LAYERS.map((layer) => (
          <label className="layer-option" key={layer.id}>
            <span className={`layer-swatch layer-swatch-${layer.id}`} />
            <span className="layer-copy">
              <span className="layer-label">{layer.label}</span>
              {layer.id === 'parcels' && (
                <span className="layer-hint">Only loads at zoom 13+</span>
              )}
              {layer.id === 'counties' && (
                <span className="layer-hint">U.S. Census TIGERweb</span>
              )}
              {layer.id === 'fishingSpots' && (
                <span className="layer-hint">
                  Zoom 12+ · fish attractors, access, cleaning &amp; parking
                </span>
              )}
              {layer.id === 'depths' && (
                <span className="layer-hint">Selected lakes · 10 ft contours emphasized</span>
              )}
            </span>
            <input
              type="checkbox"
              checked={visibleLayers[layer.id]}
              onChange={() => onToggle(layer.id)}
              aria-label={`Show ${layer.label}`}
            />
          </label>
        ))}
      </div>
      <p className="data-note">
        County parcels load in the current map area at zoom 13+. Coverage
        includes historical 2017 data where current county data was unavailable;
        check each parcel's source and verify ownership and access with the county.
      </p>
    </section>
  )
}
