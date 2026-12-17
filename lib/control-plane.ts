/**
 * Server-side control-plane client. Never import this from a client component:
 * the administrative bearer token must stay on the server.
 */

import { loadAwsState } from "./aws-provider"

export type ConnectionReason =
  | "not_configured"
  | "unauthorized"
  | "unreachable"
  | "partial"

export type ProviderStatus = {
  name: string
  configured: boolean
  status: string
}

export type DashboardPayload = {
  generated_at: string
  workers: { registered: number; healthy: number; stale: number }
  cache: {
    connected: boolean
    hits: number | null
    misses: number | null
    hit_ratio: number | null
    lookup_latency_ms: number | null
  }
  providers: ProviderStatus[]
}

export type WorkerRecord = {
  id: string
  hostname: string
  operating_system: string
  architecture: string
  rust_version: string | null
  cargo_version: string | null
  compiler_version: string | null
  cache_version: string | null
  cpu_count: number | null
  memory_bytes: number | null
  cache_config: unknown
  created_at: string
  last_heartbeat_at: string
  status: string
}

export type WorkerListPayload = {
  items: WorkerRecord[]
  next_offset: number | null
}

export type AuditEvent = {
  id: string
  actor_type: string
  actor_id: string
  action: string
  target_id: string | null
  metadata: Record<string, unknown>
  created_at: string
}

export type EventListPayload = {
  items: AuditEvent[]
  next_offset: number | null
}

export type ProjectRecord = {
  id: string
  name: string
  slug: string
  storage_provider: string
  storage_bucket: string | null
  storage_prefix: string
  storage_region: string | null
  storage_endpoint: string | null
  cache_key_prefix: string
  lifecycle_days: number | null
  metadata: Record<string, unknown>
  created_at: string
  updated_at: string
}

export type ProjectListPayload = {
  items: ProjectRecord[]
  next_offset: number | null
}

export type CacheStatsPayload = {
  connected: boolean
  status: string
  provider: string | null
  hits: number | null
  misses: number | null
  hit_ratio: number | null
  artifacts: number | null
  read_bytes: number | null
  write_bytes: number | null
  lookup_latency_ms: { p50: number | null; p95: number | null; p99: number | null }
}

export type CacheHealthPayload = {
  connected: boolean
  status: string
  provider: string | null
}

export type MemoryStatsPayload = {
  connected: boolean
  status: string
  cpu_percent: number | null
  memory_bytes: number | null
  allocated_bytes: number | null
  active_entries: number | null
  evictions: number | null
  uptime_seconds: number | null
}

export type StorageTier = {
  name: string
  provider: string
  status: string
  bytes_used: number | null
}

export type StoragePayload = {
  connected: boolean
  tiers: StorageTier[]
}

export type AwsService = "s3" | "ec2" | "elasticache"

export type AwsPayload = {
  connected: boolean
  status: string
  instances: string[]
  buckets: string[]
  cacheClusters: string[]
  objectCount: number | null
  services: Record<AwsService, boolean>
  details: Record<AwsService, string>
}

export type Integration = {
  name: string
  connected: boolean
  status?: string
  purpose: string
}

export type IntegrationsPayload = { items: Integration[] }

export type HealthPayload = {
  status: string
  service: string
  version: string
}

export type ReadyPayload = { status: string; database: string }

export type DashboardSnapshot = {
  generatedAt: string
  connected: boolean
  reason?: ConnectionReason
  health?: HealthPayload
  ready?: ReadyPayload
  dashboard?: DashboardPayload
  workers?: WorkerListPayload
  events?: EventListPayload
  cacheStats?: CacheStatsPayload
  cacheHealth?: CacheHealthPayload
  memoryStats?: MemoryStatsPayload
  storage?: StoragePayload
  aws?: AwsPayload
  integrations?: IntegrationsPayload
  projects?: ProjectListPayload
}

