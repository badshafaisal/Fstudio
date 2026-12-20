import { useId } from 'react'
import { Badge, Card, ProgressBar } from '../../components/ui'

const TONE_VAR = {
  accent: 'var(--accent)',
  info: 'var(--info)',
  warning: 'var(--warning)',
  danger: 'var(--danger)',
  purple: 'var(--purple)',
}

const ICON_CLS = {
  accent: 'text-accent',
  info: 'text-info',
  warning: 'text-warning',
  danger: 'text-danger',
  purple: 'text-purple',
}

function buildSparklinePaths(values, width = 180, height = 44) {
  const pts = values.length >= 2 ? values : [values[0] ?? 0, values[0] ?? 0]
  const stepX = width / Math.max(1, pts.length - 1)
  const coords = pts.map((raw, i) => {
    const clamped = Math.max(0, Math.min(100, Number(raw || 0)))
    const x = Number((i * stepX).toFixed(1))
    const y = Number((height - 3 - (clamped / 100) * (height - 6)).toFixed(1))
    return [x, y]
  })
  const line = coords.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join(' ')
  const area = `${line} L${width},${height} L0,${height} Z`
  const last = coords[coords.length - 1]
  return { line, area, last }
}

export default function SparklineCard({
  icon: Icon,
  title,
  valueLabel,
  subLabel,
  percent = 0,
  peakLabel = '',
  history = [],
  tone = 'accent',
  disabled = false,
}) {
  const gradId = useId()
  const strokeColor = TONE_VAR[tone] || TONE_VAR.accent
  const { line, area, last } = buildSparklinePaths(history)

  return (
    <Card className="p-3.5 flex flex-col justify-between gap-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {Icon && <Icon className={`w-4 h-4 shrink-0 ${ICON_CLS[tone] || 'text-accent'}`} />}
          <span className="text-xs font-medium text-ink truncate">{title}</span>
        </div>
        {peakLabel && (
          <Badge tone="neutral" mono size="xxs" className="shrink-0">
            {peakLabel}
          </Badge>
        )}
      </div>

      <div className="flex items-baseline justify-between gap-2">
        <p className="text-lg font-semibold font-mono text-ink leading-none">
          {disabled ? 'N/A' : valueLabel}
        </p>
        {!disabled && (
          <span className="text-[11px] font-mono text-ink-muted">
            {Math.round(Number(percent || 0))}%
          </span>
        )}
      </div>

      {disabled ? (
        <div className="h-[44px] rounded-[var(--radius-xs)] bg-input border border-line-subtle flex items-center justify-center px-2">
          <span className="text-[11px] text-ink-muted text-center">
            {subLabel || 'Not detected on this PC'}
          </span>
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="h-[44px] rounded-[var(--radius-xs)] bg-input border border-line-subtle overflow-hidden">
            <svg
              viewBox="0 0 180 44"
              preserveAspectRatio="none"
              className="w-full h-full block"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
                  <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
                </linearGradient>
              </defs>
              <path d={area} fill={`url(#${gradId})`} />
              <path
                d={line}
                fill="none"
                stroke={strokeColor}
                strokeWidth="1.75"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
              {last && <circle cx={last[0]} cy={last[1]} r="2.2" fill={strokeColor} />}
            </svg>
          </div>
          <ProgressBar value={percent} tone={tone} height="h-1" />
          {subLabel && (
            <p className="text-[11px] text-ink-muted truncate" title={subLabel}>
              {subLabel}
            </p>
          )}
        </div>
      )}
    </Card>
  )
}
