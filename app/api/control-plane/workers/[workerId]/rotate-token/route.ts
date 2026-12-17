export const runtime = "nodejs"

import { NextRequest } from "next/server"
import { rotateWorkerToken } from "@/lib/control-plane"
import { withWorkerAction } from "@/lib/server-action"

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ workerId: string }> },
) {
  const { workerId } = await params
  return withWorkerAction(request, () => rotateWorkerToken(workerId))
}
