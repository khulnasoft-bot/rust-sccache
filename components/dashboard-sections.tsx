"use client"

import { useState } from "react"
import {
  Activity, AlertTriangle, Box, Check, Cloud, Code2, Command, Cpu, Database, HardDrive,
  Layers3, Plug, Server, Settings2, ShieldCheck, SlidersHorizontal, Terminal,
} from "lucide-react"
import type {
  AuditEvent, DashboardSnapshot, ProjectRecord, ProviderStatus, StorageTier,
} from "@/lib/control-plane"
import { formatBytes, formatCount, formatPercent, formatTimestamp } from "@/lib/dashboard-format"
import { postJson } from "@/lib/worker-client"
import { CacheChart, MemoryChart } from "./dashboard-charts"
import { ConnectionBanner, StatusPill, connectionLabel } from "./dashboard-status"
import { IconType, iconMap } from "./dashboard-data"
import { WorkersPanel } from "./worker-management"
import { AlertsPanel, ConfigurationPanel, SettingsPanel } from "./operational-panels"

type Panel = { icon: IconType; title: string; value: string; detail: string }

export function providerStatus(snapshot: DashboardSnapshot, name: string): ProviderStatus | undefined {
  return snapshot.dashboard?.providers.find((provider) => provider.name === name)
}

export function formatUptime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "—"
  if (seconds < 60) return `${Math.round(seconds)}s`
  if (seconds < 3_600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86_400) return `${Math.floor(seconds / 3_600)}h`
  return `${Math.floor(seconds / 86_400)}d`
}

function tierIcon(name: string): IconType {
  if (name === "L0") return HardDrive
  if (name === "L1") return Layers3
  return Database
}

function panelsFor(title: string, snapshot: DashboardSnapshot): Panel[] {
  const memory = snapshot.memoryStats
  const dashboard = snapshot.dashboard
  const tiers = snapshot.storage?.tiers ?? []
  const registered = dashboard?.workers.registered
  const healthy = dashboard?.workers.healthy
  const integrations = snapshot.integrations?.items ?? []

  if (title === "Memory server") {
    return [
      { icon: Activity, title: "Service state", value: snapshot.cacheHealth?.status ?? "—", detail: `Provider: ${snapshot.cacheHealth?.provider ?? "none"}` },
      { icon: Cpu, title: "CPU utilization", value: formatPercent(memory?.cpu_percent), detail: "Current memory-server snapshot" },
      { icon: Layers3, title: "Cache entries", value: formatCount(memory?.active_entries), detail: "Active entries" },
      { icon: Activity, title: "Service uptime", value: formatUptime(memory?.uptime_seconds), detail: "Since last restart" },
    ]
  }
  if (title === "Cache storage") {
    const tiers = snapshot.storage?.tiers ?? []
    if (tiers.length === 0) return [{ icon: Database, title: "Storage tiers", value: "—", detail: "No storage providers reported" }]
    return tiers.map((tier) => ({ icon: tierIcon(tier.name), title: `${tier.name} · ${tier.provider}`, value: tier.status, detail: formatBytes(tier.bytes_used) }))
  }
  if (title === "AWS infrastructure") {
    const aws = snapshot.aws
    return [
      { icon: Cloud, title: "AWS account", value: aws?.connected ? "Connected via OIDC" : "Not connected", detail: aws?.status ?? "No AWS provider configured" },
      { icon: Server, title: "EC2 instances", value: aws?.services.ec2 ? formatCount(aws.instances.length) : "—", detail: aws?.details.ec2 ?? "Inventory unavailable" },
      { icon: Database, title: "S3 buckets", value: aws?.services.s3 ? (aws.objectCount === null ? formatCount(aws.buckets.length) : formatCount(aws.objectCount)) : "—", detail: aws?.details.s3 ?? "Bucket inventory unavailable" },
      { icon: Layers3, title: "ElastiCache", value: aws?.services.elasticache ? formatCount(aws.cacheClusters.length) : "—", detail: aws?.details.elasticache ?? "Cluster inventory unavailable" },
    ]
  }
  if (title === "Integrations") {
    if (integrations.length === 0) return [{ icon: Plug, title: "Integrations", value: "—", detail: "No integration state reported" }]
    return integrations.map((item) => ({
      icon: item.name.includes("neon") || item.name.includes("aurora") || item.name.includes("dynamodb") ? Database : item.name.includes("s3") ? HardDrive : item.name.includes("opensearch") ? Activity : Layers3,
      title: item.name,
      value: item.connected ? "Connected" : (item.status === "configured_no_telemetry" ? "Configured" : "Not connected"),
      detail: item.purpose,
    }))
  }
  if (title === "Configurations") {
    return [
      { icon: Code2, title: "Control plane", value: connectionLabel(snapshot), detail: "Exports are generated server-side" },
      { icon: Terminal, title: "Worker env", value: "No secrets", detail: "Variable names only" },
      { icon: Box, title: "Cache providers", value: formatCount(dashboard?.providers.length), detail: "Reported by the control plane" },
      { icon: Settings2, title: "Storage tiers", value: formatCount(tiers.length), detail: "Reported by storage status" },
    ]
  }
  if (title === "Alerts") {
    return [
      { icon: ShieldCheck, title: "Control plane status", value: connectionLabel(snapshot), detail: "Admin API availability" },
      { icon: Cpu, title: "Worker health", value: `${formatCount(healthy)} / ${formatCount(registered)}`, detail: "Healthy of registered workers" },
      { icon: Layers3, title: "Cache provider", value: snapshot.cacheHealth?.status ?? "—", detail: "Reported by cache health" },
    ]
  }
  return [
    { icon: Settings2, title: "Workspace", value: "Control plane", detail: "Configuration lives on the server" },
    { icon: ShieldCheck, title: "Access control", value: connectionLabel(snapshot), detail: "Admin token is never sent to the browser" },
  ]
}