export class ControlPlaneError extends Error {
  constructor(
    readonly status: number,
    message?: string,
  ) {
    super(message ?? `control plane responded with ${status}`)
  }
}

export type RegisterWorkerInput = {
  hostname: string
  operating_system: string
  architecture: string
  rust_version?: string
  cargo_version?: string
  compiler_version?: string
  cache_version?: string
  cpu_count?: number
  memory_bytes?: number
  cache_config?: Record<string, unknown>
}

export type RegisterWorkerResult = {
  worker: WorkerRecord
  worker_token: string
  token_notice: string
}

export type RotateTokenResult = {
  worker_id: string
  worker_token: string
  token_notice: string
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const HOSTNAME_PATTERN = /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/

function adminToken(): string {
  // RACHCE_TOKEN is the global bearer when the control plane enforces it.
  const token = process.env.RACHCE_TOKEN || process.env.CONTROL_PLANE_ADMIN_TOKEN
  if (!token) {
    throw new ControlPlaneError(503, "Administrative access is not configured on the dashboard server.")
  }
  return token
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const baseUrl = (process.env.CONTROL_PLANE_URL ?? "http://127.0.0.1:8080").replace(/\/+$/, "")
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${adminToken()}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(5_000),
  })
  if (!response.ok) {
    let message: string | undefined
    try {
      const body = (await response.json()) as { error?: { message?: string } }
      message = body.error?.message
    } catch {
      // Upstream errors are not required to use the structured envelope.
    }
    throw new ControlPlaneError(response.status, message)
  }
  if (response.status === 204) return undefined as T
  const payload: unknown = await response.json()
  if (typeof payload !== "object" || payload === null) {
    throw new ControlPlaneError(response.status)
  }
  return payload as T
}

/** Validates the browser payload before it is forwarded to the control plane. */
export function parseRegisterInput(value: unknown): RegisterWorkerInput {
  if (typeof value !== "object" || value === null) {
    throw new ControlPlaneError(400, "A JSON object is required.")
  }
  const input = value as Record<string, unknown>
  const hostname = input.hostname
  const operatingSystem = input.operating_system
  const architecture = input.architecture
  if (typeof hostname !== "string" || !HOSTNAME_PATTERN.test(hostname)) {
    throw new ControlPlaneError(400, "hostname must be a valid 1–253 character host name.")
  }
  if (typeof operatingSystem !== "string" || !["linux", "darwin", "windows"].includes(operatingSystem)) {
    throw new ControlPlaneError(400, "operating_system must be linux, darwin, or windows.")
  }
  if (typeof architecture !== "string" || !["x86_64", "aarch64"].includes(architecture)) {
    throw new ControlPlaneError(400, "architecture must be x86_64 or aarch64.")
  }
  const versionFields = ["rust_version", "cargo_version", "compiler_version", "cache_version"] as const
  const versions: Record<string, string> = {}
  for (const field of versionFields) {
    const candidate = input[field]
    if (candidate === undefined || candidate === null || candidate === "") continue
    const maxLength = field === "compiler_version" ? 128 : 64
    if (typeof candidate !== "string" || candidate.length > maxLength || !/^[\x00-\x7F]+$/.test(candidate)) {
      throw new ControlPlaneError(400, `${field} must be a short ASCII string.`)
    }
    versions[field] = candidate
  }
  const cpuCount = parseOptionalInteger(input.cpu_count, 1, 4096, "cpu_count")
  const memoryBytes = parseOptionalInteger(input.memory_bytes, 0, Number.MAX_SAFE_INTEGER, "memory_bytes")
  const cacheConfig = input.cache_config ?? {}
  if (typeof cacheConfig !== "object" || cacheConfig === null || Array.isArray(cacheConfig)) {
    throw new ControlPlaneError(400, "cache_config must be a JSON object.")
  }
  return {
    hostname,
    operating_system: operatingSystem,
    architecture,
    ...versions,
    ...(cpuCount === undefined ? {} : { cpu_count: cpuCount }),
    ...(memoryBytes === undefined ? {} : { memory_bytes: memoryBytes }),
    cache_config: cacheConfig as Record<string, unknown>,
  }
}

