import { Cpu, Gauge, MemoryStick } from 'lucide-react'
import { Alert, Checkbox, Select } from '../../components/ui'

export default function ComputeSettingsCard({
  hardware,
  computeDevice,
  onChangeComputeDevice,
  cpuThreads,
  onChangeCpuThreads,
  lowPriorityCpu,
  onChangeLowPriorityCpu,
}) {
  const hw = hardware || {}
  const cores = Math.max(1, Number(hw.cpu_cores || 2))
  const recThreads = Math.max(1, Number(hw.recommended_cpu_threads || Math.max(1, cores - 2)))
  const gpuEligible = Boolean(hw.gpu_eligible)
  const cpuLocked = Boolean(hw.cpu_locked_by_launcher)
  const physicalGpu = Boolean(hw.physical_nvidia_gpu)
  const effectiveDevice = gpuEligible ? computeDevice : 'cpu'
  const effectiveThreads = Number(cpuThreads) > 0 ? Number(cpuThreads) : recThreads

  return (
    <div className="pt-3.5 border-t border-line-subtle space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-ink inline-flex items-center gap-1.5">
          <Cpu className="w-3.5 h-3.5 text-info" />
          <span>Compute &amp; Performance</span>
        </label>
        <span className="text-[11px] text-ink-muted">Shared default for AI tools</span>
      </div>

      {/* Live Hardware Strip */}
      <div className="rounded-[var(--radius-xs)] border border-line-subtle bg-input px-2.5 py-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-2">
        <span className="inline-flex items-center gap-1 font-mono">
          <Cpu className="w-3 h-3 text-ink-muted" />
          {cores} CPU cores
        </span>
        {hw.ram_total_gb > 0 && (
          <span className="inline-flex items-center gap-1 font-mono">
            <MemoryStick className="w-3 h-3 text-ink-muted" />
            RAM {hw.ram_free_gb} / {hw.ram_total_gb} GB free
          </span>
        )}
        <span className="inline-flex items-center gap-1 font-mono truncate">
          <Gauge className="w-3 h-3 text-ink-muted" />
          {gpuEligible ? (
            <span className="text-info truncate">
              {hw.gpu_name || 'NVIDIA GPU'}
              {hw.vram_total_gb > 0 ? ` (${hw.vram_free_gb}/${hw.vram_total_gb} GB)` : ''}
            </span>
          ) : (
            <span className="text-ink-muted">No active GPU</span>
          )}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label htmlFor="pref-compute-device" className="text-[11px] font-medium text-ink-2 block">
            Compute Mode
          </label>
          <Select
            id="pref-compute-device"
            size="sm"
            value={effectiveDevice}
            disabled={!gpuEligible}
            onChange={(e) => onChangeComputeDevice(e.target.value)}
            className="w-full"
          >
            <option value="auto" disabled={!gpuEligible}>
              Auto (Recommended)
            </option>
            <option value="cuda" disabled={!gpuEligible}>
              GPU (NVIDIA CUDA)
            </option>
            <option value="cpu">CPU Only</option>
          </Select>
          <p className="text-[10px] text-ink-muted">
            {gpuEligible
              ? 'Switch freely anytime. Voice Studio Pro still stays installable.'
              : 'GPU options activate only when launched on an NVIDIA GPU.'}
          </p>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="pref-cpu-threads" className="text-[11px] font-medium text-ink-2">
              CPU Threads
            </label>
            <span className="text-[10px] font-mono text-ink-muted">
              {Number(cpuThreads) === 0 ? `Auto (${recThreads} of ${cores})` : `${effectiveThreads} of ${cores}`}
            </span>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <input
              id="pref-cpu-threads"
              type="range"
              min={0}
              max={cores}
              step={1}
              value={Number(cpuThreads) || 0}
              onChange={(e) => onChangeCpuThreads(Number(e.target.value))}
              className="flex-1 accent-[var(--accent-solid)] cursor-pointer"
            />
          </div>
          <p className="text-[10px] text-ink-muted">
            0 = Auto (keeps 2 cores free so your PC stays responsive).
          </p>
        </div>
      </div>

      <Checkbox
        label="Run CPU generation at lower background priority (recommended)"
        checked={Boolean(lowPriorityCpu)}
        onChange={(e) => onChangeLowPriorityCpu(e.target.checked)}
      />

      {cpuLocked && physicalGpu && (
        <Alert tone="info" compact>
          Locked to CPU by the launcher (<span className="font-mono">run_cpu</span>). Restart with{' '}
          <span className="font-mono">run_gpu</span> to enable NVIDIA CUDA and Voice Studio Pro.
        </Alert>
      )}
    </div>
  )
}