function infoFor(title: string, snapshot: DashboardSnapshot): { title: string; subtitle: string; items: string[] } {
  const tiers: StorageTier[] = snapshot.storage?.tiers ?? []
  const integrations = snapshot.integrations?.items ?? []
  const events = snapshot.events?.items ?? []
  const registered = snapshot.dashboard?.workers.registered
  const healthy = snapshot.dashboard?.workers.healthy

  if (title === "Memory server" || title === "Cache storage") {
    return {
      title: "Cache tier configuration",
      subtitle: "Upstream-compatible multi-level storage chain",
      items: tiers.length > 0 ? tiers.map((tier) => `${tier.name} · ${tier.provider} · ${tier.status}`) : ["No storage tiers reported by the control plane"],
    }
  }
  if (title === "AWS infrastructure") {
    const aws = snapshot.aws
    const inventory = [
      ...(aws?.services.ec2 ? aws.instances.slice(0, 3).map((id) => `EC2 · ${id}`) : []),
      ...(aws?.services.s3 ? aws.buckets.slice(0, 3).map((name) => `S3 · ${name}`) : []),
      ...(aws?.services.elasticache ? aws.cacheClusters.slice(0, 3).map((id) => `ElastiCache · ${id}`) : []),
      ...(aws ? (["s3", "ec2", "elasticache"] as const).map((service) => aws.services[service] ? null : `${service}: ${aws.details[service]}`).filter((item): item is string => item !== null) : []),
    ]
    return {
      title: "Infrastructure posture",
      subtitle: aws?.connected ? "Inventory read with Vercel OIDC federation" : (aws?.status ?? "No AWS provider is connected"),
      items: inventory.length > 0 ? inventory : ["No AWS inventory available"],
    }
  }
  if (title === "Integrations") {
    return { title: "Connection status", subtitle: "Reported by the control plane integrations endpoint", items: integrations.length > 0 ? integrations.map((item) => `${item.name} · ${item.connected ? "connected" : (item.status === "configured_no_telemetry" ? "configured (no telemetry)" : "not connected")}`) : ["No integration state reported"] }
  }
  if (title === "Configurations") {
    return {
      title: "Configuration sources",
      subtitle: "Generated from live control-plane state on the server",
      items: ["Snapshot JSON · current render", "Worker env template · variable names only", "CI snippet · secret-backed worker token"],
    }
  }
  if (title === "Alerts") {
    return {
      title: "Alert evaluation",
      subtitle: "Derived from live worker and provider state",
      items: [`Control plane · ${connectionLabel(snapshot)}`, `Workers · ${formatCount(healthy)} / ${formatCount(registered)} healthy`, `Cache · ${snapshot.cacheHealth?.status ?? "unavailable"}`],
    }
  }
  return {
    title: "Recent activity",
    subtitle: "Latest control-plane audit events",
    items: events.slice(0, 3).map((event) => eventLabel(event.action)),
  }
}

