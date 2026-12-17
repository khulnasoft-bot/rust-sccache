"use client"

import { useMemo, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import {
  Activity, Bell, Box, Braces, ChevronDown, CircleHelp, Cpu, Database,
  HardDrive, Layers3, Menu, MoreHorizontal, RefreshCw, Search, Server, X,
} from "lucide-react"
import type { DashboardSnapshot, ProviderStatus, StorageTier, WorkerRecord } from "@/lib/control-plane"
import { formatBytes, formatCount, formatMs, formatRatio, formatTimestamp } from "@/lib/dashboard-format"
import { CacheChart, MemoryChart } from "./dashboard-charts"
import { navigationGroups, IconType, iconMap } from "./dashboard-data"
import { ConnectionBanner, StatusPill, connectionLabel } from "./dashboard-status"
import { EventsPanel, SectionPage, providerStatus } from "./dashboard-sections"

function tierIcon(name: string): IconType {
  if (name === "L0") return HardDrive
  if (name === "L1") return Layers3
  return Database
}

function statusText(status: string | undefined): string {
  return status ? status.replaceAll("_", " ") : "—"
}

export function DashboardShell({ snapshot }: { snapshot: DashboardSnapshot }) {
  const router = useRouter()
  const [isRefreshing, startRefresh] = useTransition()
  const [activePage, setActivePage] = useState("Overview")
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [search, setSearch] = useState("")
  const filteredWorkers = useMemo(() => {
    const query = search.trim().toLowerCase()
    return (snapshot.workers?.items ?? []).filter((worker) => !query || `${worker.hostname} ${worker.operating_system} ${worker.architecture} ${worker.compiler_version ?? ""}`.toLowerCase().includes(query))
  }, [snapshot.workers, search])
  const connection = connectionLabel(snapshot)

  function navigate(page: string) {
    setActivePage(page)
    setMobileNavOpen(false)
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-[248px] flex-col border-r border-border bg-sidebar transition-transform duration-200 lg:translate-x-0 ${mobileNavOpen ? "translate-x-0" : "-translate-x-full"}`} aria-label="Main navigation">
        <div className="flex h-[68px] items-center justify-between border-b border-border px-5">
          <button onClick={() => navigate("Overview")} className="flex items-center gap-3 text-left" aria-label="RustCache home">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Braces className="size-[18px]" /></span>
            <span className="flex flex-col"><span className="text-[14px] font-semibold tracking-tight">RustCache</span><span className="text-[11px] text-muted-foreground">control plane</span></span>
          </button>
          <button className="rounded-md p-1.5 text-muted-foreground hover:bg-accent lg:hidden" onClick={() => setMobileNavOpen(false)} aria-label="Close navigation"><X className="size-4" /></button>
        </div>
        <div className="px-3 pt-4">
          <div className="flex w-full items-center gap-2 rounded-lg border border-border bg-background/60 px-3 py-2 text-left text-xs text-muted-foreground">
            <span className="flex size-6 items-center justify-center rounded-md bg-secondary text-[10px] font-semibold text-secondary-foreground">RC</span>
            <span className="min-w-0 flex-1"><span className="block truncate font-medium text-foreground">RustCache workspace</span><span className="block text-[10px]">Control plane</span></span>
            <ChevronDown className="size-3.5" />
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-5">
          {navigationGroups.map((group) => (
            <div className="mb-6" key={group.label}>
              <p className="mb-2 px-2 text-[10px] font-semibold tracking-[0.12em] text-muted-foreground/70">{group.label}</p>
              <div className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const Icon = iconMap[item]
                  const active = item === activePage
                  return <button key={item} onClick={() => navigate(item)} aria-current={active ? "page" : undefined} className={`flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[12px] transition-colors ${active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/70 hover:text-foreground"}`}><Icon className={`size-4 ${active ? "text-primary" : ""}`} strokeWidth={1.7} /><span className="flex-1 text-left">{item}</span></button>
                })}
              </div>
            </div>
          ))}
        </nav>
        <div className="border-t border-border p-3">
          <div className="mb-3 flex items-center gap-2 rounded-md bg-background/50 px-2.5 py-2">
            <span className={`size-2 rounded-full ${snapshot.connected ? "bg-primary" : "bg-muted-foreground"}`} />
            <span className="flex-1 text-[11px] text-muted-foreground">Control plane</span><span className="text-[10px] text-primary">{connection}</span>
          </div>
          <button onClick={() => navigate("Settings")} className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground"><CircleHelp className="size-4" /> Help &amp; support</button>
          <button onClick={() => navigate("Settings")} className="mt-1 flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left hover:bg-accent">
            <span className="flex items-center gap-2.5"><span className="flex size-7 items-center justify-center rounded-full bg-secondary text-[10px] font-medium text-secondary-foreground">AD</span><span className="flex flex-col"><span className="text-[11px] font-medium">Admin access</span><span className="text-[10px] text-muted-foreground">Server-side token</span></span></span>
            <MoreHorizontal className="size-4 text-muted-foreground" />
          </button>
        </div>
      </aside>
      {mobileNavOpen && <button aria-label="Close navigation overlay" onClick={() => setMobileNavOpen(false)} className="fixed inset-0 z-30 bg-background/70 lg:hidden" />}

      <div className="min-h-screen lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-[68px] items-center justify-between border-b border-border bg-background/95 px-4 backdrop-blur sm:px-7">
          <div className="flex items-center gap-3">
            <button className="rounded-md p-2 text-muted-foreground hover:bg-accent lg:hidden" onClick={() => setMobileNavOpen(true)} aria-label="Open navigation"><Menu className="size-4" /></button>
            <div className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex"><span>RustCache</span><span className="text-border">/</span><span className="text-foreground">{activePage}</span></div>
            <span className="text-sm font-medium sm:hidden">{activePage}</span>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <label className="hidden h-8 items-center gap-2 rounded-md border border-border px-2.5 text-muted-foreground sm:flex"><Search className="size-3.5" /><input value={search} onChange={(event) => setSearch(event.target.value)} className="w-28 bg-transparent text-[11px] text-foreground outline-none placeholder:text-muted-foreground" placeholder="Search workers" aria-label="Search workers" /><kbd className="rounded border border-border px-1 py-0.5 text-[9px]">⌘ K</kbd></label>
            <span className="hidden items-center gap-1.5 rounded-md border border-border px-2 py-1.5 text-[10px] text-muted-foreground md:flex"><span className={`size-1.5 rounded-full ${snapshot.connected ? "bg-primary" : "bg-muted-foreground"}`} />{connection}</span>
            <button className="relative rounded-md p-2 text-muted-foreground hover:bg-accent" onClick={() => navigate("Alerts")} aria-label="Open alerts"><Bell className="size-4" /></button>
            <button className="flex size-7 items-center justify-center rounded-full bg-secondary text-[10px] font-medium text-secondary-foreground" onClick={() => navigate("Settings")} aria-label="Open account settings">AD</button>
          </div>
        </header>

        <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-7 sm:py-8">
          {activePage === "Overview"
            ? <Overview snapshot={snapshot} workers={filteredWorkers} onNavigate={navigate} isRefreshing={isRefreshing} onRefresh={() => startRefresh(() => router.refresh())} />
            : <SectionPage title={activePage} snapshot={snapshot} search={search} onNavigate={navigate} isRefreshing={isRefreshing} onRefresh={() => startRefresh(() => router.refresh())} />}
          <footer className="mt-8 flex flex-col gap-1 border-t border-border pt-4 text-[10px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between"><span>RustCache · control-plane dashboard</span><span>{snapshot.connected ? `Live data · ${formatTimestamp(snapshot.generatedAt)}` : "No control plane connected · no sample values shown"}</span></footer>
        </main>
      </div>
    </div>
  )
}

