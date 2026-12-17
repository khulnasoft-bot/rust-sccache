"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { AlertTriangle, Check, Copy, Cpu, Plus, X } from "lucide-react"
import type {
  DashboardSnapshot, RegisterWorkerResult, RotateTokenResult, WorkerRecord,
} from "@/lib/control-plane"
import { formatCount, formatTimestamp } from "@/lib/dashboard-format"
import { deleteJson, postJson } from "@/lib/worker-client"

const inputClass = "h-8 rounded-md border border-border bg-background px-2 text-[11px] text-foreground outline-none focus:border-primary"
const labelClass = "flex flex-col gap-1 text-[10px] text-muted-foreground"

type FormState = {
  hostname: string
  operating_system: "linux" | "darwin" | "windows"
  architecture: "x86_64" | "aarch64"
  rust_version: string
  cargo_version: string
  compiler_version: string
  cache_version: string
  cpu_count: string
  memory_bytes: string
  cache_config: string
}

const emptyForm: FormState = {
  hostname: "",
  operating_system: "linux",
  architecture: "x86_64",
  rust_version: "",
  cargo_version: "",
  compiler_version: "",
  cache_version: "",
  cpu_count: "",
  memory_bytes: "",
  cache_config: "{}",
}

type TokenResult = { title: string; token: string }

