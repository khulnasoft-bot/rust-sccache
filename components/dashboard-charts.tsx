import { formatCount, formatPercent } from "@/lib/dashboard-format"

/**
 * The control plane exposes current counters, not historical series. These
 * views render the live snapshot only; they never synthesize past values.
 */
export function CacheChart({ hits, misses }: { hits?: number | null; misses?: number | null }) {
  const total = (hits ?? 0) + (misses ?? 0)
  if (total === 0) return <EmptyChart label="No cache lookups recorded" detail="Connect a cache provider to see live hit and miss totals." />

  const rows = [
    { label: "Hits", value: hits ?? 0, bar: "bg-primary" },
    { label: "Misses", value: misses ?? 0, bar: "bg-muted-foreground" },
  ]
  return (
    <div className="flex h-[245px] flex-col justify-center gap-6 px-1" role="img" aria-label="Current cache hit and miss totals">
      {rows.map((row) => (
        <div key={row.label}>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">{row.label}</span>
            <span className="text-[15px] font-semibold tabular-nums">{formatCount(row.value)}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-secondary">
            <div className={`h-full rounded-full ${row.bar}`} style={{ width: `${(row.value / total) * 100}%` }} />
          </div>
          <p className="mt-1.5 text-[10px] text-muted-foreground">{formatPercent((row.value / total) * 100)} of lookups</p>
        </div>
      ))}
      <p className="text-center text-[10px] text-muted-foreground">{formatCount(total)} lookups in the current snapshot</p>
    </div>
  )
}

export function MemoryChart({ cpuPercent, activeEntries }: { cpuPercent?: number | null; activeEntries?: number | null }) {
  if (cpuPercent === null || cpuPercent === undefined) {
    return <EmptyChart label="No memory telemetry available" detail="The memory provider is not connected to this control plane." />
  }
  return (
    <div className="flex h-[190px] flex-col justify-center gap-4 px-1" role="img" aria-label="Current memory-server CPU utilization">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">CPU utilization</span>
        <span className="text-[15px] font-semibold tabular-nums">{formatPercent(cpuPercent)}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-secondary">
        <div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, Math.max(0, cpuPercent))}%` }} />
      </div>
      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
        <span>Active cache entries</span>
        <span className="tabular-nums">{formatCount(activeEntries)}</span>
      </div>
      <p className="text-center text-[10px] text-muted-foreground">Current memory-server snapshot · no historical series</p>
    </div>
  )
}

function EmptyChart({ label, detail }: { label: string; detail: string }) {
  return (
    <div className="flex h-[190px] flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-border bg-background/40 px-4 text-center">
      <p className="text-[12px] font-medium text-foreground">{label}</p>
      <p className="text-[10px] text-muted-foreground">{detail}</p>
    </div>
  )
}
