export default function Checkbox({ label, checked, onChange, className = '', title = '' }) {
  return (
    <label
      title={title}
      className={`inline-flex items-center gap-1.5 text-xs text-ink-2 cursor-pointer select-none ${className}`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={onChange}
        className="accent-[var(--accent-solid)] cursor-pointer"
      />
      {label && <span>{label}</span>}
    </label>
  )
}
