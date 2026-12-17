import { NextRequest, NextResponse } from "next/server"
import { ControlPlaneError } from "./control-plane"

export function isSameOriginRequest(request: NextRequest, allowFetchSite = false): boolean {
  const origin = request.headers.get("origin")
  const host = request.headers.get("host")
  if (origin && host) {
    try {
      if (new URL(origin).host === host) return true
    } catch {
      // Fall through to the fetch-site check.
    }
  }
  // Same-origin GET requests from the browser may omit Origin; modern browsers send Sec-Fetch-Site.
  if (allowFetchSite) {
    const site = request.headers.get("sec-fetch-site")
    if (site === "same-origin" || site === "none") return true
  }
  return false
}

function errorCode(status: number): string {
  if (status === 400 || status === 422) return "invalid_input"
  if (status === 401) return "unauthorized"
  if (status === 403) return "forbidden"
  if (status === 404) return "not_found"
  if (status === 415) return "invalid_content_type"
  if (status === 503) return "not_configured"
  return "internal_error"
}

export function actionError(status: number, message: string): NextResponse {
  return NextResponse.json({ error: { code: errorCode(status), message } }, { status })
}

/** Worker mutations are same-origin, JSON-only requests; the admin token never leaves the server. */
export async function withWorkerAction(
  request: NextRequest,
  action: () => Promise<unknown>,
  successStatus = 200,
): Promise<NextResponse> {
  if (!isSameOriginRequest(request)) {
    return actionError(403, "Worker actions require a same-origin request.")
  }
  if (request.method !== "DELETE" && !request.headers.get("content-type")?.includes("application/json")) {
    return actionError(415, "application/json is required.")
  }
  try {
    const result = await action()
    if (successStatus === 204) return new NextResponse(null, { status: 204 })
    return NextResponse.json(result ?? { ok: true }, { status: successStatus })
  } catch (error) {
    if (error instanceof ControlPlaneError) {
      return actionError(error.status, error.message)
    }
    if (error instanceof SyntaxError) {
      return actionError(400, "The request body is not valid JSON.")
    }
    logActionFailure(error)
    return actionError(500, "The worker action could not be completed.")
  }
}

function logActionFailure(error: unknown): void {
  console.error("worker action failed", error instanceof Error ? error.message : error)
}

export async function readJsonBody(request: NextRequest): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    throw new SyntaxError("Invalid JSON")
  }
}
