import { Search } from 'lucide-react'
import Input from './Input.jsx'

export default function SearchInput({ size = 'xs', className = '', ...props }) {
  return (
    <div className={`relative ${className}`}>
      <Search className="w-3 h-3 text-ink-muted absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
      <Input size={size} className="w-full pl-6" {...props} />
    </div>
  )
}