export function WorkersPanel({ snapshot, search }: { snapshot: DashboardSnapshot; search: string }) {
  const router = useRouter()
  const [registerOpen, setRegisterOpen] = useState(false)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [tokenResult, setTokenResult] = useState<TokenResult | null>(null)
  const [pendingRevoke, setPendingRevoke] = useState<WorkerRecord | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const rows = useMemo(() => {
    const query = search.trim().toLowerCase()
    return (snapshot.workers?.items ?? []).filter((worker) => !query || `${worker.hostname} ${worker.operating_system} ${worker.architecture} ${worker.compiler_version ?? ""}`.toLowerCase().includes(query))
  }, [snapshot.workers, search])

  function update(field: keyof FormState, value: string) {
    setForm((current) => ({ ...current, [field]: value }))
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The worker action could not be completed.")
    } finally {
      setBusy(false)
    }
  }

  async function register(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    let cacheConfig: Record<string, unknown>
    try {
      const parsed: unknown = JSON.parse(form.cache_config || "{}")
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error()
      cacheConfig = parsed as Record<string, unknown>
    } catch {
      setError("cache_config must be a JSON object.")
      return
    }
    await run(async () => {
      const result = await postJson<RegisterWorkerResult>("/api/control-plane/workers", {
        hostname: form.hostname.trim(),
        operating_system: form.operating_system,
        architecture: form.architecture,
        ...(form.rust_version ? { rust_version: form.rust_version } : {}),
        ...(form.cargo_version ? { cargo_version: form.cargo_version } : {}),
        ...(form.compiler_version ? { compiler_version: form.compiler_version } : {}),
        ...(form.cache_version ? { cache_version: form.cache_version } : {}),
        ...(form.cpu_count ? { cpu_count: Number(form.cpu_count) } : {}),
        ...(form.memory_bytes ? { memory_bytes: Number(form.memory_bytes) } : {}),
        cache_config: cacheConfig,
      })
      setForm(emptyForm)
      setRegisterOpen(false)
      setTokenResult({ title: "Worker registered", token: result.worker_token })
      router.refresh()
    })
  }

  async function rotate(worker: WorkerRecord) {
    await run(async () => {
      const result = await postJson<RotateTokenResult>(`/api/control-plane/workers/${worker.id}/rotate-token`, {})
      setTokenResult({ title: "Token rotated", token: result.worker_token })
      router.refresh()
    })
  }

  async function revoke() {
    if (!pendingRevoke) return
    const worker = pendingRevoke
    await run(async () => {
      await deleteJson(`/api/control-plane/workers/${worker.id}`)
      setPendingRevoke(null)
      router.refresh()
    })
  }

  return (
    <>
      <section className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="text-[13px] font-medium">Registered workers</h2><p className="mt-1 text-[10px] text-muted-foreground">Live worker registry from the control plane</p></div>
          <div className="flex items-center gap-2">
            <span className="w-fit rounded-md border border-border px-2 py-1 text-[10px] text-muted-foreground">{rows.length} shown · {formatCount(snapshot.dashboard?.workers.registered)} registered</span>
            <button onClick={() => { setError(null); setRegisterOpen(true) }} className="flex h-8 items-center gap-1.5 rounded-md bg-primary px-2.5 text-[11px] font-medium text-primary-foreground hover:opacity-90"><Plus className="size-3.5" />Register</button>
          </div>
        </div>
        {error && <div role="alert" className="mx-4 mt-4 flex items-center gap-2 rounded-md border border-border bg-background/50 px-3 py-2 text-[11px] text-foreground"><AlertTriangle className="size-3.5 text-muted-foreground" />{error}</div>}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left">
            <thead><tr className="border-b border-border text-[10px] text-muted-foreground"><th className="px-4 py-3 font-medium">WORKER</th><th className="px-4 py-3 font-medium">PLATFORM</th><th className="px-4 py-3 font-medium">COMPILER</th><th className="px-4 py-3 font-medium">CPU</th><th className="px-4 py-3 font-medium">LAST HEARTBEAT</th><th className="px-4 py-3 font-medium">STATUS</th><th className="px-4 py-3 font-medium">ACTIONS</th></tr></thead>
            <tbody>
              {rows.map((worker) => (
                <tr key={worker.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-3"><span className="flex items-center gap-2 text-[11px] font-medium"><Cpu className="size-3.5 text-muted-foreground" />{worker.hostname}</span><span className="ml-[22px] font-mono text-[9px] text-muted-foreground">{worker.id.slice(0, 8)}</span></td>
                  <td className="px-4 py-3 text-[10px] text-muted-foreground">{worker.operating_system} · {worker.architecture}</td>
                  <td className="px-4 py-3 font-mono text-[10px] text-muted-foreground">{worker.compiler_version ?? worker.rust_version ?? "—"}</td>
                  <td className="px-4 py-3 text-[10px] tabular-nums">{worker.cpu_count === null ? "—" : `${worker.cpu_count} cores`}</td>
                  <td className="px-4 py-3 text-[10px] text-muted-foreground">{formatTimestamp(worker.last_heartbeat_at)}</td>
                  <td className="px-4 py-3"><span className={`flex items-center gap-1.5 text-[10px] ${worker.status === "healthy" ? "text-primary" : "text-muted-foreground"}`}><span className={`size-1.5 rounded-full ${worker.status === "healthy" ? "bg-primary" : "bg-muted-foreground"}`} />{worker.status}</span></td>
                  <td className="px-4 py-3"><div className="flex items-center gap-1.5"><button disabled={busy} onClick={() => rotate(worker)} className="rounded-md border border-border px-2 py-1 text-[10px] text-muted-foreground hover:bg-accent disabled:opacity-50">Rotate token</button><button disabled={busy} onClick={() => { setError(null); setPendingRevoke(worker) }} className="rounded-md border border-border px-2 py-1 text-[10px] text-muted-foreground hover:bg-accent disabled:opacity-50">Revoke</button></div></td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="p-6 text-center text-xs text-muted-foreground">{snapshot.connected ? "No registered workers match this search." : "No worker registry data available."}</p>}
        </div>
      </section>

      {registerOpen && (
        <Modal title="Register a worker" description="Credentials are generated by the control plane and shown only once." onClose={() => setRegisterOpen(false)}>
          <form onSubmit={register} className="flex flex-col gap-3">
            <label className={labelClass}>Hostname *<input className={inputClass} required value={form.hostname} onChange={(event) => update("hostname", event.target.value)} placeholder="builder-01.internal" /></label>
            <div className="grid grid-cols-2 gap-3">
              <label className={labelClass}>Operating system<select className={inputClass} value={form.operating_system} onChange={(event) => update("operating_system", event.target.value)}><option value="linux">linux</option><option value="darwin">darwin</option><option value="windows">windows</option></select></label>
              <label className={labelClass}>Architecture<select className={inputClass} value={form.architecture} onChange={(event) => update("architecture", event.target.value)}><option value="x86_64">x86_64</option><option value="aarch64">aarch64</option></select></label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {(["rust_version", "cargo_version", "compiler_version", "cache_version"] as const).map((field) => <label key={field} className={labelClass}>{field.replace("_", " ")}<input className={inputClass} value={form[field]} onChange={(event) => update(field, event.target.value)} /></label>)}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className={labelClass}>CPU count<input className={inputClass} type="number" min={1} max={4096} value={form.cpu_count} onChange={(event) => update("cpu_count", event.target.value)} /></label>
              <label className={labelClass}>Memory (bytes)<input className={inputClass} type="number" min={0} value={form.memory_bytes} onChange={(event) => update("memory_bytes", event.target.value)} /></label>
            </div>
            <label className={labelClass}>Cache config (JSON, no credentials)<textarea className="h-16 rounded-md border border-border bg-background p-2 text-[11px] text-foreground outline-none focus:border-primary" value={form.cache_config} onChange={(event) => update("cache_config", event.target.value)} /></label>
            <div className="mt-2 flex justify-end gap-2"><button type="button" onClick={() => setRegisterOpen(false)} className="h-8 rounded-md border border-border px-3 text-[11px] text-muted-foreground hover:bg-accent">Cancel</button><button type="submit" disabled={busy} className="h-8 rounded-md bg-primary px-3 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50">{busy ? "Working…" : "Register worker"}</button></div>
          </form>
        </Modal>
      )}

      {pendingRevoke && (
        <Modal title="Revoke worker" description="The current token stops authenticating immediately. This cannot be undone." onClose={() => setPendingRevoke(null)}>
          <p className="text-[11px] text-muted-foreground">Revoke <span className="font-medium text-foreground">{pendingRevoke.hostname}</span>?</p>
          <div className="mt-5 flex justify-end gap-2"><button onClick={() => setPendingRevoke(null)} className="h-8 rounded-md border border-border px-3 text-[11px] text-muted-foreground hover:bg-accent">Cancel</button><button onClick={revoke} disabled={busy} className="h-8 rounded-md bg-primary px-3 text-[11px] font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50">{busy ? "Revoking…" : "Revoke worker"}</button></div>
        </Modal>
      )}

      {tokenResult && <TokenDialog result={tokenResult} onClose={() => setTokenResult(null)} />}
    </>
  )
}

function TokenDialog({ result, onClose }: { result: TokenResult; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(result.token)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  return (
    <Modal title={result.title} description="Store this token securely. It is returned only once and is not saved by the dashboard." onClose={onClose}>
      <div className="flex items-center gap-2 rounded-md border border-border bg-background p-2"><code className="min-w-0 flex-1 truncate font-mono text-[11px]">{result.token}</code><button onClick={copy} className="flex h-7 items-center gap-1.5 rounded-md border border-border px-2 text-[10px] text-muted-foreground hover:bg-accent">{copied ? <Check className="size-3" /> : <Copy className="size-3" />}{copied ? "Copied" : "Copy"}</button></div>
      <div className="mt-5 flex justify-end"><button onClick={onClose} className="h-8 rounded-md bg-primary px-3 text-[11px] font-medium text-primary-foreground hover:opacity-90">Done</button></div>
    </Modal>
  )
}

function Modal({ title, description, onClose, children }: { title: string; description: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-lg border border-border bg-card p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-4"><div><h2 className="text-[14px] font-semibold">{title}</h2><p className="mt-1 text-[10px] text-muted-foreground">{description}</p></div><button onClick={onClose} aria-label="Close dialog" className="rounded-md p-1 text-muted-foreground hover:bg-accent"><X className="size-4" /></button></div>
        {children}
      </div>
    </div>
  )
}
