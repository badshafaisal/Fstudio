import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Blocks,
  Bug,
  Clapperboard,
  Code2,
  ExternalLink,
  Scale,
  ShieldCheck,
  User,
} from 'lucide-react'
import { API_URL } from '../../api/client.js'
import { Alert, Badge, Card } from '../../components/ui'

const FALLBACK_ABOUT = Object.freeze({
  app_name: 'Fstudio',
  tagline: 'Portable, modular local AI video production studio',
  version: '0.3.5',
  author: 'Badsha Faisal',
  handle: 'badshafaisal',
  copyright: 'Copyright © 2026 Badsha Faisal',
  license: 'MIT',
  github_url: 'https://github.com/badshafaisal',
  repo_url: 'https://github.com/badshafaisal/Fstudio',
  modules_repo_url: 'https://github.com/badshafaisal/Fstudio-modules',
  issues_url: 'https://github.com/badshafaisal/Fstudio/issues',
  license_url: 'https://github.com/badshafaisal/Fstudio/blob/main/LICENSE',
  stack: ['FastAPI', 'React 19', 'Vite', 'Tailwind CSS v4', 'SQLite WAL', 'uv', 'FFmpeg'],
  fingerprint: '1f2b53e68d52ec7e',
  license_intact: true,
  verified: true,
})

export default function AboutTab({ coreVersion }) {
  const [info, setInfo] = useState(null)

  useEffect(() => {
    let active = true
    fetch(`${API_URL}/api/system/about`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && typeof data === 'object') setInfo(data)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const meta = info || { ...FALLBACK_ABOUT, version: coreVersion || FALLBACK_ABOUT.version }
  const isVerified = info ? Boolean(info.verified) : true

  const links = [
    { label: 'GitHub Profile', sub: `@${meta.handle}`, href: meta.github_url, icon: User },
    { label: 'Fstudio Repository', sub: 'Core app & source code', href: meta.repo_url, icon: Code2 },
    { label: 'Official Modules Repo', sub: 'Installable tools & releases', href: meta.modules_repo_url, icon: Blocks },
    { label: 'Report an Issue', sub: 'Bugs & feature requests', href: meta.issues_url, icon: Bug },
  ].filter((l) => Boolean(l.href))

  return (
    <div className="space-y-3">
      {/* Brand & Version Hero */}
      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-[var(--radius-sm)] bg-elevated border border-line-subtle flex items-center justify-center shrink-0">
            <Clapperboard className="w-5 h-5 text-accent" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-sm font-semibold text-ink">{meta.app_name}</h3>
              <Badge tone="neutral" mono>
                v{meta.version}
              </Badge>
              <Badge tone={isVerified ? 'accent' : 'warning'}>
                {isVerified ? <ShieldCheck className="w-2.5 h-2.5" /> : <AlertTriangle className="w-2.5 h-2.5" />}
                {isVerified ? 'Official Attribution' : 'Modified Build'}
              </Badge>
            </div>
            <p className="text-xs text-ink-2">{meta.tagline}</p>
          </div>
        </div>
        {meta.fingerprint && (
          <span className="text-[10px] font-mono text-ink-muted" title="Canonical attribution SHA-256 fingerprint">
            id:{meta.fingerprint}
          </span>
        )}
      </Card>

      {!isVerified && (
        <Alert tone="warning" compact>
          Attribution metadata or the root <span className="font-mono">LICENSE</span> file differs from the official release by{' '}
          <strong className="text-ink">Badsha Faisal</strong>.
        </Alert>
      )}

      {/* Creator & Links */}
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-line-subtle">
          <div className="space-y-0.5">
            <p className="text-[10px] uppercase tracking-wider text-ink-muted font-medium">Created &amp; Maintained By</p>
            <p className="text-sm font-semibold text-ink">
              {meta.author}{' '}
              <span className="text-xs font-mono font-normal text-ink-muted">@{meta.handle}</span>
            </p>
          </div>
          <span className="text-[11px] text-ink-muted">{meta.copyright}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {links.map((item) => {
            const Icon = item.icon
            return (
              <a
                key={item.label}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-xs)] border border-line-subtle bg-input hover:bg-hover transition-colors group"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Icon className="w-3.5 h-3.5 text-accent shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-ink truncate">{item.label}</p>
                    <p className="text-[10px] text-ink-muted truncate">{item.sub}</p>
                  </div>
                </div>
                <ExternalLink className="w-3 h-3 text-ink-muted group-hover:text-ink shrink-0" />
              </a>
            )
          })}
        </div>
      </Card>

      {/* License & Stack */}
      <Card className="p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-ink inline-flex items-center gap-1.5">
            <Scale className="w-3.5 h-3.5 text-info" />
            License &amp; Attribution ({meta.license})
          </span>
          <a
            href={meta.license_url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[11px] text-accent hover:underline inline-flex items-center gap-1"
          >
            View LICENSE
            <ExternalLink className="w-2.5 h-2.5" />
          </a>
        </div>
        <p className="text-[11px] text-ink-2 leading-relaxed">
          Distributed under the <strong className="text-ink">{meta.license} License</strong>. You may use, modify, and share this software, provided the original copyright notice ({meta.copyright}) and attribution files (<span className="font-mono">LICENSE</span> &amp; <span className="font-mono">NOTICE</span>) remain intact in all copies and forks.
        </p>

        {Array.isArray(meta.stack) && meta.stack.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-line-subtle">
            <span className="text-[10px] text-ink-muted mr-0.5">Built with:</span>
            {meta.stack.map((tech) => (
              <Badge key={tech} tone="neutral">
                {tech}
              </Badge>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