function eventLabel(action: string): string {
  return action
    .split(/[._-]/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

function eventDetail(event: AuditEvent): string {
  const hostname = event.metadata?.hostname
  if (typeof hostname === "string") return hostname
  return event.target_id ?? event.actor_id
}

function CacheFlushAction({ snapshot }: { snapshot: DashboardSnapshot }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null)
  const configured = snapshot.cacheStats?.status === "configured_no_telemetry" || snapshot.cacheHealth?.status === "configured_no_telemetry"

  async function flush() {
    setBusy(true)
    setMessage(null)
    try {
      await postJson("/api/control-plane/cache/flush", {})
      setMessage({ tone: "ok", text: "Flush request completed." })
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : "Flush failed." })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[13px] font-medium">Cache control</h2>
          <p className="mt-1 text-[10px] text-muted-foreground">
            {configured
              ? "Provider is configured but telemetry/flush client may be unavailable; the API fails closed."
              : "No cache provider is configured. Flush is disabled until a real backend is connected."}
          </p>
        </div>
        <button disabled={busy} onClick={flush} className="h-8 rounded-md border border-border px-3 text-[11px] text-muted-foreground hover:bg-accent disabled:opacity-50">
          {busy ? "Flushing…" : "Flush cache"}
        </button>
      </div>
      {message && (
        <div role="status" className="mt-4 flex items-start gap-2 rounded-md border border-border bg-background/50 px-3 py-2 text-[11px]">
          {message.tone === "error" ? <AlertTriangle className="mt-0.5 size-3.5 text-muted-foreground" /> : <Check className="mt-0.5 size-3.5 text-primary" />}
          <span>{message.text}</span>
        </div>
      )}
    </section>
  )
}

export function EventsPanel({ events, emptyLabel = "No audit events recorded yet.", showHeader = true }: { events: AuditEvent[]; emptyLabel?: string; showHeader?: boolean }) {
  if (events.length === 0) {
    return <section className="rounded-lg border border-border bg-card p-6 text-center text-[11px] text-muted-foreground">{emptyLabel}</section>
  }
  return (
    <section className="overflow-hidden rounded-lg border border-border bg-card">
      {showHeader && <div className="border-b border-border p-4"><h2 className="text-[13px] font-medium">Recent events</h2><p className="mt-1 text-[10px] text-muted-foreground">Control-plane audit stream</p></div>}
      {events.map((event) => (
        <div key={event.id} className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-0">
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{formatTimestamp(event.created_at)}</span>
          <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground" />
          <span className="text-[11px] font-medium">{eventLabel(event.action)}</span>
          <span className="hidden truncate text-[10px] text-muted-foreground sm:block">{eventDetail(event)}</span>
          <span className="ml-auto shrink-0 rounded border border-border px-1.5 py-0.5 text-[9px] text-muted-foreground">{event.actor_type}</span>
        </div>
      ))}
    </section>
  )
}

type SectionPageProps = {
  title: string
  snapshot: DashboardSnapshot
  search: string
  onNavigate: (page: string) => void
  isRefreshing: boolean
  onRefresh: () => void
}

