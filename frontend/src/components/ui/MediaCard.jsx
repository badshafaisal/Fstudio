import { FolderInput, Pencil, Trash2 } from 'lucide-react'
import { formatBytes } from '../../api/client.js'

const STAGE_HEIGHT_PX = 126
const WIDE_RATIO = 16 / 9

function splitFilename(name = '') {
  const idx = name.lastIndexOf('.')
  if (idx <= 0 || idx === name.length - 1) return { stem: name, ext: '' }
  return { stem: name.slice(0, idx), ext: name.slice(idx) }
}

export function justifiedCardStyle(ratio = WIDE_RATIO) {
  const safeRatio =
    Number.isFinite(ratio) && ratio > 0 ? Math.max(0.55, Math.min(2.1, ratio)) : WIDE_RATIO
  const basis = Math.max(96, Math.round(STAGE_HEIGHT_PX * safeRatio))
  const maxWidth = Math.round(basis * 1.48)
  return {
    flexGrow: Number(safeRatio.toFixed(2)),
    flexShrink: 1,
    flexBasis: `${basis}px`,
    minWidth: `${Math.min(basis, 92)}px`,
    maxWidth: `${maxWidth}px`,
    height: 'var(--card-total-h)',
    contain: 'layout style paint',
  }
}

export function attachMiniDragGhost(e, item) {
  try {
    const style = getComputedStyle(document.documentElement)
    const ghost = document.createElement('div')
    ghost.style.position = 'fixed'
    ghost.style.top = '-9999px'
    ghost.style.left = '-9999px'
    ghost.style.pointerEvents = 'none'
    ghost.style.display = 'inline-flex'
    ghost.style.alignItems = 'center'
    ghost.style.gap = '6px'
    ghost.style.maxWidth = '144px'
    ghost.style.padding = '5px 10px'
    ghost.style.borderRadius = style.getPropertyValue('--radius-sm') || '8px'
    ghost.style.background = style.getPropertyValue('--bg-overlay') || 'rgba(18,18,24,0.86)'
    ghost.style.border = `1px solid ${style.getPropertyValue('--accent-border') || 'rgba(34,211,197,0.35)'}`
    ghost.style.color = style.getPropertyValue('--text-primary') || '#f2f2f6'
    ghost.style.fontSize = '10px'
    ghost.style.fontFamily = 'ui-sans-serif, system-ui, sans-serif'
    ghost.style.whiteSpace = 'nowrap'
    ghost.style.overflow = 'hidden'
    ghost.style.textOverflow = 'ellipsis'
    ghost.style.opacity = '0.84'
    ghost.style.boxShadow = style.getPropertyValue('--shadow-md') || '0 6px 18px rgba(0,0,0,0.4)'

    const dot = document.createElement('span')
    dot.style.width = '6px'
    dot.style.height = '6px'
    dot.style.borderRadius = '9999px'
    dot.style.flexShrink = '0'
    const colorVar =
      item.type === 'folder'
        ? '--accent'
        : item.kind === 'video'
        ? '--info'
        : item.kind === 'audio'
        ? '--warning'
        : item.kind === 'image'
        ? '--purple'
        : '--text-muted'
    dot.style.background = style.getPropertyValue(colorVar) || '#22d3c5'

    const label = document.createElement('span')
    label.textContent = item.name
    label.style.overflow = 'hidden'
    label.style.textOverflow = 'ellipsis'

    ghost.appendChild(dot)
    ghost.appendChild(label)
    document.body.appendChild(ghost)
    e.dataTransfer.setDragImage(ghost, 14, 12)
    requestAnimationFrame(() => ghost.remove())
  } catch {
    // Fallback to browser default ghost
  }
}

export default function MediaCard({
  item,
  ratio = WIDE_RATIO,
  selected = false,
  dragging = false,
  topLeftBadges = null,
  topRightActions = null,
  alwaysShowActions = false,
  footerIcon = null,
  footerMeta = null,
  hideSize = false,
  onClick,
  onMove,
  onRename,
  onDelete,
  onDragStart,
  onDragEnd,
  stageClassName = 'bg-input',
  stageProps = {},
  children,
}) {
  const { stem, ext } = splitFilename(item.name)
  const hasActions = Boolean(topRightActions || onMove || onRename || onDelete)
  const metaText = footerMeta !== null ? footerMeta : !hideSize ? formatBytes(item.size) : ''

  return (
    <div
      draggable={Boolean(onDragStart)}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onClick={onClick}
      style={justifiedCardStyle(ratio)}
      className={`group studio-card overflow-hidden cursor-pointer flex flex-col ${
        dragging ? 'opacity-35 scale-95' : ''
      } ${selected ? 'studio-card-selected' : ''}`}
    >
      {/* Uniform Fixed-Height Media Stage */}
      <div
        style={{ height: 'var(--card-stage-h)' }}
        className={`relative w-full shrink-0 overflow-hidden ${stageClassName}`}
        {...stageProps}
      >
        {children}

        {topLeftBadges && (
          <div className="absolute top-1.5 left-1.5 flex items-center gap-1 pointer-events-none">
            {topLeftBadges}
          </div>
        )}

        {hasActions && (
          <div
            className={`absolute top-1.5 right-1.5 flex items-center gap-1 transition-opacity duration-150 ${
              alwaysShowActions
                ? 'opacity-90 group-hover:opacity-100 group-focus-within:opacity-100'
                : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto'
            }`}
          >
            {topRightActions || (
              <>
                {onMove && (
                  <button
                    type="button"
                    onClick={onMove}
                    title="Move to another project or folder"
                    className="studio-overlay-pill rounded-[var(--radius-xs)] p-1 text-ink-2 hover:text-accent cursor-pointer transition-colors"
                  >
                    <FolderInput className="w-2.5 h-2.5" />
                  </button>
                )}
                {onRename && (
                  <button
                    type="button"
                    onClick={onRename}
                    title="Rename"
                    className="studio-overlay-pill rounded-[var(--radius-xs)] p-1 text-ink-2 hover:text-info cursor-pointer transition-colors"
                  >
                    <Pencil className="w-2.5 h-2.5" />
                  </button>
                )}
                {onDelete && (
                  <button
                    type="button"
                    onClick={onDelete}
                    title="Delete"
                    className="studio-overlay-pill rounded-[var(--radius-xs)] p-1 text-ink-2 hover:text-danger cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-2.5 h-2.5" />
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Clean Seamless Card Footer */}
      <div
        style={{ height: 'var(--card-footer-h)' }}
        className="shrink-0 px-2 flex items-center justify-between gap-1.5 bg-surface"
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          {footerIcon}
          <span className="studio-filename text-[11px] font-medium text-ink" title={item.name}>
            <span>{stem}</span>
            {ext}
          </span>
        </div>
        {metaText && (
          <span className="text-[10px] text-ink-muted shrink-0">{metaText}</span>
        )}
      </div>
    </div>
  )
}
