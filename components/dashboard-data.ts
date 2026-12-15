export const navigationGroups = [
  {
    label: "PLATFORM",
    items: ["Overview", "Cache analytics", "Memory server", "Cache storage"],
  },
  {
    label: "OPERATIONS",
    items: ["Build workers", "AWS infrastructure", "Integrations", "Configurations"],
  },
  {
    label: "OBSERVABILITY",
    items: ["Logs", "Alerts", "Settings"],
  },
]

export const navIcons: Record<string, string> = {
  Overview: "grid",
  "Cache analytics": "chart",
  "Memory server": "server",
  "Cache storage": "database",
  "Build workers": "workers",
  "AWS infrastructure": "cloud",
  Integrations: "plug",
  Configurations: "sliders",
  Logs: "logs",
  Alerts: "bell",
  Settings: "settings",
}

export const cacheSeries = [
  { time: "00:00", hits: 38, misses: 13 },
  { time: "02:00", hits: 31, misses: 10 },
  { time: "04:00", hits: 45, misses: 14 },
  { time: "06:00", hits: 39, misses: 11 },
  { time: "08:00", hits: 57, misses: 18 },
  { time: "10:00", hits: 48, misses: 12 },
  { time: "12:00", hits: 67, misses: 17 },
  { time: "14:00", hits: 59, misses: 14 },
  { time: "16:00", hits: 74, misses: 20 },
  { time: "18:00", hits: 64, misses: 16 },
  { time: "20:00", hits: 83, misses: 22 },
  { time: "22:00", hits: 71, misses: 17 },
]

export const memorySeries = [
  { time: "00:00", disk: 32, redis: 47 },
  { time: "04:00", disk: 35, redis: 52 },
  { time: "08:00", disk: 39, redis: 56 },
  { time: "12:00", disk: 43, redis: 59 },
  { time: "16:00", disk: 45, redis: 62 },
  { time: "20:00", disk: 49, redis: 66 },
  { time: "23:59", disk: 52, redis: 69 },
]

export const workers = [
  { name: "rust-builder-a", region: "us-east-1a", platform: "Ubuntu · x86_64", version: "rustc 1.82.0", status: "Healthy", load: "34%", seen: "12 sec ago" },
  { name: "rust-builder-b", region: "us-east-1b", platform: "Ubuntu · arm64", version: "rustc 1.82.0", status: "Healthy", load: "62%", seen: "18 sec ago" },
  { name: "llvm-runner-01", region: "us-west-2a", platform: "Ubuntu · x86_64", version: "clang 18.1.8", status: "Healthy", load: "21%", seen: "24 sec ago" },
  { name: "ci-runner-04", region: "eu-west-1a", platform: "Ubuntu · x86_64", version: "rustc 1.81.0", status: "Idle", load: "4%", seen: "1 min ago" },
]

export const events = [
  { title: "Worker registered", detail: "rust-builder-b joined us-east-1", time: "2 min ago", kind: "worker" },
  { title: "Cache warm-up complete", detail: "L1 Redis · 14,208 artifacts", time: "18 min ago", kind: "cache" },
  { title: "S3 lifecycle rule applied", detail: "Expired artifacts transitioned to IA", time: "43 min ago", kind: "storage" },
  { title: "Worker heartbeat received", detail: "llvm-runner-01 · healthy", time: "1 hr ago", kind: "worker" },
]
