import { File, FileText, Film, Folder, Image as ImageIcon, Music, Subtitles } from 'lucide-react'

export default function MediaKindIcon({ kind, className = 'w-4 h-4 shrink-0' }) {
  switch (kind) {
    case 'folder':
      return <Folder className={`${className} text-accent`} />
    case 'video':
      return <Film className={`${className} text-info`} />
    case 'audio':
      return <Music className={`${className} text-warning`} />
    case 'image':
      return <ImageIcon className={`${className} text-purple`} />
    case 'subtitle':
      return <Subtitles className={`${className} text-accent`} />
    case 'text':
      return <FileText className={`${className} text-info`} />
    default:
      return <File className={`${className} text-ink-muted`} />
  }
}
