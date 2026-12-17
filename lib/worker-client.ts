async function parseResponse<T>(response: Response): Promise<T> {
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const message = (payload as { error?: { message?: string } } | null)?.error?.message
    throw new Error(message ?? `Request failed with status ${response.status}.`)
  }
  return payload as T
}

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  return parseResponse<T>(response)
}

export async function deleteJson(url: string): Promise<void> {
  const response = await fetch(url, { method: "DELETE" })
  await parseResponse(response)
}
