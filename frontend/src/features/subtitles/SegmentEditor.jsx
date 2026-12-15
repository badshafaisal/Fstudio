import { useState } from 'react'
import { Check, Pencil, Sparkles, Trash2 } from 'lucide-react'
import { IconButton, Input } from '../../components/ui'

function formatTs(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '00:00.0'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  const t = Math.floor((sec % 1) * 10)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${t}`
}

export default function SegmentEditor({
  segments,
  currentTime,
  onSeek,
  onUpdateSegmentText,
  onToggleWordStyle,
  onDeleteSegment,
}) {
  const [editingId, setEditingId] = useState('')
  const [editValue, setEditValue] = useState('')

  const startEdit = (seg) => {
    setEditingId(seg.id)
    setEditValue(seg.text || '')
  }

  const commitEdit = (segId) => {
    onUpdateSegmentText(segId, editValue)
    setEditingId('')
    setEditValue('')
  }

  if (!segments?.length) {
    return (
      <div className="flex-1 flex items-center justify-center rounded-[var(--radius-sm)] border border-line-subtle bg-input p-4 text-xs text-ink-muted">
        Transcribe an audio or video clip to inspect and style word-level cues.
      </div>
    )
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-1.5">
      <div className="shrink-0 flex items-center justify-between text-[10px] text-ink-muted px-0.5">
        <span>Cues ({segments.length}) · Click word to cycle Normal → Highlight → Marker</span>
        <span className="inline-flex items-center gap-1">
          <Sparkles className="w-2.5 h-2.5 text-accent" />
          <span>Synced</span>
        </span>
      </div>

      <div className="flex-1 min-h-[120px] studio-scroll space-y-1.5 pr-0.5">
        {segments.map((seg, idx) => {
          const isActive =
            currentTime >= Number(seg.start) && currentTime <= Number(seg.end) + 0.04
          const isEditing = editingId === seg.id

          return (
            <div
              key={seg.id}
              className={`rounded-[var(--radius-xs)] border px-2.5 py-1.5 space-y-1 transition-colors ${
                isActive
                  ? 'border-accent bg-elevated'
                  : 'border-line-subtle bg-input hover:border-line'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSeek(seg.start)}
                  className="text-[10px] font-mono text-ink-muted hover:text-accent cursor-pointer transition-colors"
                  title="Jump preview to this cue"
                >
                  #{idx + 1} · {formatTs(seg.start)} → {formatTs(seg.end)}
                </button>

                <div className="flex items-center gap-0.5 shrink-0">
                  {isEditing ? (
                    <IconButton
                      variant="primary"
                      size="xs"
                      onClick={() => commitEdit(seg.id)}
                      title="Apply text edit"
                    >
                      <Check className="w-3 h-3" />
                    </IconButton>
                  ) : (
                    <IconButton
                      variant="ghost"
                      size="xs"
                      onClick={() => startEdit(seg)}
                      title="Edit cue text"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                    </IconButton>
                  )}
                  <IconButton
                    variant="ghost"
                    size="xs"
                    onClick={() => onDeleteSegment(seg.id)}
                    title="Delete cue"
                    className="hover:text-danger"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </IconButton>
                </div>
              </div>

              {isEditing ? (
                <Input
                  size="xs"
                  autoFocus
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitEdit(seg.id)
                    if (e.key === 'Escape') setEditingId('')
                  }}
                  onBlur={() => commitEdit(seg.id)}
                  className="w-full"
                />
              ) : seg.words?.length > 0 ? (
                <div className="flex flex-wrap gap-1">
                  {seg.words.map((w, wIdx) => (
                    <button
                      key={`${seg.id}-w-${wIdx}`}
                      type="button"
                      onClick={() => onToggleWordStyle(seg.id, wIdx)}
                      title="Click to cycle: Normal → Highlight → Marker"
                      className={`px-1.5 py-0.5 rounded-[var(--radius-xs)] border text-[11px] cursor-pointer transition-colors ${
                        w.marker
                          ? 'studio-badge-danger font-semibold'
                          : w.highlight
                          ? 'studio-badge-warning font-semibold'
                          : 'border-line-subtle bg-surface text-ink hover:border-line'
                      }`}
                    >
                      {w.text}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-ink">{seg.text}</p>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
