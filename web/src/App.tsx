import { useRef, useState } from 'react'
import {
  Marker,
  type Map as MapLibreMapType,
  type Marker as MarkerType,
} from 'maplibre-gl'
import FeatureSheet from './components/FeatureSheet'
import HistoricalPeriodPicker from './components/HistoricalPeriodPicker'
import LayerPanel from './components/LayerPanel'
import MapCanvas, { type Basemap } from './components/MapCanvas'
import MapControls from './components/MapControls'
import RecentImageryTimeline from './components/RecentImageryTimeline'
import type { DnrLayerId, DnrSelection } from './services/dnrLayers'
import {
  DEFAULT_HISTORICAL_IMAGERY_PERIOD,
  type HistoricalImageryPeriod,
} from './services/historicalImagery'
import {
  fetchRecentImageryDates,
  type RecentImageryCatalog,
} from './services/recentImagery'
import './App.css'

const INITIAL_LAYERS: Record<DnrLayerId, boolean> = {
  hunting: true,
  trout: true,
  ramps: false,
  fishingSpots: false,
  parcels: false,
  counties: false,
  depths: false,
}

function App() {
  const [basemap, setBasemap] = useState<Basemap>('topo')
  const [historicalPeriod, setHistoricalPeriod] =
    useState<HistoricalImageryPeriod>(DEFAULT_HISTORICAL_IMAGERY_PERIOD)
  const [imageryArchiveMode, setImageryArchiveMode] = useState<
    'recent' | 'history'
  >('recent')
  const [recentImageryCatalog, setRecentImageryCatalog] =
    useState<RecentImageryCatalog | null>(null)
  const [recentImageryDate, setRecentImageryDate] = useState<string | null>(
    null,
  )
  const [recentImageryLoading, setRecentImageryLoading] = useState(false)
  const [recentImageryError, setRecentImageryError] = useState<string | null>(
    null,
  )
  const [visibleLayers, setVisibleLayers] = useState(INITIAL_LAYERS)
  const [selection, setSelection] = useState<DnrSelection | null>(null)
  const [map, setMap] = useState<MapLibreMapType | null>(null)
  const [notice, setNotice] = useState('')
  const markerRef = useRef<MarkerType | null>(null)
  const recentImageryRequestRef = useRef(false)

  const loadRecentImagery = () => {
    if (recentImageryCatalog || recentImageryRequestRef.current) return
    recentImageryRequestRef.current = true
    setRecentImageryLoading(true)
    setRecentImageryError(null)
    void fetchRecentImageryDates()
      .then((catalog) => {
        setRecentImageryCatalog(catalog)
        setRecentImageryDate(
          (currentDate) =>
            catalog.dates.find((entry) => entry.date === currentDate)?.date ??
            [...catalog.dates]
              .reverse()
              .find((entry) => entry.hasCenterCoverage)?.date ??
            catalog.dates[catalog.dates.length - 1]?.date ??
            null,
        )
      })
      .catch((error: unknown) => {
        setRecentImageryError(
          error instanceof Error
            ? error.message
            : 'Unable to load recent imagery dates.',
        )
      })
      .finally(() => {
        setRecentImageryLoading(false)
        recentImageryRequestRef.current = false
      })
  }

  const selectImageryArchiveMode = (mode: 'recent' | 'history') => {
    setImageryArchiveMode(mode)
    setBasemap(mode)
    if (mode === 'recent') {
      loadRecentImagery()
      if (map && map.getZoom() < 9) {
        map.flyTo({ zoom: 9, duration: 900 })
      }
    }
  }

  const toggleLayer = (layer: DnrLayerId) => {
    setVisibleLayers((current) => ({ ...current, [layer]: !current[layer] }))
  }

  const locateMe = () => {
    if (!navigator.geolocation) {
      setNotice('Location is not available in this browser.')
      return
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (!map) return
        const position: [number, number] = [coords.longitude, coords.latitude]
        markerRef.current?.remove()
        markerRef.current = new Marker({ color: '#267a70' })
          .setLngLat(position)
          .addTo(map)
        map.flyTo({ center: position, zoom: Math.max(map.getZoom(), 12), duration: 900 })
        setNotice('Showing your current location.')
      },
      (error) => {
        const message =
          error.code === error.PERMISSION_DENIED
            ? 'Allow location access in your browser to use Locate Me.'
            : error.code === error.TIMEOUT
              ? 'Location request timed out. Try again.'
              : 'Unable to get your location right now.'
        setNotice(message)
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    )
  }

  const isImageryArchiveActive =
    basemap === 'recent' || basemap === 'history'

  return (
    <main
      className={`app-shell${isImageryArchiveActive ? ' imagery-archive-active' : ''}`}
    >
      <MapCanvas
        basemap={basemap}
        historicalPeriod={historicalPeriod}
        recentImageryDate={recentImageryDate}
        visibleLayers={visibleLayers}
        onSelect={setSelection}
        onReady={setMap}
        onError={(message) => setNotice(`Map error: ${message}`)}
      />

      <header className="topbar">
        <a className="brand" href="/" aria-label="OpenAcre home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32">
              <path d="M5 24 16 6l11 18H5Z" />
              <path d="M11 24 16 15l5 9" />
            </svg>
          </span>
          <span className="brand-copy">
            <strong>openacre</strong>
            <small>OUTDOORS, OPEN TO ALL</small>
          </span>
        </a>
        <div className="map-style-controls">
          <div className="basemap-switch" role="group" aria-label="Basemap">
            <button
              type="button"
              className={basemap === 'topo' ? 'selected' : ''}
              aria-pressed={basemap === 'topo'}
              onClick={() => setBasemap('topo')}
            >
              Topo
            </button>
            <button
              type="button"
              className={basemap === 'satellite' ? 'selected' : ''}
              aria-pressed={basemap === 'satellite'}
              onClick={() => setBasemap('satellite')}
            >
              Satellite
            </button>
            <button
              type="button"
              className={isImageryArchiveActive ? 'selected' : ''}
              aria-pressed={isImageryArchiveActive}
              onClick={() => {
                if (isImageryArchiveActive) {
                  setBasemap('satellite')
                } else {
                  selectImageryArchiveMode(imageryArchiveMode)
                }
              }}
            >
              Archive
            </button>
          </div>
          {isImageryArchiveActive && (
            <div className="imagery-control-panel">
              <div
                className="imagery-mode-switch"
                role="group"
                aria-label="Archive imagery type"
              >
                <button
                  type="button"
                  aria-pressed={basemap === 'recent'}
                  onClick={() => selectImageryArchiveMode('recent')}
                >
                  Satellite dates
                </button>
                <button
                  type="button"
                  aria-pressed={basemap === 'history'}
                  onClick={() => selectImageryArchiveMode('history')}
                >
                  Aerial photos
                </button>
              </div>
              {basemap === 'history' ? (
                <HistoricalPeriodPicker
                  value={historicalPeriod}
                  onChange={setHistoricalPeriod}
                />
              ) : (
                <>
                  <RecentImageryTimeline
                    catalog={recentImageryCatalog}
                    date={recentImageryDate}
                    loading={recentImageryLoading}
                    error={recentImageryError}
                    onChange={setRecentImageryDate}
                    onRetry={loadRecentImagery}
                  />
                  <p className="imagery-archive-note">
                    Landsat 30 m from 1995 · Sentinel-2 10 m from 2015
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </header>

      <LayerPanel visibleLayers={visibleLayers} onToggle={toggleLayer} />
      <MapControls map={map} onLocate={locateMe} />

      <div className="map-footer">
        <span className="state-pill">
          <span className="live-dot" />
          IOWA
        </span>
        <span>Public lands &amp; waters</span>
      </div>

      {notice && (
        <div className="map-notice" role="status">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss message">
            ×
          </button>
        </div>
      )}

      <FeatureSheet selection={selection} onClose={() => setSelection(null)} />
    </main>
  )
}

export default App
