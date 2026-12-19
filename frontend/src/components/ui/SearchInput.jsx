import { Search } from 'lucide-react'
import Input from './Input.jsx'

export default function SearchInput({
  icon: Icon = Search,
  iconClassName = 'text-ink-muted',
  size = 'xs',
  className = '',
  inputClassName = '',
  ...props
}) {
  return (
    <div className={`relative min-w-0 ${className}`}>
      <Icon className={`w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none ${iconClassName}`} />
      <Input size={size} className={`w-full pl-7 ${inputClassName}`} {...props} />
    </div>
  )
}
