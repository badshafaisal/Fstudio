export default function PillTabs({
  options,
  items,
  value,
  onChange,
  tone = 'accent',
  size = 'xs',
  containerClassName = '',
  segmented = false,
  fullWidth = false,
}) {
  const list = Array.isArray(options) ? options : Array.isArray(items) ? items : []
  const pad = size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-2.5 py-1 text-[11px]'
  const activeTone =
    tone === 'info' ? 'studio-badge-info font-medium' : 'studio-badge-accent font-medium'

  const layoutCls = fullWidth
    ? 'w-full grid grid-flow-col auto-cols-fr gap-1'
    : segmented
    ? 'inline-flex items-center gap-0.5'
    : 'inline-flex flex-wrap items-center gap-1'

  const frameCls = segmented
    ? 'p-0.5 rounded-[var(--radius-sm)] border border-line-subtle bg-input'
    : ''

  return (
    <div className={`${layoutCls} ${frameCls} ${containerClassName}`}>
      {list.map((opt) => {
        const Icon = opt.icon || null
        const active = value === opt.id
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-xs)] border cursor-pointer transition-all ${pad} ${
              active
                ? activeTone
                : segmented
                ? 'border-transparent text-ink-2 hover:text-ink hover:bg-hover'
                : 'border-transparent bg-panel text-ink-2 hover:text-ink hover:bg-hover'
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
