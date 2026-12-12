import type { Map as MapLibreMap } from 'maplibre-gl'

type Props = {
  map: MapLibreMap | null
  onLocate: () => void
}

export default function MapControls({ map, onLocate }: Props) {
  return (
    <div className="map-controls" aria-label="Map controls">
      <button
        type="button"
        className="map-control"
        aria-label="Zoom in"
        onClick={() => map?.zoomIn({ duration: 250 })}
      >
        +
      </button>
      <button
        type="button"
        className="map-control"
        aria-label="Zoom out"
        onClick={() => map?.zoomOut({ duration: 250 })}
      >
        −
      </button>
      <span className="control-divider" />
      <button
        type="button"
        className="map-control compass-control"
        aria-label="Reset map north"
        onClick={() => map?.resetNorth({ duration: 300 })}
      >
        ↑
      </button>
      <button
        type="button"
        className="map-control locate-control"
        aria-label="Locate me"
        onClick={onLocate}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="7" />
          <circle cx="12" cy="12" r="2" />
          <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
        </svg>
      </button>
    </div>
  )
}
