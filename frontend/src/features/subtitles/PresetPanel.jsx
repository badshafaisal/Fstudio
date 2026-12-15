import { useState } from 'react'
import { BookmarkPlus, Trash2 } from 'lucide-react'
import { Button, IconButton, Select } from '../../components/ui'

// ASS numpad layout (top row 7-8-9, mid 4-5-6, bottom 1-2-3)
const ALIGN_GRID = [
  { id: 7, posX: 0.1, posY: 0.12, label: 'Top Left' },
  { id: 8, posX: 0.5, posY: 0.12, label: 'Top Center' },
  { id: 9, posX: 0.9, posY: 0.12, label: 'Top Right' },
  { id: 4, posX: 0.1, posY: 0.5, label: 'Mid Left' },
  { id: 5, posX: 0.5, posY: 0.5, label: 'Center' },
  { id: 6, posX: 0.9, posY: 0.5, label: 'Mid Right' },
  { id: 1, posX: 0.1, posY: 0.86, label: 'Bottom Left' },
  { id: 2, posX: 0.5, posY: 0.86, label: 'Bottom Center' },
  { id: 3, posX: 0.9, posY: 0.86, label: 'Bottom Right' },
]

const FONT_OPTIONS = ['Arial', 'DejaVu Sans', 'Liberation Sans', 'Noto Sans', 'Impact', 'Verdana']

const ANIM_OPTIONS = [
  { value: 'popup', label: 'Pop-Up' },
  { value: 'bounce', label: 'Bounce' },
  { value: 'marker', label: 'Marker Box' },
  { value: 'none', label: 'Static Clean' },
]

