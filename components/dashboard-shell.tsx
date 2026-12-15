"use client"

import { useMemo, useState } from "react"
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, Bell, Boxes, Box, Braces,
  Check, ChevronDown, CircleHelp, Cloud, Code2, Command, Cpu, Database, Download,
  HardDrive, Layers3, Menu, MoreHorizontal, Plug, Search, Server, Settings2,
  ShieldCheck, SlidersHorizontal, Sparkles, Terminal, X,
} from "lucide-react"
import { CacheChart, MemoryChart } from "./dashboard-charts"
import { events, navigationGroups, workers } from "./dashboard-data"

type IconType = React.ComponentType<{ className?: string; strokeWidth?: number }>

const iconMap: Record<string, IconType> = {
  Overview: Boxes,
  "Cache analytics": Activity,
  "Memory server": Server,
  "Cache storage": Database,
  "Build workers": Cpu,
  "AWS infrastructure": Cloud,
  Integrations: Plug,
  Configurations: SlidersHorizontal,
  Logs: Terminal,
  Alerts: Bell,
  Settings: Settings2,
}

const metricCards = [
  { label: "Cache hit ratio", value: "94.8%", change: "+2.4%", direction: "up", icon: Layers3, note: "vs previous period" },
  { label: "Artifacts cached", value: "128.4k", change: "+8.1%", direction: "up", icon: Box, note: "across all tiers" },
  { label: "Avg. lookup latency", value: "18.2 ms", change: "−3.6 ms", direction: "down", icon: Activity, note: "p50 · last 24 hours" },
  { label: "Build time saved", value: "42.6 hrs", change: "+12.7%", direction: "up", icon: Code2, note: "estimated from cache hits" },
]

const sectionDescriptions: Record<string, string> = {
  "Cache analytics": "Understand artifact reuse, lookup performance, and cache growth.",
  "Memory server": "Inspect the cache service and its configured storage tiers.",
  "Cache storage": "Review the local, shared, and durable storage layers.",
  "Build workers": "Manage the machines connected to your compilation cache.",
  "AWS infrastructure": "View the cloud resources that power your cache cluster.",
  Integrations: "Connect the services that power your development workflow.",
  Configurations: "Generate and review worker-side cache configuration.",
  Logs: "Explore recent control-plane and worker events.",
  Alerts: "Review service health signals and alert policies.",
  Settings: "Manage workspace preferences and access controls.",
}

