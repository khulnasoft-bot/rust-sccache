import { AlertTriangle, Check } from "lucide-react"
import type { DashboardSnapshot } from "@/lib/control-plane"
import { formatTimestamp } from "@/lib/dashboard-format"

export function connectionLabel(snapshot: DashboardSnapshot): string {
  if (snapshot.connected) {
    return snapshot.reason === "partial" ? "Partially connected" : "Live"
  }
  switch (snapshot.reason) {
    case "not_configured":
      return "Not configured"
    case "unauthorized":
      return "Authentication failed"
    case "unreachable":
      return "Unreachable"
    default:
      return "Disconnected"
  }
}

function bannerDetail(snapshot: DashboardSnapshot): string {
  if (snapshot.connected) {
    return snapshot.reason === "partial"
      ? `Some views are unavailable · generated ${formatTimestamp(snapshot.generatedAt)}`
      : `Live control-plane data · generated ${formatTimestamp(snapshot.generatedAt)}`
  }
  switch (snapshot.reason) {
    case "not_configured":
      return "Set CONTROL_PLANE_URL and CONTROL_PLANE_ADMIN_TOKEN on the dashboard server to load live data. No sample values are shown."
    case "unauthorized":
      return "The configured admin token was rejected by the control plane. Check the server-side credential and refresh."
    case "unreachable":
      return "The control plane could not be reached. Check CONTROL_PLANE_URL and service availability."
    default:
      return "No control plane is connected. Values requiring live telemetry are shown as unavailable."
  }
}

export function ConnectionBanner({ snapshot }: { snapshot: DashboardSnapshot }) {
  const live = snapshot.connected
  const Icon = live ? Check : AlertTriangle
  return (
    <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-border bg-card px-3.5 py-3 sm:items-center">
      <Icon className={`mt-0.5 size-4 shrink-0 sm:mt-0 ${live ? "text-primary" : "text-muted-foreground"}`} />
      <p className="text-[11px] leading-5 text-muted-foreground">
        <span className="font-medium text-foreground">{connectionLabel(snapshot)}.</span> {bannerDetail(snapshot)}
      </p>
    </div>
  )
}

export function StatusPill({ live, label }: { live: boolean; label: string }) {
  return (
    <span className={`flex w-fit items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[10px] ${live ? "border-primary/25 bg-primary/10 text-primary" : "border-border text-muted-foreground"}`}>
      <span className={`size-1.5 rounded-full ${live ? "bg-primary" : "bg-muted-foreground"}`} />
      {label}
    </span>
  )
}
