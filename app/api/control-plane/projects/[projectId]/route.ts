export const runtime = "nodejs"

import { NextRequest } from "next/server"
import { deleteProject } from "@/lib/control-plane"
import { withWorkerAction } from "@/lib/server-action"

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params
  return withWorkerAction(request, () => deleteProject(projectId), 204)
}