export function DashboardShell() {
  const [activePage, setActivePage] = useState("Overview")
  const [period, setPeriod] = useState("24 hours")
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [search, setSearch] = useState("")
  const filteredWorkers = useMemo(() => workers.filter((worker) => `${worker.name} ${worker.platform} ${worker.region}`.toLowerCase().includes(search.toLowerCase())), [search])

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
            <span className="flex flex-col"><span className="text-[14px] font-semibold tracking-tight">RustCache</span><span className="text-[11px] text-muted-foreground">memory platform</span></span>
          </button>
          <button className="rounded-md p-1.5 text-muted-foreground hover:bg-accent lg:hidden" onClick={() => setMobileNavOpen(false)} aria-label="Close navigation"><X className="size-4" /></button>
        </div>
        <div className="px-3 pt-4">
          <button className="flex w-full items-center gap-2 rounded-lg border border-border bg-background/60 px-3 py-2 text-left text-xs text-muted-foreground hover:border-primary/40" aria-label="Current workspace: Acme Engineering">
            <span className="flex size-6 items-center justify-center rounded-md bg-secondary text-[10px] font-semibold text-secondary-foreground">AE</span>
            <span className="min-w-0 flex-1"><span className="block truncate font-medium text-foreground">Acme Engineering</span><span className="block text-[10px]">Free workspace</span></span>
            <ChevronDown className="size-3.5" />
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-5">
          {navigationGroups.map((group) => (
            <div className="mb-6" key={group.label}>
              <p className="mb-2 px-2 text-[10px] font-semibold tracking-[0.12em] text-muted-foreground/70">{group.label}</p>
              <div className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const Icon = iconMap[item]
                  const active = item === activePage
                  return <button key={item} onClick={() => navigate(item)} aria-current={active ? "page" : undefined} className={`flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[12px] transition-colors ${active ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/70 hover:text-foreground"}`}><Icon className={`size-4 ${active ? "text-primary" : ""}`} strokeWidth={1.7} /><span className="flex-1 text-left">{item}</span>{item === "Alerts" && <span className="flex size-[18px] items-center justify-center rounded-full bg-secondary text-[10px] text-secondary-foreground">2</span>}</button>
                })}
              </div>
            </div>
          ))}
        </nav>
        <div className="border-t border-border p-3">
          <div className="mb-3 flex items-center gap-2 rounded-md bg-background/50 px-2.5 py-2">
            <span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-40" /><span className="relative inline-flex size-2 rounded-full bg-primary" /></span>
            <span className="flex-1 text-[11px] text-muted-foreground">Demo environment</span><span className="text-[10px] text-primary">active</span>
          </div>
          <button onClick={() => navigate("Settings")} className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground"><CircleHelp className="size-4" /> Help &amp; support</button>
          <button onClick={() => navigate("Settings")} className="mt-1 flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left hover:bg-accent">
            <span className="flex size-7 items-center justify-center rounded-full bg-secondary text-[10px] font-medium text-secondary-foreground">JD</span><span className="min-w-0 flex-1"><span className="block text-[11px] font-medium">Jordan Davis</span><span className="block text-[10px] text-muted-foreground">Admin</span></span><MoreHorizontal className="size-4 text-muted-foreground" />
          </button>
        </div>
      </aside>
      {mobileNavOpen && <button aria-label="Close navigation overlay" onClick={() => setMobileNavOpen(false)} className="fixed inset-0 z-30 bg-background/70 lg:hidden" />}

      <div className="min-h-screen lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-[68px] items-center justify-between border-b border-border bg-background/95 px-4 backdrop-blur sm:px-7">
          <div className="flex items-center gap-3">
            <button className="rounded-md p-2 text-muted-foreground hover:bg-accent lg:hidden" onClick={() => setMobileNavOpen(true)} aria-label="Open navigation"><Menu className="size-4" /></button>
            <div className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex"><span>Acme Engineering</span><span className="text-border">/</span><span className="text-foreground">{activePage}</span></div>
            <span className="text-sm font-medium sm:hidden">{activePage}</span>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <label className="hidden h-8 items-center gap-2 rounded-md border border-border px-2.5 text-muted-foreground sm:flex"><Search className="size-3.5" /><input value={search} onChange={(event) => setSearch(event.target.value)} className="w-28 bg-transparent text-[11px] text-foreground outline-none placeholder:text-muted-foreground" placeholder="Search workers" aria-label="Search workers" /><kbd className="rounded border border-border px-1 py-0.5 text-[9px]">⌘ K</kbd></label>
            <span className="hidden items-center gap-1.5 rounded-md border border-border px-2 py-1.5 text-[10px] text-muted-foreground md:flex"><span className="size-1.5 rounded-full bg-primary" />Demo data</span>
            <button className="relative rounded-md p-2 text-muted-foreground hover:bg-accent" onClick={() => navigate("Alerts")} aria-label="Open alerts"><Bell className="size-4" /><span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-primary" /></button>
            <button className="flex size-7 items-center justify-center rounded-full bg-secondary text-[10px] font-medium text-secondary-foreground" onClick={() => navigate("Settings")} aria-label="Open account settings">JD</button>
          </div>
        </header>

        <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-7 sm:py-8">
          {activePage === "Overview" ? <Overview period={period} setPeriod={setPeriod} /> : <SectionPage title={activePage} description={sectionDescriptions[activePage] ?? "Workspace controls and operational settings."} workers={filteredWorkers} search={search} />}
          <footer className="mt-8 flex flex-col gap-1 border-t border-border pt-4 text-[10px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between"><span>RustCache · Control plane preview</span><span>Sample telemetry for interface preview only · No cloud resources connected</span></footer>
        </main>
      </div>
    </div>
  )
}