function ProjectsPanel({ snapshot, onRefresh }: { snapshot: DashboardSnapshot; onRefresh: () => void }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({ name: "", slug: "", storage_provider: "s3", storage_bucket: "", storage_prefix: "", storage_region: "", storage_endpoint: "", cache_key_prefix: "", lifecycle_days: "30" })
  const projects = snapshot.projects?.items ?? []

  async function create(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(null)
    try {
      const payload = { ...form, lifecycle_days: form.lifecycle_days ? Number(form.lifecycle_days) : undefined }
      await postJson("/api/control-plane/projects", payload)
      setOpen(false)
      setForm({ name: "", slug: "", storage_provider: "s3", storage_bucket: "", storage_prefix: "", storage_region: "", storage_endpoint: "", cache_key_prefix: "", lifecycle_days: "30" })
      onRefresh()
    } catch (err) { setError(err instanceof Error ? err.message : "Could not create project.") }
    finally { setBusy(false) }
  }
  async function remove(project: ProjectRecord) {
    if (!confirm(`Delete project "${project.name}"?`)) return
    setBusy(true); setError(null)
    try {
      const res = await fetch(`/api/control-plane/projects/${project.id}`, { method: "DELETE" })
      if (!res.ok) {
        const body = await res.json().catch(() => null) as { error?: { message?: string } } | null
        throw new Error(body?.error?.message ?? `Delete failed (${res.status}).`)
      }
      onRefresh()
    } catch (err) { setError(err instanceof Error ? err.message : "Could not delete project.") }
    finally { setBusy(false) }
  }

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="text-[13px] font-medium">Rust projects</h2><p className="mt-1 text-[10px] text-muted-foreground">Configure remote cache storage per project. Lifecycle rules expire old objects automatically on S3-compatible buckets.</p></div>
          <button onClick={() => setOpen(v => !v)} className="h-8 rounded-md bg-primary px-3 text-[11px] font-medium text-primary-foreground hover:opacity-90">{open ? "Close" : "New project"}</button>
        </div>
        {open && (
          <form onSubmit={create} className="mt-4 grid grid-cols-1 gap-3 rounded-md border border-border bg-background/40 p-4 sm:grid-cols-2">
            <label className="text-[10px] text-muted-foreground">Name<input className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-[11px] text-foreground" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required /></label>
            <label className="text-[10px] text-muted-foreground">Slug<input className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-[11px] text-foreground" value={form.slug} onChange={e => setForm({ ...form, slug: e.target.value })} placeholder="my-rust-app" required /></label>
            <label className="text-[10px] text-muted-foreground">Storage provider<select className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-[11px] text-foreground" value={form.storage_provider} onChange={e => setForm({ ...form, storage_provider: e.target.value })}>{["s3","r2","gcs","azure_blob","local","none"].map(v => <option key={v} value={v}>{v}</option>)}</select></label>
            <label className="text-[10px] text-muted-foreground">Bucket<input className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-[11px] text-foreground" value={form.storage_bucket} onChange={e => setForm({ ...form, storage_bucket: e.target.value })} /></label>
            <label className="text-[10px] text-muted-foreground">Region<input className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-[11px] text-foreground" value={form.storage_region} onChange={e => setForm({ ...form, storage_region: e.target.value })} /></label>
            <label className="text-[10px] text-muted-foreground">Endpoint (optional)<input className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-[11px] text-foreground" value={form.storage_endpoint} onChange={e => setForm({ ...form, storage_endpoint: e.target.value })} /></label>
            <label className="text-[10px] text-muted-foreground">Storage prefix<input className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-[11px] text-foreground" value={form.storage_prefix} onChange={e => setForm({ ...form, storage_prefix: e.target.value })} placeholder="rustcache/" /></label>
            <label className="text-[10px] text-muted-foreground">Cache key prefix<input className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-[11px] text-foreground" value={form.cache_key_prefix} onChange={e => setForm({ ...form, cache_key_prefix: e.target.value })} placeholder={form.slug || "project-slug"} /></label>
            <label className="text-[10px] text-muted-foreground">Lifecycle expiration (days)<input className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-[11px] text-foreground" type="number" min={1} max={3650} value={form.lifecycle_days} onChange={e => setForm({ ...form, lifecycle_days: e.target.value })} placeholder="30" /></label>
            <div className="sm:col-span-2 flex items-center gap-3"><button disabled={busy} type="submit" className="h-8 rounded-md bg-primary px-3 text-[11px] font-medium text-primary-foreground disabled:opacity-50">{busy ? "Saving…" : "Create project"}</button>{error && <span className="text-[10px] text-muted-foreground">{error}</span>}</div>
          </form>
        )}
        {error && !open && <p className="mt-3 text-[10px] text-muted-foreground">{error}</p>}
      </section>
      <section className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="border-b border-border p-4"><h2 className="text-[13px] font-medium">Registered projects</h2><p className="mt-1 text-[10px] text-muted-foreground">{projects.length} project(s)</p></div>
        {projects.length === 0 ? (
          <p className="p-6 text-center text-[11px] text-muted-foreground">No projects yet. Create one to configure remote cache storage per Rust project.</p>
        ) : projects.map(project => (
          <div key={project.id} className="flex flex-col gap-3 border-b border-border p-4 last:border-0 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2"><span className="text-[12px] font-medium">{project.name}</span><span className="rounded border border-border px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">{project.slug}</span></div>
              <p className="mt-1 text-[10px] text-muted-foreground">{project.storage_provider} · {project.storage_bucket || "no bucket"} · {project.storage_region || "no region"}{project.storage_prefix ? ` · prefix ${project.storage_prefix}` : ""}{project.lifecycle_days ? ` · expires ${project.lifecycle_days}d` : " · no lifecycle rule"}</p>
              <p className="mt-1 font-mono text-[9px] text-muted-foreground">cache key: {(project.cache_key_prefix || project.slug) + "::{"}target{"}"}::{'{'}hash{'}'}</p>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => { navigator.clipboard.writeText(`RUSTCACHE_PROJECT=${project.slug}\nRUSTCACHE_STORAGE_PROVIDER=${project.storage_provider}\nRUSTCACHE_STORAGE_BUCKET=${project.storage_bucket ?? ""}\nRUSTCACHE_STORAGE_REGION=${project.storage_region ?? ""}\nRUSTCACHE_STORAGE_PREFIX=${project.storage_prefix}\nRUSTCACHE_CACHE_KEY_PREFIX=${project.cache_key_prefix || project.slug}`) }} className="h-7 rounded-md border border-border px-2 text-[10px] text-muted-foreground hover:bg-accent">Copy env</button>
              <button disabled={busy} onClick={() => remove(project)} className="h-7 rounded-md border border-border px-2 text-[10px] text-muted-foreground hover:bg-accent disabled:opacity-50">Delete</button>
            </div>
          </div>
        ))}
      </section>
    </div>
  )
}

