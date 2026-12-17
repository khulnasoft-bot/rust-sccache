export const runtime = "nodejs"

import { NextRequest } from "next/server"
import { revokeWorker } from "@/lib/control-plane"
import { withWorkerAction } from "@/lib/server-action"

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ workerId: string }> },
) {
  const { workerId } = await params
  return withWorkerAction(request, () => revokeWorker(workerId), 204)
}
