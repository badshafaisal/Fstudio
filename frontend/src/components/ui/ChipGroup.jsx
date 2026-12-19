/**
 * Reusable chip strip for either:
 * 1) Filter tabs with optional counts & danger highlight (`value` + `onChange`)
 * 2) Compact quick-pick action chips below inputs (`onPick`, e.g. "+Cropped")
 */
export default function ChipGroup({
  items = [],
  value = null,
  onChange = null,
  onPick = null,
  prefix = '',
  size = 'xs',
  className = '',
}) {
  const isFilter = typeof onChange === 'function'
  const sizeCls =
    size === 'xxs'
      ? 'h-5 px-1.5 text-[9.5px] leading-none'
      : 'h-7 px-2 text-[10.5px] leading-none'

  return (
    <div className={`flex flex-wrap items-center gap-1 ${className}`}>
      {items.map((raw) => {
        const item = typeof raw === 'string' ? { id: raw, label: raw } : raw
        const active = isFilter && value === item.id
        const alertDanger = item.tone === 'danger' && (item.count === undefined || item.count > 0)

        let toneCls = 'bg-input border-line-subtle text-ink-2 hover:text-ink hover:border-line'
        if (active && alertDanger) {
          toneCls = 'studio-badge-danger font-semibold'
        } else if (active) {
          toneCls = 'studio-badge-accent font-semibold'
        } else if (alertDanger) {
          toneCls = 'studio-badge-danger opacity-85 hover:opacity-100'
        }

        return (
          <button
            key={item.id}
            type="button"
            onClick={() => (isFilter ? onChange(item.id) : onPick?.(item.id, item))}
            className={`inline-flex items-center gap-1 rounded-[var(--radius-xs)] border cursor-pointer transition-colors whitespace-nowrap ${sizeCls} ${toneCls}`}
          >
            <span>
              {prefix}
              {item.label}
            </span>
            {item.count !== undefined && (
              <span className="font-mono opacity-80">({item.count})</span>
            )}
          </button>
        )
      })}
    </div>
  )
}
