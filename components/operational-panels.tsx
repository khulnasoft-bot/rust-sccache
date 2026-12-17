"use client"

import { useState } from "react"
import { AlertTriangle, CheckCircle2, Download, Eye, Info, RefreshCw, ShieldCheck } from "lucide-react"
import type { DashboardSnapshot } from "@/lib/control-plane"
import type { ConfigExportKind } from "@/lib/config-export"
import { deriveAlerts, type AlertSeverity } from "@/lib/dashboard-alerts"
import { connectionLabel } from "./dashboard-status"

const exports: { kind: ConfigExportKind; label: string; detail: string; filename: string }[] = [
  { kind: "state", label: "Snapshot JSON", detail: "All live views in this render", filename: "rustcache-state.json" },
  { kind: "env", label: "Worker env template", detail: "Endpoint plus variable names, no secrets", filename: "rustcache-worker.env.example" },
  { kind: "ci", label: "GitHub Actions snippet", detail: "Uses a CI secret for the worker token", filename: "rustcache-ci.yml.example" },
]

export function ConfigurationPanel() {
  const [preview, setPreview] = useState<{ kind: ConfigExportKind; body: string } | null>(null)
  const [busy, setBusy] = useState<ConfigExportKind | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function load(kind: ConfigExportKind, download: boolean) {
    setBusy(kind)
    setError(null)
    try {
      const response = await fetch(`/api/control-plane/config?kind=${kind}`, { cache: "no-store" })
      const body = await response.text()
      if (!response.ok) {
        let message = `Export failed with status ${response.status}.`
        try {
          const parsed = JSON.parse(body) as { error?: { message?: string } }
          message = parsed.error?.message ?? message
        } catch {
          // Non-JSON errors are fine here.
        }
        throw new Error(message)
      }
      if (download) {
        const url = URL.createObjectURL(new Blob([body], { type: response.headers.get("content-type") ?? "text/plain" }))
        const anchor = document.createElement("a")
        anchor.href = url
        anchor.download = exports.find((item) => item.kind === kind)?.filename ?? "rustcache-export"
        anchor.click()
        URL.revokeObjectURL(url)
      } else {
        setPreview({ kind, body })
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The export could not be generated.")
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="border-b border-border p-4">
        <h2 className="text-[13px] font-medium">Live configuration exports</h2>
        <p className="mt-1 text-[10px] text-muted-foreground">Generated server-side from the current snapshot. No credentials are included.</p>
      </div>
      {error && <p role="alert" className="mx-4 mt-4 rounded-md border border-border bg-background/50 px-3 py-2 text-[11px]">{error}</p>}
      <div className="grid grid-cols-1 gap-3 p-4 md:grid-cols-3">
        {exports.map((item) => (
          <div key={item.kind} className="flex flex-col rounded-md border border-border bg-background/50 p-3">
            <p className="text-[11px] font-medium">{item.label}</p>
            <p className="mt-1 flex-1 text-[10px] text-muted-foreground">{item.detail}</p>
            <div className="mt-3 flex gap-2">
              <button disabled={busy !== null} onClick={() => load(item.kind, false)} className="flex h-7 items-center gap-1.5 rounded-md border border-border px-2 text-[10px] text-muted-foreground hover:bg-accent disabled:opacity-50"><Eye className="size-3" />Preview</button>
              <button disabled={busy !== null} onClick={() => load(item.kind, true)} className="flex h-7 items-center gap-1.5 rounded-md bg-primary px-2 text-[10px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"><Download className="size-3" />Download</button>
            </div>
          </div>
        ))}
      </div>
      {preview && (
        <div className="border-t border-border p-4">
          <div className="mb-2 flex items-center justify-between"><span className="text-[11px] font-medium">{exports.find((item) => item.kind === preview.kind)?.label}</span><button onClick={() => setPreview(null)} className="text-[10px] text-muted-foreground hover:text-foreground">Close</button></div>
          <pre className="max-h-80 overflow-auto rounded-md border border-border bg-background p-3 font-mono text-[10px] leading-relaxed whitespace-pre-wrap">{preview.body}</pre>
        </div>
      )}
    </section>
  )
}

const severityStyle: Record<AlertSeverity, { color: string; icon: typeof Info }> = {
  critical: { color: "text-destructive", icon: AlertTriangle },
  warning: { color: "text-primary", icon: AlertTriangle },
  info: { color: "text-muted-foreground", icon: Info },
  ok: { color: "text-primary", icon: CheckCircle2 },
}

export function AlertsPanel({ snapshot, onRefresh, isRefreshing }: { snapshot: DashboardSnapshot; onRefresh: () => void; isRefreshing: boolean }) {
  const alerts = deriveAlerts(snapshot)
  const critical = alerts.filter((alert) => alert.severity === "critical").length
  return (
    <section className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
        <div><h2 className="text-[13px] font-medium">Derived alerts</h2><p className="mt-1 text-[10px] text-muted-foreground">Evaluated from the current snapshot at {snapshot.generatedAt}</p></div>
        <div className="flex items-center gap-2"><span className="rounded-md border border-border px-2 py-1 text-[10px] text-muted-foreground">{critical} critical · {alerts.length} total</span><button onClick={onRefresh} disabled={isRefreshing} className="flex h-8 items-center gap-1.5 rounded-md border border-border px-2 text-[10px] text-muted-foreground hover:bg-accent disabled:opacity-50"><RefreshCw className={`size-3 ${isRefreshing ? "animate-spin" : ""}`} />Re-evaluate</button></div>
      </div>
      {alerts.map((alert) => {
        const style = severityStyle[alert.severity]
        const Icon = style.icon
        return (
          <div key={alert.id} className="flex items-start gap-3 border-b border-border px-4 py-3 last:border-0">
            <Icon className={`mt-0.5 size-4 shrink-0 ${style.color}`} />
            <div className="min-w-0 flex-1"><p className="text-[11px] font-medium">{alert.title}</p><p className="mt-1 text-[10px] text-muted-foreground">{alert.detail}</p></div>
            <span className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[9px] text-muted-foreground">{alert.source}</span>
          </div>
        )
      })}
    </section>
  )
}

const endpoints = [
  { path: "/health", key: "health" },
  { path: "/ready", key: "ready" },
  { path: "/api/v1/dashboard", key: "dashboard" },
  { path: "/api/v1/workers", key: "workers" },
  { path: "/api/v1/events", key: "events" },
  { path: "/api/v1/cache/stats", key: "cacheStats" },
  { path: "/api/v1/cache/health", key: "cacheHealth" },
  { path: "/api/v1/memory/stats", key: "memoryStats" },
  { path: "/api/v1/storage", key: "storage" },
  { path: "/api/v1/integrations", key: "integrations" },
] as const

export function SettingsPanel({ snapshot }: { snapshot: DashboardSnapshot }) {
  const rows = [
    { label: "Admin token", value: snapshot.reason === "not_configured" ? "Not configured" : "Server-managed (never sent to browser)", ok: snapshot.reason !== "not_configured" },
    { label: "Control-plane URL", value: "Server-managed (hidden from browser)", ok: true },
    { label: "Fetch policy", value: "No-store on every page request", ok: true },
    { label: "Connection", value: connectionLabel(snapshot), ok: snapshot.connected },
    { label: "AWS OIDC", value: snapshot.aws?.connected ? "Connected via OIDC federation" : (snapshot.aws?.status ?? "Not configured"), ok: snapshot.aws?.connected === true },
  ]
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border p-4"><h2 className="text-[13px] font-medium">Server-side settings</h2><p className="mt-1 text-[10px] text-muted-foreground">Only connection state is exposed; credentials remain on the server.</p></div>
        {rows.map((row) => (
          <div key={row.label} className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-0">
            <ShieldCheck className={`size-3.5 shrink-0 ${row.ok ? "text-primary" : "text-muted-foreground"}`} />
            <span className="w-40 shrink-0 text-[11px] text-muted-foreground">{row.label}</span>
            <span className="text-[11px]">{row.value}</span>
          </div>
        ))}
      </section>
      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border p-4"><h2 className="text-[13px] font-medium">Read-only endpoints</h2><p className="mt-1 text-[10px] text-muted-foreground">Availability in this snapshot</p></div>
        {endpoints.map((endpoint) => {
          const ok = snapshot[endpoint.key] !== undefined
          return (
            <div key={endpoint.path} className="flex items-center gap-3 border-b border-border px-4 py-2.5 last:border-0">
              <span className={`size-1.5 shrink-0 rounded-full ${ok ? "bg-primary" : "bg-muted-foreground"}`} />
              <code className="flex-1 font-mono text-[10px] text-muted-foreground">{endpoint.path}</code>
              <span className="text-[10px]">{ok ? "answered" : "unavailable"}</span>
            </div>
          )
        })}
      </section>
    </div>
  )
}
