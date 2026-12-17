export const runtime = "nodejs"

import { NextRequest } from "next/server"
import { parseRegisterInput, registerWorker } from "@/lib/control-plane"
import { readJsonBody, withWorkerAction } from "@/lib/server-action"

export async function POST(request: NextRequest) {
  return withWorkerAction(request, async () => {
    const input = parseRegisterInput(await readJsonBody(request))
    return registerWorker(input)
  }, 201)
}
