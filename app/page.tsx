import { DashboardShell } from "@/components/dashboard-shell"
import { loadDashboardSnapshot } from "@/lib/control-plane"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export default async function Page() {
  const snapshot = await loadDashboardSnapshot()
  return <DashboardShell snapshot={snapshot} />
}
