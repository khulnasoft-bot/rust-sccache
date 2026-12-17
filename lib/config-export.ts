import type { DashboardSnapshot } from "./control-plane"

export type ConfigExportKind = "state" | "env" | "ci"

export const CONFIG_EXPORT_KINDS: ConfigExportKind[] = ["state", "env", "ci"]

function controlPlaneUrl(): string {
  return (process.env.CONTROL_PLANE_URL ?? "http://127.0.0.1:8080").replace(/\/+$/, "")
}

/** Produces credential-free artifacts from the live snapshot. Safe to return to the browser. */
export function buildConfigExport(kind: ConfigExportKind, snapshot: DashboardSnapshot): { body: string; filename: string; contentType: string } {
  const url = controlPlaneUrl()
  const generated = snapshot.generatedAt
  const providers = (snapshot.dashboard?.providers ?? [])
    .map((provider) => `#   ${provider.name}: ${provider.configured ? "configured" : "not configured"} (${provider.status})`)
    .join("\n")

  if (kind === "state") {
    return {
      body: `${JSON.stringify(snapshot, null, 2)}\n`,
      filename: `rustcache-state-${generated.slice(0, 10)}.json`,
      contentType: "application/json; charset=utf-8",
    }
  }

  if (kind === "env") {
    return {
      body: [
        `# Generated from the live control plane at ${generated}.`,
        "# No secrets are included. Register a worker in the dashboard to obtain a one-time token.",
        "# Provider state reported by the control plane:",
        providers || "#   No providers reported.",
        "",
        `CONTROL_PLANE_URL=${url}`,
        "RUSTCACHE_WORKER_TOKEN=",
        "",
      ].join("\n"),
      filename: "rustcache-worker.env.example",
      contentType: "text/plain; charset=utf-8",
    }
  }

  return {
    body: [
      `# Generated from the live control plane at ${generated}.`,
      "# Store the worker token as a CI secret named RUSTCACHE_WORKER_TOKEN.",
      "name: rustcache-build",
      "on: [push, pull_request]",
      "jobs:",
      "  build:",
      "    runs-on: ubuntu-latest",
      "    steps:",
      "      - uses: actions/checkout@v4",
      "      - name: Register build worker",
      "        run: |",
      `          curl -fsS -X POST "${url}/api/v1/workers/register" \\`,
      '            -H "Content-Type: application/json" \\',
      '            -H "Authorization: Bearer $RUSTCACHE_ADMIN_TOKEN" \\',
      `            -d '{"hostname":"\${{ runner.name }}","operating_system":"linux","architecture":"x86_64","cache_config":{}}'`,
      "        env:",
      "          RUSTCACHE_ADMIN_TOKEN: ${{ secrets.RUSTCACHE_ADMIN_TOKEN }}",
      "      - run: cargo build --release",
      "",
    ].join("\n"),
    filename: "rustcache-ci.yml.example",
    contentType: "text/plain; charset=utf-8",
  }
}