function parseOptionalInteger(value: unknown, min: number, max: number, field: string): number | undefined {
  if (value === undefined || value === null || value === "") return undefined
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new ControlPlaneError(400, `${field} must be an integer between ${min} and ${max}.`)
  }
  return value
}

function workerIdPath(workerId: string): string {
  if (!UUID_PATTERN.test(workerId)) {
    throw new ControlPlaneError(400, "worker_id must be a UUID.")
  }
  return `/api/v1/workers/${workerId}`
}

export async function registerWorker(input: RegisterWorkerInput): Promise<RegisterWorkerResult> {
  return requestJson("/api/v1/workers/register", { method: "POST", body: JSON.stringify(input) })
}

export async function rotateWorkerToken(workerId: string): Promise<RotateTokenResult> {
  return requestJson(`${workerIdPath(workerId)}/rotate-token`, { method: "POST", body: "{}" })
}

export async function revokeWorker(workerId: string): Promise<void> {
  await requestJson<void>(workerIdPath(workerId), { method: "DELETE" })
}

export async function flushCache(): Promise<{ ok: boolean; message?: string }> {
  // The control plane fails closed when no real flush client exists.
  // A 204 would mean a real flush completed; 503 returns a structured error.
  await requestJson<void>("/api/v1/cache/flush", { method: "POST", body: "{}" })
  return { ok: true }
}

export type CreateProjectInput = {
  name: string
  slug: string
  storage_provider: string
  storage_bucket?: string
  storage_prefix?: string
  storage_region?: string
  storage_endpoint?: string
  cache_key_prefix?: string
  lifecycle_days?: number
}

export function parseProjectInput(value: unknown): CreateProjectInput {
  if (typeof value !== "object" || value === null) throw new ControlPlaneError(400, "A JSON object is required.")
  const input = value as Record<string, unknown>
  const name = input.name
  const slug = input.slug
  const provider = input.storage_provider ?? "none"
  if (typeof name !== "string" || name.trim().length < 1 || name.trim().length > 128) {
    throw new ControlPlaneError(400, "name must be 1-128 characters.")
  }
  if (typeof slug !== "string" || !/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(slug)) {
    throw new ControlPlaneError(400, "slug must be lowercase letters, numbers, and hyphens (3-64 chars).")
  }
  if (typeof provider !== "string" || !["none", "s3", "r2", "gcs", "azure_blob", "local"].includes(provider)) {
    throw new ControlPlaneError(400, "storage_provider is not supported.")
  }
  const opt = (key: string, max: number): string | undefined => {
    const v = input[key]
    if (v === undefined || v === null || v === "") return undefined
    if (typeof v !== "string" || v.length > max) throw new ControlPlaneError(400, `${key} is invalid.`)
    return v
  }
  const lifecycleRaw = input.lifecycle_days
  let lifecycle_days: number | undefined
  if (lifecycleRaw !== undefined && lifecycleRaw !== null && lifecycleRaw !== "") {
    if (typeof lifecycleRaw !== "number" || !Number.isInteger(lifecycleRaw) || lifecycleRaw < 1 || lifecycleRaw > 3650) {
      throw new ControlPlaneError(400, "lifecycle_days must be an integer between 1 and 3650.")
    }
    lifecycle_days = lifecycleRaw
  }
  return {
    name: name.trim(),
    slug,
    storage_provider: provider,
    storage_bucket: opt("storage_bucket", 128),
    storage_prefix: (typeof input.storage_prefix === "string" ? input.storage_prefix : "") || "",
    storage_region: opt("storage_region", 64),
    storage_endpoint: opt("storage_endpoint", 256),
    cache_key_prefix: (typeof input.cache_key_prefix === "string" ? input.cache_key_prefix : "") || "",
    ...(lifecycle_days === undefined ? {} : { lifecycle_days }),
  }
}

