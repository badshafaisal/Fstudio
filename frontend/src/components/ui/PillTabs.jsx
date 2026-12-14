export default function PillTabs({
  options,
  value,
  onChange,
  tone = 'accent',
  size = 'xs',
  containerClassName = '',
  segmented = false,
  fullWidth = false,
}) {
  const pad = size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-[11px]'
  const activeTone =
    tone === 'info' ? 'studio-badge-info font-medium' : 'studio-badge-accent font-medium'

  const layoutCls = fullWidth
    ? 'w-full grid grid-flow-col auto-cols-fr gap-1'
    : segmented
    ? 'inline-flex items-center gap-0.5'
    : 'inline-flex flex-wrap items-center gap-1'

  const frameCls = segmented
    ? 'p-0.5 rounded-[var(--radius-xs)] border border-line bg-input'
    : ''

  return (
    <div className={`${layoutCls} ${frameCls} ${containerClassName}`}>
      {options.map((opt) => {
        const Icon = opt.icon || null
        const active = value === opt.id
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`inline-flex items-center justify-center gap-1 rounded-[var(--radius-xs)] border cursor-pointer transition-colors ${pad} ${
              active
                ? activeTone
                : segmented
                ? 'border-transparent text-ink-2 hover:text-ink hover:bg-hover'
                : 'border-line bg-surface text-ink-2 hover:text-ink hover:border-line-strong'
            }`}
          >
            {Icon && <Icon className="w-3 h-3 shrink-0" />}
            <span>{opt.label}</span>
          </button>
        )
      })}
    </div>
  )
}