export function SectionPage({ title, snapshot, search, onNavigate, isRefreshing, onRefresh }: SectionPageProps) {
  const Icon = iconMap[title] ?? Command
  const isWorkers = title === "Build workers"
  const isAnalytics = title === "Cache analytics"
  const isServer = title === "Memory server"
  const isStorage = title === "Cache storage"
  const isLogs = title === "Logs"
  const events = snapshot.events?.items ?? []
  const cache = snapshot.cacheStats
  const info = infoFor(title, snapshot)
  const panels = panelsFor(title, snapshot)

  return (
    <>
      <div className="mb-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <span className="rounded border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-medium tracking-wide text-primary">{connectionLabel(snapshot).toUpperCase()}</span>
            <span className="text-[11px] text-muted-foreground">{formatTimestamp(snapshot.generatedAt)}</span>
          </div>
          <h1 className="flex items-center gap-2.5 text-[24px] font-semibold tracking-tight sm:text-[28px]"><Icon className="size-6 text-primary" strokeWidth={1.7} />{title}</h1>
          <p className="mt-1 text-[12px] text-muted-foreground">{isWorkers ? "Machines registered with the compilation cache control plane." : isAnalytics ? "Live cache lookups and lookup latency." : isLogs ? "Control-plane audit events." : "Operational state reported by the control plane."}</p>
        </div>
        <StatusPill live={snapshot.connected} label={connectionLabel(snapshot)} />
      </div>

      <ConnectionBanner snapshot={snapshot} />

      {isWorkers && <WorkersPanel snapshot={snapshot} search={search} />}
      {isLogs && <EventsPanel events={events} />}
      {title === "Configurations" && <ConfigurationPanel />}
      {title === "Alerts" && <AlertsPanel snapshot={snapshot} onRefresh={onRefresh} isRefreshing={isRefreshing} />}
      {title === "Settings" && <SettingsPanel snapshot={snapshot} />}
      {title === "Projects" && <ProjectsPanel snapshot={snapshot} onRefresh={onRefresh} />}
      {isAnalytics && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,0.9fr)]">
          <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
            <h2 className="text-[13px] font-medium">Cache lookups</h2>
            <p className="mt-1 text-[10px] text-muted-foreground">{cache?.connected ? `Provider: ${cache.provider ?? "configured"}` : "No cache provider connected"}</p>
            <div className="mt-4"><CacheChart hits={cache?.hits ?? snapshot.dashboard?.cache.hits} misses={cache?.misses ?? snapshot.dashboard?.cache.misses} /></div>
          </section>
          <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
            <h2 className="text-[13px] font-medium">Latency percentiles</h2>
            <p className="mt-1 text-[10px] text-muted-foreground">Current lookup latency</p>
            <div className="mt-5 flex flex-col gap-4">
              {(["p50", "p95", "p99"] as const).map((key) => {
                const value = cache?.lookup_latency_ms?.[key]
                return <div key={key} className="flex items-center justify-between border-b border-border pb-3 last:border-0"><span className="text-[11px] text-muted-foreground">{key.toUpperCase()}</span><span className="text-[15px] font-semibold tabular-nums">{value === null || value === undefined ? "—" : `${value.toFixed(1)} ms`}</span></div>
              })}
            </div>
          </section>
          <section className="rounded-lg border border-border bg-card p-4 sm:p-5 xl:col-span-2">
            <h2 className="text-[13px] font-medium">Memory server</h2>
            <p className="mt-1 text-[10px] text-muted-foreground">Current provider utilization</p>
            <div className="mt-4"><MemoryChart cpuPercent={snapshot.memoryStats?.cpu_percent} activeEntries={snapshot.memoryStats?.active_entries} /></div>
          </section>
          <div className="xl:col-span-2"><CacheFlushAction snapshot={snapshot} /></div>
        </div>
      )}
      {!isWorkers && !isAnalytics && !isLogs && title !== "Configurations" && title !== "Alerts" && title !== "Settings" && title !== "Projects" && (
        <>
          {isStorage && <div className="mb-4"><CacheFlushAction snapshot={snapshot} /></div>}
          <div className={`grid grid-cols-1 gap-3 sm:grid-cols-2 ${panels.length === 3 ? "xl:grid-cols-3" : "xl:grid-cols-4"}`}>
            {panels.map((panel) => {
              const PanelIcon = panel.icon
              return (
                <article key={panel.title} className="rounded-lg border border-border bg-card p-4">
                  <div className="mb-4 flex items-center justify-between"><span className="text-[11px] text-muted-foreground">{panel.title}</span><PanelIcon className="size-4 text-muted-foreground" strokeWidth={1.7} /></div>
                  <p className="text-[16px] font-medium">{panel.value}</p>
                  <p className="mt-1 text-[10px] text-muted-foreground">{panel.detail}</p>
                </article>
              )
            })}
          </div>
          <section className="mt-4 rounded-lg border border-border bg-card p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div><h2 className="text-[13px] font-medium">{info.title}</h2><p className="mt-1 text-[10px] text-muted-foreground">{info.subtitle}</p></div>
              {(isServer || isStorage) && <button className="text-[10px] text-primary hover:underline" onClick={() => onNavigate("Configurations")}>View configurations</button>}
            </div>
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
              {info.items.map((item, index) => <div key={`${item}-${index}`} className="flex items-center gap-2.5 rounded-md border border-border bg-background/50 p-3"><span className="flex size-7 items-center justify-center rounded-md bg-secondary text-muted-foreground"><Check className="size-3.5" /></span><span className="text-[11px]">{item}</span></div>)}
            </div>
          </section>
        </>
      )}
    </>
  )
}
