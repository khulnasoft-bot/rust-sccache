export const runtime = "nodejs"

import { NextRequest, NextResponse } from "next/server"
import { loadDashboardSnapshot } from "@/lib/control-plane"
import { buildConfigExport, CONFIG_EXPORT_KINDS, type ConfigExportKind } from "@/lib/config-export"
import { isSameOriginRequest } from "@/lib/server-action"

export async function GET(request: NextRequest) {
  if (!isSameOriginRequest(request, true)) {
    return NextResponse.json({ error: { code: "forbidden", message: "Same-origin request required." } }, { status: 403 })
  }
  const requested = request.nextUrl.searchParams.get("kind") ?? "state"
  if (!CONFIG_EXPORT_KINDS.includes(requested as ConfigExportKind)) {
    return NextResponse.json({ error: { code: "invalid_input", message: "Unknown export kind." } }, { status: 400 })
  }
  const snapshot = await loadDashboardSnapshot()
  const result = buildConfigExport(requested as ConfigExportKind, snapshot)
  return new NextResponse(result.body, {
    headers: {
      "content-type": result.contentType,
      "content-disposition": `attachment; filename="${result.filename}"`,
      "cache-control": "no-store",
    },
  })
}