type OverviewProps = {
  snapshot: DashboardSnapshot
  workers: WorkerRecord[]
  onNavigate: (page: string) => void
  isRefreshing: boolean
  onRefresh: () => void
}

function Overview({ snapshot, workers, onNavigate, isRefreshing, onRefresh }: OverviewProps) {
  const cache = snapshot.cacheStats
  const dashboard = snapshot.dashboard
  const events = snapshot.events?.items ?? []
  const tiers: StorageTier[] = snapshot.storage?.tiers ?? []
  const configured = dashboard?.providers.filter((provider: ProviderStatus) => provider.configured).length ?? 0
  const metricCards = [
    { label: "Cache hit ratio", value: formatRatio(cache?.hit_ratio ?? dashboard?.cache.hit_ratio), note: "Current cache snapshot", icon: Layers3 },
    { label: "Artifacts cached", value: formatCount(cache?.artifacts), note: "Cache provider total", icon: Box },
    { label: "Lookup latency · p50", value: formatMs(cache?.lookup_latency_ms?.p50 ?? dashboard?.cache.lookup_latency_ms), note: "Current snapshot", icon: Activity },
    { label: "Registered workers", value: formatCount(dashboard?.workers.registered), note: "Non-revoked workers", icon: Cpu },
  ]

  return <>
    <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <div className="mb-2 flex items-center gap-2"><span className="rounded border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-medium tracking-wide text-primary">{connectionLabel(snapshot).toUpperCase()}</span><span className="text-[11px] text-muted-foreground">{formatTimestamp(snapshot.generatedAt)}</span></div>
        <h1 className="text-[24px] font-semibold tracking-tight sm:text-[28px]">Cache overview</h1>
        <p className="mt-1 text-[12px] text-muted-foreground">{snapshot.connected ? "Live state of your compilation cache and build workers." : "Connect a control plane to see live cache and worker state."}</p>
      </div>
      <div className="flex items-center gap-2">
        <button onClick={onRefresh} disabled={isRefreshing} className="flex h-8 items-center gap-2 rounded-md border border-border px-2.5 text-[11px] text-muted-foreground hover:bg-accent disabled:opacity-50"><RefreshCw className={`size-3.5 ${isRefreshing ? "animate-spin" : ""}`} /><span>Refresh</span></button>
        <button onClick={() => onNavigate("Build workers")} className="flex h-8 items-center gap-2 rounded-md bg-primary px-3 text-[11px] font-medium text-primary-foreground hover:opacity-90"><Cpu className="size-3.5" />View workers</button>
      </div>
    </div>

    <ConnectionBanner snapshot={snapshot} />

    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {metricCards.map((metric) => {
        const Icon = metric.icon
        return <article key={metric.label} className="rounded-lg border border-border bg-card p-4"><div className="mb-4 flex items-center justify-between"><span className="text-[11px] text-muted-foreground">{metric.label}</span><Icon className="size-4 text-muted-foreground" strokeWidth={1.7} /></div><div><p className="text-[24px] font-semibold tracking-tight tabular-nums">{metric.value}</p><p className="mt-1 text-[10px] text-muted-foreground">{metric.note}</p></div></article>
      })}
    </div>

    <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,0.9fr)]">
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-[13px] font-medium">Cache lookups</h2><p className="mt-1 text-[10px] text-muted-foreground">Current hit and miss totals · no historical series</p></div><StatusPill live={cache?.connected === true} label={statusText(cache?.status)} /></div>
        <div className="mb-3 flex items-center gap-4"><span className="flex items-center gap-1.5 text-[10px] text-muted-foreground"><span className="size-2 rounded-full bg-primary" />Hits</span><span className="flex items-center gap-1.5 text-[10px] text-muted-foreground"><span className="size-2 rounded-full bg-muted-foreground" />Misses</span></div>
        <CacheChart hits={cache?.hits ?? dashboard?.cache.hits} misses={cache?.misses ?? dashboard?.cache.misses} />
      </section>
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-5 flex items-start justify-between"><div><h2 className="text-[13px] font-medium">System health</h2><p className="mt-1 text-[10px] text-muted-foreground">Control-plane snapshot</p></div><StatusPill live={snapshot.connected} label={connectionLabel(snapshot)} /></div>
        <div className="flex flex-col gap-4">
          <HealthRow icon={Server} label="Control plane" value={snapshot.health?.version ? `v${snapshot.health.version}` : statusText(snapshot.ready?.status)} status={connectionLabel(snapshot)} />
          <HealthRow icon={Database} label="Redis · L1" value={statusText(providerStatus(snapshot, "aws_cache")?.status)} status={providerStatus(snapshot, "aws_cache")?.configured ? "Configured" : "Not configured"} />
          <HealthRow icon={HardDrive} label="S3 · L2" value={statusText(providerStatus(snapshot, "aws_s3")?.status)} status={providerStatus(snapshot, "aws_s3")?.configured ? "Configured" : "Not configured"} />
          <HealthRow icon={Cpu} label="Build workers" value={formatCount(dashboard?.workers.registered)} status={`${formatCount(dashboard?.workers.healthy)} healthy`} />
        </div>
        <div className="mt-5 rounded-md border border-border bg-background/50 p-3"><div className="flex items-center justify-between"><span className="text-[10px] text-muted-foreground">Providers configured</span><span className="text-[10px] tabular-nums">{configured} / {dashboard?.providers.length ?? 0}</span></div></div>
      </section>
    </div>

    <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,0.9fr)]">
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex items-center justify-between"><div><h2 className="text-[13px] font-medium">Memory server</h2><p className="mt-1 text-[10px] text-muted-foreground">Current provider utilization</p></div><button className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground" onClick={() => onNavigate("Memory server")}>View details</button></div>
        <MemoryChart cpuPercent={snapshot.memoryStats?.cpu_percent} activeEntries={snapshot.memoryStats?.active_entries} />
      </section>
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex items-center justify-between"><div><h2 className="text-[13px] font-medium">Recent activity</h2><p className="mt-1 text-[10px] text-muted-foreground">Latest control-plane audit events</p></div><button className="text-[10px] text-primary hover:underline" onClick={() => onNavigate("Logs")}>View logs</button></div>
        <EventsPanel events={events.slice(0, 4)} showHeader={false} emptyLabel="No audit events recorded yet." />
      </section>
    </div>

    <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex items-center justify-between"><div><h2 className="text-[13px] font-medium">Cache tiers</h2><p className="mt-1 text-[10px] text-muted-foreground">Storage providers reported by the control plane</p></div><button className="text-[10px] text-primary hover:underline" onClick={() => onNavigate("Cache storage")}>Configure</button></div>
        {tiers.length > 0
          ? <div className="grid grid-cols-3 gap-2">{tiers.map((tier) => <Tier key={tier.name} icon={tierIcon(tier.name)} label={`${tier.name} · ${tier.provider}`} detail={statusText(tier.status)} capacity={formatBytes(tier.bytes_used)} />)}</div>
          : <p className="rounded-md border border-dashed border-border bg-background/40 p-6 text-center text-[11px] text-muted-foreground">No storage tiers reported.</p>}
      </section>
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex items-center justify-between"><div><h2 className="text-[13px] font-medium">Build workers</h2><p className="mt-1 text-[10px] text-muted-foreground">{formatCount(dashboard?.workers.registered)} registered · {formatCount(dashboard?.workers.healthy)} healthy</p></div><button className="text-[10px] text-primary hover:underline" onClick={() => onNavigate("Build workers")}>View workers</button></div>
        {workers.length > 0
          ? <div className="flex flex-col gap-3">{workers.slice(0, 3).map((worker) => <div className="flex items-center gap-2.5" key={worker.id}><span className="flex size-7 items-center justify-center rounded-md bg-secondary"><Cpu className="size-3.5 text-muted-foreground" /></span><span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-medium">{worker.hostname}</span><span className="block text-[10px] text-muted-foreground">{worker.operating_system} · {worker.architecture}</span></span><span className="flex items-center gap-1.5 text-[10px] text-muted-foreground"><span className={`size-1.5 rounded-full ${worker.status === "healthy" ? "bg-primary" : "bg-muted-foreground"}`} />{worker.status}</span></div>)}</div>
          : <p className="rounded-md border border-dashed border-border bg-background/40 p-6 text-center text-[11px] text-muted-foreground">No workers registered yet.</p>}
      </section>
    </div>
  </>
}

function HealthRow({ icon: Icon, label, value, status }: { icon: IconType; label: string; value: string; status: string }) {
  return <div className="flex items-center gap-2.5"><span className="flex size-7 items-center justify-center rounded-md bg-secondary text-muted-foreground"><Icon className="size-3.5" /></span><span className="flex-1 text-[11px]">{label}</span><span className="text-[10px] text-muted-foreground">{value}</span><span className="h-1 w-1 rounded-full bg-muted-foreground" aria-hidden="true" /><span className="w-[76px] text-right text-[10px] text-muted-foreground">{status}</span></div>
}

function Tier({ icon: Icon, label, detail, capacity }: { icon: IconType; label: string; detail: string; capacity: string }) {
  return <div className="rounded-md border border-border bg-background/50 p-2.5 sm:p-3"><div className="mb-2 flex items-center gap-1.5"><Icon className="size-3.5 text-primary" /><span className="truncate text-[10px] font-medium">{label}</span></div><p className="truncate text-[10px] text-muted-foreground">{detail}</p><p className="mt-2 truncate text-[10px] tabular-nums text-foreground">{capacity}</p></div>
}
