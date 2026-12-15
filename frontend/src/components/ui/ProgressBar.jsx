const BAR_COLOR = {
  accent: 'bg-accent-solid',
  info: 'bg-info',
  warning: 'bg-warning',
  purple: 'bg-purple',
  danger: 'bg-danger',
}

export default function ProgressBar({ value = 0, tone = 'info', height = 'h-1.5', className = '' }) {
  const pct = Math.max(0, Math.min(100, Number(value || 0)))
  return (
    <div className={`w-full rounded-full bg-elevated overflow-hidden ${height} ${className}`}>
      <div
        className={`h-full rounded-full transition-all duration-300 ${BAR_COLOR[tone] || BAR_COLOR.info}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}