export default function PresetPanel({
  style,
  presets,
  onChangeStyle,
  onApplyPreset,
  onSavePreset,
  onDeletePreset,
}) {
  const [savingPreset, setSavingPreset] = useState(false)

  const handleSave = async () => {
    const name = window.prompt('Save subtitle style preset as:', style.preset_name || 'My Style')
    if (!name || !name.trim()) return
    setSavingPreset(true)
    try {
      await onSavePreset(name.trim())
    } finally {
      setSavingPreset(false)
    }
  }

  return (
    <div className="space-y-2 rounded-[var(--radius-sm)] border border-line-subtle bg-input p-2.5">
      {/* SQLite Presets Strip */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1 min-w-0">
          {presets.map((p) => {
            const active = style.preset_name === p.name
            return (
              <div key={p.id} className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => onApplyPreset(p)}
                  className={`px-2 py-0.5 rounded-[var(--radius-xs)] border text-[10px] font-medium cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                    active
                      ? 'studio-badge-accent'
                      : 'border-line-subtle bg-surface text-ink-2 hover:text-ink hover:border-line'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: p.highlight_color || '#FACC15' }}
                  />
                  <span>{p.name}</span>
                </button>
                {p.id > 3 && onDeletePreset && (
                  <IconButton
                    variant="ghost"
                    size="xs"
                    onClick={() => onDeletePreset(p.id, p.name)}
                    title={`Delete preset "${p.name}"`}
                    className="hover:text-danger ml-0.5"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </IconButton>
                )}
              </div>
            )
          })}
        </div>

        <Button
          variant="subtle"
          size="xs"
          icon={BookmarkPlus}
          loading={savingPreset}
          onClick={handleSave}
          title="Save current font, color & alignment as a reusable SQLite preset"
        >
          Save Preset
        </Button>
      </div>

      {/* Style Row: 9-Point Alignment + Font / Animation / Size / Colors */}
      <div className="flex flex-wrap items-start gap-3 pt-1 border-t border-line-subtle">
        {/* 9-Point ASS Alignment Selector */}
        <div className="space-y-1 shrink-0">
          <span className="text-[10px] text-ink-muted block">Align (1–9)</span>
          <div className="grid grid-cols-3 gap-0.5 p-1 rounded-[var(--radius-xs)] border border-line-subtle bg-surface">
            {ALIGN_GRID.map((cell) => {
              const active = Number(style.alignment || 2) === cell.id
              return (
                <button
                  key={cell.id}
                  type="button"
                  title={`${cell.label} (ASS \\an${cell.id})`}
                  onClick={() =>
                    onChangeStyle({
                      alignment: cell.id,
                      pos_x: cell.posX,
                      pos_y: cell.posY,
                    })
                  }
                  className={`w-4 h-4 rounded-[var(--radius-xs)] flex items-center justify-center cursor-pointer transition-colors ${
                    active ? 'bg-accent-solid' : 'bg-elevated hover:bg-hover'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      active ? 'bg-stage' : 'bg-ink-muted/60'
                    }`}
                  />
                </button>
              )
            })}
          </div>
        </div>

        {/* Font, Animation, Size, Outline & Pos Y */}
        <div className="flex-1 min-w-[200px] space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Select
              size="xs"
              value={style.font_family || 'Arial'}
              onChange={(e) => onChangeStyle({ font_family: e.target.value })}
              className="w-28"
              title="Font family"
            >
              {FONT_OPTIONS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </Select>

            <Select
              size="xs"
              value={style.animation_type || 'popup'}
              onChange={(e) => onChangeStyle({ animation_type: e.target.value })}
              className="w-28"
              title="Subtitle highlight animation"
            >
              {ANIM_OPTIONS.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </Select>

            {/* Color Pickers */}
            <label className="inline-flex items-center gap-1 text-[10px] text-ink-2 cursor-pointer">
              <span>Text</span>
              <input
                type="color"
                value={style.primary_color || '#FFFFFF'}
                onChange={(e) => onChangeStyle({ primary_color: e.target.value })}
                className="w-5 h-5 rounded cursor-pointer bg-transparent border-0"
              />
            </label>

            <label className="inline-flex items-center gap-1 text-[10px] text-ink-2 cursor-pointer">
              <span>Pop</span>
              <input
                type="color"
                value={style.highlight_color || '#FACC15'}
                onChange={(e) => onChangeStyle({ highlight_color: e.target.value })}
                className="w-5 h-5 rounded cursor-pointer bg-transparent border-0"
              />
            </label>

            <label className="inline-flex items-center gap-1 text-[10px] text-ink-2 cursor-pointer">
              <span>Edge</span>
              <input
                type="color"
                value={style.outline_color || '#000000'}
                onChange={(e) => onChangeStyle({ outline_color: e.target.value })}
                className="w-5 h-5 rounded cursor-pointer bg-transparent border-0"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-2 text-[10px] text-ink-2">
            <label className="space-y-0.5">
              <div className="flex justify-between">
                <span>Size</span>
                <span className="font-mono text-ink">{style.font_size}px</span>
              </div>
              <input
                type="range"
                min="24"
                max="110"
                step="2"
                value={style.font_size || 58}
                onChange={(e) => onChangeStyle({ font_size: parseInt(e.target.value, 10) })}
                className="w-full studio-range"
              />
            </label>

            <label className="space-y-0.5">
              <div className="flex justify-between">
                <span>Outline</span>
                <span className="font-mono text-ink">{Number(style.outline_width || 0).toFixed(1)}</span>
              </div>
              <input
                type="range"
                min="0"
                max="8"
                step="0.5"
                value={style.outline_width ?? 3}
                onChange={(e) => onChangeStyle({ outline_width: parseFloat(e.target.value) })}
                className="w-full studio-range"
              />
            </label>

            <label className="space-y-0.5">
              <div className="flex justify-between">
                <span>Pos Y</span>
                <span className="font-mono text-ink">{Math.round((style.pos_y ?? 0.84) * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.08"
                max="0.95"
                step="0.01"
                value={style.pos_y ?? 0.84}
                onChange={(e) => onChangeStyle({ pos_y: parseFloat(e.target.value) })}
                className="w-full studio-range"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  )
}
