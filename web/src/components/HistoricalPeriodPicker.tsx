import {
  getHistoricalImageryPeriod,
  HISTORICAL_IMAGERY_PERIODS,
  type HistoricalImageryPeriod,
} from '../services/historicalImagery'

type Props = {
  value: HistoricalImageryPeriod
  onChange: (period: HistoricalImageryPeriod) => void
}

export default function HistoricalPeriodPicker({ value, onChange }: Props) {
  const selectedPeriod = getHistoricalImageryPeriod(value)

  return (
    <div className="historical-period-picker">
      <div
        className="historical-period-options"
        role="group"
        aria-label="Aerial photo period"
      >
        {HISTORICAL_IMAGERY_PERIODS.map((period) => (
          <button
            key={period.id}
            type="button"
            className="historical-period-option"
            aria-label={`${period.label}. ${period.pickerHint}`}
            aria-pressed={period.id === value}
            title={period.pickerHint}
            onClick={() => onChange(period.id)}
          >
            {period.id}
          </button>
        ))}
      </div>
      <p className="historical-period-description">
        {selectedPeriod.description}
      </p>
    </div>
  )
}
