export const runtime = "nodejs"

import { NextRequest } from "next/server"
import { createProject, parseProjectInput } from "@/lib/control-plane"
import { readJsonBody, withWorkerAction } from "@/lib/server-action"

export async function POST(request: NextRequest) {
  return withWorkerAction(request, async () => {
    const input = parseProjectInput(await readJsonBody(request))
    return createProject(input)
  }, 201)
}
