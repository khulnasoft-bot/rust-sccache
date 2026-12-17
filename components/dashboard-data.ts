import type { ComponentType } from "react"
import {
  Activity, Bell, Boxes, Cloud, Cpu, Database, Layers3, Plug,
  Server, Settings2, SlidersHorizontal, Terminal,
} from "lucide-react"

export type IconType = ComponentType<{ className?: string; strokeWidth?: number }>

export const iconMap: Record<string, IconType> = {
  Overview: Boxes,
  "Cache analytics": Activity,
  "Memory server": Server,
  "Cache storage": Database,
  "Build workers": Cpu,
  "AWS infrastructure": Cloud,
  Integrations: Plug,
  Projects: Boxes,
  Configurations: SlidersHorizontal,
  Logs: Terminal,
  Alerts: Bell,
  Settings: Settings2,
}

export const navigationGroups = [
  {
    label: "PLATFORM",
    items: ["Overview", "Cache analytics", "Memory server", "Cache storage"],
  },
  {
    label: "OPERATIONS",
    items: ["Build workers", "AWS infrastructure", "Integrations", "Projects", "Configurations"],
  },
  {
    label: "OBSERVABILITY",
    items: ["Logs", "Alerts", "Settings"],
  },
]
