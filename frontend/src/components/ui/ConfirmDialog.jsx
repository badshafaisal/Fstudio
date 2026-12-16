import { AlertTriangle, HelpCircle, Info } from 'lucide-react'
import Button from './Button.jsx'
import Modal from './Modal.jsx'

const TONE_STYLE = {
  accent: {
    bg: 'var(--accent-soft)',
    border: 'var(--accent-border)',
    iconCls: 'text-accent',
    btnVariant: 'primary',
    defaultIcon: HelpCircle,
    focusCancel: false,
  },
  info: {
    bg: 'var(--info-soft)',
    border: 'var(--info-border)',
    iconCls: 'text-info',
    btnVariant: 'info',
    defaultIcon: Info,
    focusCancel: false,
  },
  warning: {
    bg: 'var(--warning-soft)',
    border: 'var(--warning-border)',
    iconCls: 'text-warning',
    btnVariant: 'warning',
    defaultIcon: AlertTriangle,
    focusCancel: true,
  },
  danger: {
    bg: 'var(--danger-soft)',
    border: 'var(--danger-border)',
    iconCls: 'text-danger',
    btnVariant: 'danger',
    defaultIcon: AlertTriangle,
    focusCancel: true,
  },
}

/**
 * Reusable SweetAlert-style centered confirmation dialog built on native <dialog>
 * and Fstudio's 3-theme CSS tokens (Dark, Light, Eye Care).
 */
export default function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title = 'Are you sure?',
  message = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  confirmIcon = null,
  tone = 'accent',
  icon = null,
  loading = false,
}) {
  const cfg = TONE_STYLE[tone] || TONE_STYLE.accent
  const Icon = icon || cfg.defaultIcon

  return (
    <Modal open={open} onClose={loading ? () => {} : onClose} maxWidth="max-w-xs">
      <div className="p-6 text-center space-y-3.5 bg-surface">
        <div
          className="w-12 h-12 mx-auto rounded-full border flex items-center justify-center studio-animate-pop"
          style={{ backgroundColor: cfg.bg, borderColor: cfg.border }}
        >
          <Icon className={`w-6 h-6 ${cfg.iconCls}`} />
        </div>

        <div className="space-y-1.5">
          <h3 className="text-sm font-semibold text-ink">{title}</h3>
          {message && (
            <p className="text-xs text-ink-2 leading-relaxed">{message}</p>
          )}
        </div>

        <div className="flex items-center justify-center gap-2 pt-1.5">
          <Button
            variant="secondary"
            size="md"
            autoFocus={cfg.focusCancel}
            disabled={loading}
            onClick={onClose}
            className="min-w-[92px]"
          >
            {cancelLabel}
          </Button>
          <Button
            variant={cfg.btnVariant}
            size="md"
            icon={confirmIcon}
            loading={loading}
            autoFocus={!cfg.focusCancel}
            onClick={onConfirm}
            className="min-w-[92px]"
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
