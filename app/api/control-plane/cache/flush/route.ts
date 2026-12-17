export const runtime = "nodejs"

import { NextRequest } from "next/server"
import { flushCache } from "@/lib/control-plane"
import { withWorkerAction } from "@/lib/server-action"

export async function POST(request: NextRequest) {
  return withWorkerAction(request, () => flushCache())
}
