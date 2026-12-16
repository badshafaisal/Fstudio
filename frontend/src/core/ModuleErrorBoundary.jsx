import { Component } from 'react'
import { AlertTriangle, Blocks, RotateCcw } from 'lucide-react'
import { Button, Panel } from '../components/ui'

export default class ModuleErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidUpdate(prevProps) {
    if (prevProps.moduleId !== this.props.moduleId && this.state.error) {
      this.setState({ error: null })
    }
  }

  handleReset = () => {
    this.setState({ error: null })
    this.props.onReload?.()
  }

  render() {
    if (!this.state.error) return this.props.children

    const { moduleName = 'Module', compact = false, onOpenManager } = this.props
    if (compact) {
      return (
        <span
          className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] text-danger"
          title={`${moduleName} crashed: ${this.state.error.message || 'Unknown error'}`}
        >
          <AlertTriangle className="w-3 h-3" />
          {moduleName}
        </span>
      )
    }

    return (
      <Panel className="p-4 flex flex-col gap-2.5 border-danger/30">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold text-ink">{moduleName} encountered an error</div>
            <p className="text-[11px] text-ink-muted mt-0.5 break-words">
              {this.state.error.message || 'Unexpected runtime failure.'} Other StudioOS tools remain safe.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="xs" variant="secondary" icon={RotateCcw} onClick={this.handleReset}>
            Reload Module
          </Button>
          {onOpenManager && (
            <Button size="xs" variant="ghost" icon={Blocks} onClick={onOpenManager}>
              Open Studio Manager
            </Button>
          )}
        </div>
      </Panel>
    )
  }
}
