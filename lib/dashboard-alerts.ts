import type { DashboardSnapshot } from "./control-plane"

export type AlertSeverity = "critical" | "warning" | "info" | "ok"

export type DashboardAlert = {
  id: string
  severity: AlertSeverity
  title: string
  detail: string
  source: string
}

/** Derives alerts strictly from the current snapshot; nothing is invented. */
export function deriveAlerts(snapshot: DashboardSnapshot): DashboardAlert[] {
  const alerts: DashboardAlert[] = []
  const workers = snapshot.dashboard?.workers
  const cache = snapshot.cacheStats
  const memory = snapshot.memoryStats

  if (!snapshot.connected) {
    alerts.push({
      id: "control-plane",
      severity: "critical",
      title: "Control plane unavailable",
      detail: snapshot.reason === "unauthorized"
        ? "The configured admin token was rejected. Check CONTROL_PLANE_ADMIN_TOKEN."
        : snapshot.reason === "not_configured"
          ? "Set CONTROL_PLANE_URL and CONTROL_PLANE_ADMIN_TOKEN on the dashboard server."
          : "The control plane did not answer read-only endpoints. Refresh to retry.",
      source: "Connection status",
    })
  }

  if (workers && workers.stale > 0) {
    alerts.push({
      id: "stale-workers",
      severity: workers.stale >= workers.registered ? "critical" : "warning",
      title: `${workers.stale} stale worker${workers.stale === 1 ? "" : "s"}`,
      detail: `${workers.healthy} of ${workers.registered} registered workers reported healthy.`,
      source: "Worker registry",
    })
  }

  if (cache) {
    if (!cache.connected) {
      alerts.push({
        id: "cache-provider",
        severity: "warning",
        title: "Cache provider disconnected",
        detail: `Reported status: ${cache.status}. No hit or miss totals are available.`,
        source: "Cache health",
      })
    } else if (cache.status === "degraded") {
      alerts.push({
        id: "cache-degraded",
        severity: "warning",
        title: "Cache provider degraded",
        detail: "The control plane reports a degraded cache provider.",
        source: "Cache health",
      })
    }
  }

  if (memory?.evictions !== null && memory?.evictions !== undefined && memory.evictions > 0) {
    alerts.push({
      id: "memory-evictions",
      severity: "warning",
      title: `${memory.evictions} memory evictions`,
      detail: "The memory server has evicted entries since its last restart.",
      source: "Memory server",
    })
  }

  for (const service of ["s3", "ec2", "elasticache"] as const) {
    const aws = snapshot.aws
    if (aws && !aws.services[service]) {
      alerts.push({
        id: `aws-${service}`,
        severity: "info",
        title: `AWS ${service} inventory unavailable`,
        detail: aws.details[service],
        source: "OIDC inventory",
      })
    }
  }

  if (alerts.length === 0) {
    alerts.push({
      id: "all-clear",
      severity: "ok",
      title: "No alerts",
      detail: "All reported control-plane and provider states are healthy.",
      source: "Derived from snapshot",
    })
  }

  return alerts
}