export async function createProject(input: CreateProjectInput): Promise<ProjectRecord> {
  return requestJson("/api/v1/projects", { method: "POST", body: JSON.stringify(input) })
}

export async function deleteProject(projectId: string): Promise<void> {
  if (!UUID_PATTERN.test(projectId)) throw new ControlPlaneError(400, "project_id must be a UUID.")
  await requestJson<void>(`/api/v1/projects/${projectId}`, { method: "DELETE" })
}

const ENDPOINTS = {
  health: "/health",
  ready: "/ready",
  dashboard: "/api/v1/dashboard",
  workers: "/api/v1/workers?limit=100",
  events: "/api/v1/events?limit=50",
  cacheStats: "/api/v1/cache/stats",
  cacheHealth: "/api/v1/cache/health",
  memoryStats: "/api/v1/memory/stats",
  storage: "/api/v1/storage",
  integrations: "/api/v1/integrations",
  projects: "/api/v1/projects?limit=100",
} as const

type EndpointKey = keyof typeof ENDPOINTS

function reasonFor(error: unknown): ConnectionReason {
  if (error instanceof ControlPlaneError) {
    if (error.status === 401 || error.status === 403) return "unauthorized"
    if (error.status === 503) return "not_configured"
  }
  return "unreachable"
}

/** Reflect only the AWS services that actually answered, not all of them. */
function applyAwsState(snapshot: DashboardSnapshot, aws: AwsPayload): void {
  if (!aws.connected) return

  const serviceFor: Record<string, keyof AwsPayload["services"]> = {
    aws_cache: "elasticache",
    aws_s3: "s3",
    aws_ec2: "ec2",
    aws_elasticache: "elasticache",
  }

  for (const provider of snapshot.dashboard?.providers ?? []) {
    const service = serviceFor[provider.name]
    if (service && aws.services[service]) {
      provider.configured = true
      provider.status = "connected"
    }
  }

  if (snapshot.integrations) {
    snapshot.integrations.items = snapshot.integrations.items.map((item) => {
      const service = serviceFor[item.name]
      return service && aws.services[service] ? { ...item, connected: true } : item
    })
  }

  if (snapshot.storage) {
    snapshot.storage.tiers = snapshot.storage.tiers.map((tier) => {
      if (tier.name === "L2" && aws.services.s3) return { ...tier, status: "connected" }
      if (tier.name === "L1" && aws.services.elasticache) return { ...tier, status: "connected" }
      return tier
    })
  }
}

/** Loads every read-only dashboard view in parallel. Safe to call per request. */
export async function loadDashboardSnapshot(): Promise<DashboardSnapshot> {
  const generatedAt = new Date().toISOString()
  if (!process.env.CONTROL_PLANE_ADMIN_TOKEN) {
    return { generatedAt, connected: false, reason: "not_configured" }
  }

  const keys = Object.keys(ENDPOINTS) as EndpointKey[]
  const [results, aws] = await Promise.all([
    Promise.allSettled(keys.map((key) => requestJson(ENDPOINTS[key]))),
    loadAwsState(),
  ])

  const snapshot: DashboardSnapshot = { generatedAt, connected: false, aws }
  applyAwsState(snapshot, aws)
  let privilegedSuccesses = 0
  let firstFailure: ConnectionReason | undefined

  keys.forEach((key, index) => {
    const result = results[index]
    if (result.status === "fulfilled") {
      // /health and /ready are public; they must not make a rejected admin credential look live.
      if (key !== "health" && key !== "ready") privilegedSuccesses += 1
      Object.assign(snapshot, { [key]: result.value })
    } else {
      firstFailure ??= reasonFor(result.reason)
    }
  })

  const failures = keys.length - privilegedSuccesses - 2
  snapshot.connected = privilegedSuccesses > 0
  snapshot.reason = failures > 0 ? (firstFailure ?? "partial") : undefined
  return snapshot
}
