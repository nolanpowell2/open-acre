import type { RecentImageryCatalog } from '../services/recentImagery'

type Props = {
  catalog: RecentImageryCatalog | null
  date: string | null
  loading: boolean
  error: string | null
  onChange: (date: string) => void
  onRetry: () => void
}

export default function RecentImageryTimeline({
  catalog,
  date,
  loading,
  error,
  onChange,
  onRetry,
}: Props) {
  const dates = catalog?.dates ?? []
  const selectedIndex = dates.findIndex((entry) => entry.date === date)
  const index = selectedIndex < 0 ? dates.length - 1 : selectedIndex
  const selectedDate = dates[index]
  const stepCapture = (offset: -1 | 1) => {
    const nextDate = dates[index + offset]
    if (nextDate) onChange(nextDate.date)
  }

  return (
    <div className="recent-imagery-timeline">
      {loading && (
        <span className="recent-imagery-status" role="status">
          Finding recent captures…
        </span>
      )}
      {error && (
        <div className="recent-imagery-error" role="status">
          <span>{error}</span>
          <button type="button" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}
      {selectedDate && (
        <>
          <label className="recent-imagery-date" htmlFor="recent-imagery-range">
            <span>
              {selectedDate.source === 'landsat' ? 'Landsat' : 'Sentinel-2'}{' '}
              capture
            </span>
            <strong>{formatDate(selectedDate.date)}</strong>
          </label>
          <div className="recent-imagery-slider">
            <button
              type="button"
              className="recent-imagery-step"
              aria-label="Previous capture"
              disabled={index <= 0}
              onClick={() => stepCapture(-1)}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="m10 3-5 5 5 5" />
              </svg>
            </button>
            <input
              id="recent-imagery-range"
              className="recent-imagery-range"
              type="range"
              min={0}
              max={dates.length - 1}
              step={1}
              value={index}
              aria-label="Satellite imagery capture date"
              aria-valuetext={formatDate(selectedDate.date)}
              onChange={(event) => {
                const nextDate = dates[Number(event.currentTarget.value)]
                if (nextDate) onChange(nextDate.date)
              }}
            />
            <button
              type="button"
              className="recent-imagery-step"
              aria-label="Next capture"
              disabled={index >= dates.length - 1}
              onClick={() => stepCapture(1)}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="m6 3 5 5-5 5" />
              </svg>
            </button>
          </div>
          <div className="recent-imagery-range-labels" aria-hidden="true">
            <span>{formatDate(dates[0].date)}</span>
            <span>{formatDate(dates[dates.length - 1].date)}</span>
          </div>
          <span className="recent-imagery-cloud-cover">
            Best scene: {Math.round(selectedDate.bestTileCloudCover)}% cloud
          </span>
          <span className="recent-imagery-status">
            Up to two captures per month
          </span>
          {catalog?.isPartial && (
            <span className="recent-imagery-status">
              Showing the most recent available captures.
            </span>
          )}
        </>
      )}
      {!loading && !error && !selectedDate && (
        <span className="recent-imagery-status">
          No recent captures are available.
        </span>
      )}
    </div>
  )
}

function formatDate(value: string) {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
}
