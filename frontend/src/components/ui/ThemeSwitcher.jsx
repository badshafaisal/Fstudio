import { Eye, Moon, Sun } from 'lucide-react'

const OPTIONS = [
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'eye-care', label: 'Eye Care', icon: Eye },
]

export default function ThemeSwitcher({ theme, onChange, showLabels = false, className = '' }) {
  return (
    <div
      role="group"
      aria-label="Theme switcher"
      className={`inline-flex items-center gap-0.5 p-0.5 rounded-[var(--radius-sm)] border border-line-subtle bg-input ${className}`}
    >
      {OPTIONS.map((opt) => {
        const Icon = opt.icon
        const active = theme === opt.id
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            title={`${opt.label} theme`}
            className={`inline-flex items-center gap-1 rounded-[var(--radius-xs)] border cursor-pointer transition-all ${
              showLabels ? 'px-2.5 py-1 text-[11px]' : 'p-1.5'
            } ${
              active
                ? 'studio-badge-accent font-medium'
                : 'border-transparent text-ink-muted hover:text-ink hover:bg-hover'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            {showLabels && <span>{opt.label}</span>}
          </button>
        )
      })}
    </div>
  )
}