function Overview({ period, setPeriod }: { period: string; setPeriod: (period: string) => void }) {
  return <>
    <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div><div className="mb-2 flex items-center gap-2"><span className="rounded border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-medium tracking-wide text-primary">DEVELOPMENT MODE</span><span className="text-[11px] text-muted-foreground">Last updated just now</span></div><h1 className="text-[24px] font-semibold tracking-tight sm:text-[28px]">Good morning, Jordan</h1><p className="mt-1 text-[12px] text-muted-foreground">Here&apos;s what&apos;s happening across your compilation cache.</p></div>
      <div className="flex items-center gap-2"><button className="flex h-8 items-center gap-2 rounded-md border border-border px-2.5 text-[11px] text-muted-foreground hover:bg-accent"><Download className="size-3.5" /><span>Export</span><ChevronDown className="size-3" /></button><button className="flex h-8 items-center gap-2 rounded-md bg-primary px-3 text-[11px] font-medium text-primary-foreground hover:opacity-90"><Sparkles className="size-3.5" />Quick setup</button></div>
    </div>

    <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-border bg-card px-3.5 py-3 sm:items-center"><span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground sm:mt-0"><AlertTriangle className="size-3.5" /></span><p className="text-[11px] leading-5 text-muted-foreground"><span className="font-medium text-foreground">Demo workspace.</span> All figures below are sample telemetry for UI evaluation only. Connect a control plane to see live worker and cache metrics.</p><button className="ml-auto hidden shrink-0 text-[11px] text-primary hover:underline sm:block">Learn more</button></div>

    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {metricCards.map((metric) => {
        const Icon = metric.icon
        return <article key={metric.label} className="rounded-lg border border-border bg-card p-4"><div className="mb-4 flex items-center justify-between"><span className="text-[11px] text-muted-foreground">{metric.label}</span><Icon className="size-4 text-muted-foreground" strokeWidth={1.7} /></div><div className="flex items-end justify-between gap-2"><div><p className="text-[24px] font-semibold tracking-tight tabular-nums">{metric.value}</p><p className="mt-1 text-[10px] text-muted-foreground">{metric.note}</p></div><span className="mb-1 flex items-center gap-0.5 text-[10px] font-medium text-primary">{metric.direction === "up" ? <ArrowUpRight className="size-3" /> : <ArrowDownRight className="size-3" />}{metric.change}</span></div></article>
      })}
    </div>

    <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,0.9fr)]">
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-[13px] font-medium">Cache activity</h2><p className="mt-1 text-[10px] text-muted-foreground">Artifact lookups across all workers</p></div><PeriodSelector period={period} setPeriod={setPeriod} /></div>
        <div className="mb-3 flex items-center gap-4"><span className="flex items-center gap-1.5 text-[10px] text-muted-foreground"><span className="size-2 rounded-full bg-primary" />Hits</span><span className="flex items-center gap-1.5 text-[10px] text-muted-foreground"><span className="size-2 rounded-full bg-muted-foreground" />Misses</span><span className="ml-auto text-[10px] text-muted-foreground">Requests / hour · sample</span></div>
        <CacheChart period={period} />
      </section>
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-5 flex items-start justify-between"><div><h2 className="text-[13px] font-medium">System health</h2><p className="mt-1 text-[10px] text-muted-foreground">Development environment snapshot</p></div><span className="flex items-center gap-1.5 rounded-md border border-primary/25 bg-primary/10 px-2 py-1 text-[10px] text-primary"><Check className="size-3" />Nominal</span></div>
        <div className="flex flex-col gap-4">
          <HealthRow icon={Server} label="Control plane" value="Demo only" status="Not connected" />
          <HealthRow icon={Database} label="Redis · L1" value="Sample" status="Not connected" />
          <HealthRow icon={HardDrive} label="S3 · L2" value="Sample" status="Not connected" />
          <HealthRow icon={Cpu} label="Build workers" value="4 shown" status="Sample data" />
        </div>
        <div className="mt-5 rounded-md border border-border bg-background/50 p-3"><div className="mb-2 flex items-center justify-between"><span className="text-[10px] text-muted-foreground">Cache capacity · sample</span><span className="text-[10px] tabular-nums">68%</span></div><div className="h-1.5 overflow-hidden rounded-full bg-secondary"><div className="h-full w-[68%] rounded-full bg-primary" /></div><p className="mt-2 text-[10px] text-muted-foreground">174 GB of 256 GB allocated</p></div>
      </section>
    </div>

    <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,0.9fr)]">
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex items-center justify-between"><div><h2 className="text-[13px] font-medium">Memory utilization</h2><p className="mt-1 text-[10px] text-muted-foreground">Sample utilization by cache tier</p></div><button className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground">View details <ArrowUpRight className="size-3" /></button></div>
        <div className="mb-2 flex items-center gap-4"><span className="flex items-center gap-1.5 text-[10px] text-muted-foreground"><span className="size-2 rounded-full bg-primary" />Redis · L1</span><span className="flex items-center gap-1.5 text-[10px] text-muted-foreground"><span className="size-2 rounded-full bg-muted-foreground" />Local disk · L0</span></div><MemoryChart />
      </section>
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex items-center justify-between"><div><h2 className="text-[13px] font-medium">Recent activity</h2><p className="mt-1 text-[10px] text-muted-foreground">Latest infrastructure events · sample</p></div><button className="text-[10px] text-primary hover:underline">View logs</button></div>
        <div className="flex flex-col">
          {events.map((event, index) => <div key={event.title} className={`flex gap-3 py-3 ${index < events.length - 1 ? "border-b border-border" : ""}`}><span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">{event.kind === "worker" ? <Cpu className="size-3.5" /> : event.kind === "cache" ? <Layers3 className="size-3.5" /> : <Database className="size-3.5" />}</span><div className="min-w-0 flex-1"><p className="text-[11px] font-medium">{event.title}</p><p className="mt-0.5 truncate text-[10px] text-muted-foreground">{event.detail}</p></div><span className="shrink-0 pt-0.5 text-[9px] text-muted-foreground">{event.time}</span></div>)}
        </div>
      </section>
    </div>
    <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5"><div className="mb-4 flex items-center justify-between"><div><h2 className="text-[13px] font-medium">Cache tiers</h2><p className="mt-1 text-[10px] text-muted-foreground">Configured architecture · demo</p></div><button className="text-[10px] text-primary hover:underline">Configure</button></div><div className="grid grid-cols-3 gap-2"><Tier icon={HardDrive} label="L0 · Local" detail="NVMe disk" capacity="42 / 64 GB" /><Tier icon={Layers3} label="L1 · Shared" detail="Redis / Valkey" capacity="82 / 128 GB" /><Tier icon={Database} label="L2 · Durable" detail="Amazon S3" capacity="2.4 / 10 TB" /></div></section>
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5"><div className="mb-4 flex items-center justify-between"><div><h2 className="text-[13px] font-medium">Build workers</h2><p className="mt-1 text-[10px] text-muted-foreground">4 sample workers · 3 healthy</p></div><button className="text-[10px] text-primary hover:underline">View workers</button></div><div className="flex flex-col gap-3">{workers.slice(0, 3).map((worker) => <div className="flex items-center gap-2.5" key={worker.name}><span className="flex size-7 items-center justify-center rounded-md bg-secondary"><Cpu className="size-3.5 text-muted-foreground" /></span><span className="min-w-0 flex-1"><span className="block truncate text-[11px] font-medium">{worker.name}</span><span className="block text-[10px] text-muted-foreground">{worker.platform} · {worker.region}</span></span><span className="flex items-center gap-1.5 text-[10px] text-primary"><span className="size-1.5 rounded-full bg-primary" />{worker.load}</span></div>)}</div></section>
    </div>
  </>
}

function PeriodSelector({ period, setPeriod }: { period: string; setPeriod: (period: string) => void }) {
  return <div className="flex rounded-md border border-border p-0.5" role="group" aria-label="Chart time range">{["1 hour", "24 hours", "7 days"].map((range) => <button key={range} onClick={() => setPeriod(range)} aria-pressed={period === range} className={`rounded px-2 py-1 text-[10px] transition-colors ${period === range ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground"}`}>{range}</button>)}</div>
}

function HealthRow({ icon: Icon, label, value, status }: { icon: IconType; label: string; value: string; status: string }) {
  return <div className="flex items-center gap-2.5"><span className="flex size-7 items-center justify-center rounded-md bg-secondary text-muted-foreground"><Icon className="size-3.5" /></span><span className="flex-1 text-[11px]">{label}</span><span className="text-[10px] text-muted-foreground">{value}</span><span className="h-1 w-1 rounded-full bg-muted-foreground" aria-hidden="true" /><span className="w-[76px] text-right text-[10px] text-muted-foreground">{status}</span></div>
}

function Tier({ icon: Icon, label, detail, capacity }: { icon: IconType; label: string; detail: string; capacity: string }) {
  return <div className="rounded-md border border-border bg-background/50 p-2.5 sm:p-3"><div className="mb-2 flex items-center gap-1.5"><Icon className="size-3.5 text-primary" /><span className="truncate text-[10px] font-medium">{label}</span></div><p className="truncate text-[10px] text-muted-foreground">{detail}</p><p className="mt-2 truncate text-[10px] tabular-nums text-foreground">{capacity}</p></div>
}

function SectionPage({ title, description, workers: filteredWorkers, search }: { title: string; description: string; workers: typeof workers; search: string }) {
  const [period, setPeriod] = useState("24 hours")
  const isWorkers = title === "Build workers"
  const isAnalytics = title === "Cache analytics"
  const isServer = title === "Memory server"
  const isStorage = title === "Cache storage"
  const isAws = title === "AWS infrastructure"
  const isIntegrations = title === "Integrations"
  const isConfigs = title === "Configurations"
  const isLogs = title === "Logs"
  const isAlerts = title === "Alerts"
  const panels = isServer
    ? [{ icon: Activity, title: "Service state", value: "Disconnected", detail: "No control plane attached" }, { icon: Cpu, title: "CPU utilization", value: "—", detail: "Live telemetry unavailable" }, { icon: Layers3, title: "Cache entries", value: "—", detail: "Waiting for cache telemetry" }, { icon: Activity, title: "Service uptime", value: "—", detail: "No service connected" }]
    : isStorage
      ? [{ icon: HardDrive, title: "L0 · Local disk", value: "Not connected", detail: "Worker-local cache" }, { icon: Layers3, title: "L1 · Redis / Valkey", value: "Not connected", detail: "Shared in-memory cache" }, { icon: Database, title: "L2 · Amazon S3", value: "Not connected", detail: "Durable artifact storage" }]
      : isAws
        ? [{ icon: Cloud, title: "AWS account", value: "Not connected", detail: "Configure AWS workload identity" }, { icon: Server, title: "EC2 instances", value: "—", detail: "No AWS inventory available" }, { icon: Database, title: "S3 buckets", value: "—", detail: "No bucket telemetry available" }, { icon: Layers3, title: "ElastiCache", value: "—", detail: "No cache cluster connected" }]
        : isIntegrations
          ? [{ icon: Database, title: "Neon PostgreSQL", value: "Not connected", detail: "Application metadata database" }, { icon: Layers3, title: "Upstash Redis", value: "Not connected", detail: "Rate limits and coordination" }, { icon: Box, title: "Vercel Blob", value: "Not connected", detail: "Reports and generated exports" }, { icon: Activity, title: "Vercel Analytics", value: "Available", detail: "Enabled for production deployments" }]
          : isConfigs
            ? [{ icon: Code2, title: "Cargo configuration", value: "Ready to generate", detail: "Worker-specific .cargo/config.toml" }, { icon: Terminal, title: "Environment template", value: "Ready to generate", detail: "No secrets included in public output" }, { icon: Braces, title: "Cache compatibility", value: "Upstream native config", detail: "No custom daemon protocol" }]
            : isAlerts
              ? [{ icon: ShieldCheck, title: "Control plane status", value: "Not connected", detail: "Alert rules activate with live telemetry" }, { icon: Cpu, title: "Worker health", value: "Demo only", detail: "Connect workers for heartbeat alerts" }]
              : [{ icon: Settings2, title: "Workspace", value: "Acme Engineering", detail: "Development environment" }, { icon: ShieldCheck, title: "Access control", value: "Admin", detail: "Authentication not configured in preview" }]
  const Icon = iconMap[title] ?? Command

  return <>
    <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><div className="mb-2 flex items-center gap-2"><span className="rounded border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-medium tracking-wide text-primary">DEVELOPMENT MODE</span><span className="text-[11px] text-muted-foreground">Preview</span></div><h1 className="flex items-center gap-2.5 text-[24px] font-semibold tracking-tight sm:text-[28px]"><Icon className="size-6 text-primary" strokeWidth={1.7} />{title}</h1><p className="mt-1 text-[12px] text-muted-foreground">{description}</p></div><span className="flex w-fit items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-[10px] text-muted-foreground"><span className="size-1.5 rounded-full bg-muted-foreground" />Control plane disconnected</span></div>
    <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-border bg-card px-3.5 py-3"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><p className="text-[11px] leading-5 text-muted-foreground"><span className="font-medium text-foreground">No production connection.</span> This panel is a development interface. Values requiring live AWS, worker, or cache telemetry are shown as disconnected rather than estimated.</p></div>
    {isWorkers ? <section className="overflow-hidden rounded-lg border border-border bg-card"><div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-[13px] font-medium">Registered workers</h2><p className="mt-1 text-[10px] text-muted-foreground">Sample worker records for layout review</p></div><span className="w-fit rounded-md border border-border px-2 py-1 text-[10px] text-muted-foreground">{filteredWorkers.length} shown · demo</span></div><div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left"><thead><tr className="border-b border-border text-[10px] text-muted-foreground"><th className="px-4 py-3 font-medium">WORKER</th><th className="px-4 py-3 font-medium">PLATFORM</th><th className="px-4 py-3 font-medium">COMPILER</th><th className="px-4 py-3 font-medium">CPU</th><th className="px-4 py-3 font-medium">HEARTBEAT</th><th className="px-4 py-3 font-medium">STATUS</th></tr></thead><tbody>{filteredWorkers.map((worker) => <tr key={worker.name} className="border-b border-border last:border-0"><td className="px-4 py-3"><span className="flex items-center gap-2 text-[11px] font-medium"><Cpu className="size-3.5 text-muted-foreground" />{worker.name}</span><span className="ml-[22px] text-[10px] text-muted-foreground">{worker.region}</span></td><td className="px-4 py-3 text-[10px] text-muted-foreground">{worker.platform}</td><td className="px-4 py-3 font-mono text-[10px] text-muted-foreground">{worker.version}</td><td className="px-4 py-3 text-[10px] tabular-nums">{worker.load}</td><td className="px-4 py-3 text-[10px] text-muted-foreground">{worker.seen}</td><td className="px-4 py-3"><span className="flex items-center gap-1.5 text-[10px] text-muted-foreground"><span className="size-1.5 rounded-full bg-muted-foreground" />{worker.status} · sample</span></td></tr>)}</tbody></table>{filteredWorkers.length === 0 && <p className="p-6 text-center text-xs text-muted-foreground">No sample workers match {search}.</p>}</div></section> : null}
    {isAnalytics ? <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,0.9fr)]"><section className="rounded-lg border border-border bg-card p-4 sm:p-5"><div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-[13px] font-medium">Cache activity</h2><p className="mt-1 text-[10px] text-muted-foreground">Sample cache hits and misses</p></div><PeriodSelector period={period} setPeriod={setPeriod} /></div><CacheChart /></section><section className="rounded-lg border border-border bg-card p-4 sm:p-5"><h2 className="text-[13px] font-medium">Latency percentiles</h2><p className="mt-1 text-[10px] text-muted-foreground">Sample lookup latency</p><div className="mt-5 flex flex-col gap-4">{[["P50", "18.2 ms"], ["P95", "46.7 ms"], ["P99", "82.1 ms"]].map(([label, value]) => <div key={label} className="flex items-center justify-between border-b border-border pb-3 last:border-0"><span className="text-[11px] text-muted-foreground">{label}</span><span className="text-[15px] font-semibold tabular-nums">{value}</span></div>)}</div></section><section className="rounded-lg border border-border bg-card p-4 sm:p-5 xl:col-span-2"><div className="mb-3 flex items-center justify-between"><div><h2 className="text-[13px] font-medium">Memory and storage growth</h2><p className="mt-1 text-[10px] text-muted-foreground">Sample utilization by tier</p></div><span className="text-[10px] text-muted-foreground">Illustrative series</span></div><MemoryChart /></section></div> : null}
    {(isServer || isStorage || isAws || isIntegrations || isConfigs || isAlerts || (!isWorkers && !isAnalytics && !isLogs)) && <><div className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${panels.length === 3 ? "xl:grid-cols-3" : "xl:grid-cols-4"}`}>{panels.map((panel) => { const PanelIcon = panel.icon; return <article key={panel.title} className="rounded-lg border border-border bg-card p-4"><div className="mb-4 flex items-center justify-between"><span className="text-[11px] text-muted-foreground">{panel.title}</span><PanelIcon className="size-4 text-muted-foreground" /></div><p className="text-[16px] font-medium">{panel.value}</p><p className="mt-1 text-[10px] text-muted-foreground">{panel.detail}</p></article> })}</div><section className="mt-4 rounded-lg border border-border bg-card p-4 sm:p-5"><div className="mb-3 flex items-center justify-between"><div><h2 className="text-[13px] font-medium">{isServer ? "Cache tier configuration" : isAws ? "Infrastructure posture" : isIntegrations ? "Connection status" : isConfigs ? "Supported outputs" : isAlerts ? "Alert policy status" : "Recent activity"}</h2><p className="mt-1 text-[10px] text-muted-foreground">{isServer ? "Upstream-compatible multi-level storage chain" : "No live provider connection has been made in this workspace"}</p></div><span className="rounded border border-border px-2 py-1 text-[10px] text-muted-foreground">Not connected</span></div><div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">{(isServer || isStorage ? ["L0 · Local worker disk", "L1 · Redis-compatible cache", "L2 · Amazon S3 artifacts"] : isAws ? ["Private VPC networking", "IAM workload roles", "CloudWatch telemetry"] : isIntegrations ? ["Neon · metadata persistence", "Upstash · app coordination", "Blob · downloadable reports"] : isConfigs ? ["Cargo .cargo/config.toml", "Worker environment template", "GitHub Actions snippet"] : isAlerts ? ["Service availability", "Worker heartbeats", "Cache capacity"] : ["Recent registrations", "Cache events", "Worker heartbeats"]).map((item) => <div key={item} className="flex items-center gap-2.5 rounded-md border border-border bg-background/50 p-3"><span className="flex size-7 items-center justify-center rounded-md bg-secondary text-muted-foreground"><Check className="size-3.5" /></span><span className="text-[11px]">{item}</span></div>)}</div></section></>}
    {isLogs && <section className="overflow-hidden rounded-lg border border-border bg-card"><div className="border-b border-border p-4"><h2 className="text-[13px] font-medium">Recent events</h2><p className="mt-1 text-[10px] text-muted-foreground">Sample event stream · live logs require a connected control plane</p></div>{events.map((event, index) => <div key={`${event.title}-${index}`} className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-0"><span className="font-mono text-[10px] text-muted-foreground">{event.time}</span><span className="size-1.5 rounded-full bg-muted-foreground" /><span className="text-[11px] font-medium">{event.title}</span><span className="hidden text-[10px] text-muted-foreground sm:block">{event.detail}</span><span className="ml-auto rounded border border-border px-1.5 py-0.5 text-[9px] text-muted-foreground">SAMPLE</span></div>)}</section>}
  </>
}
