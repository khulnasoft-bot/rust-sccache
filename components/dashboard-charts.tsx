"use client"

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts"
import { cacheSeries, memorySeries } from "./dashboard-data"

const weeklySeries = [
  { time: "Mon", hits: 318, misses: 82 },
  { time: "Tue", hits: 354, misses: 76 },
  { time: "Wed", hits: 331, misses: 91 },
  { time: "Thu", hits: 402, misses: 84 },
  { time: "Fri", hits: 379, misses: 72 },
  { time: "Sat", hits: 294, misses: 63 },
  { time: "Sun", hits: 346, misses: 68 },
]

const hourlySeries = cacheSeries.slice(-4)

const tooltipStyle = {
  background: "#101317",
  border: "1px solid #252a31",
  borderRadius: 10,
  color: "#e9edf1",
  fontSize: 12,
}

export function CacheChart({ period = "24 hours" }: { period?: string }) {
  const data = period === "1 hour" ? hourlySeries : period === "7 days" ? weeklySeries : cacheSeries
  return (
    <div className="h-[245px] w-full" role="img" aria-label="Sample cache hits and misses over the last 24 hours">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 6, bottom: 0, left: -20 }}>
          <defs>
            <linearGradient id="hitFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#45d6b5" stopOpacity={0.2} />
              <stop offset="100%" stopColor="#45d6b5" stopOpacity={0} />
            </linearGradient>
            <linearGradient id="missFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#87919e" stopOpacity={0.12} />
              <stop offset="100%" stopColor="#87919e" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#252a31" strokeDasharray="3 5" vertical={false} />
          <XAxis dataKey="time" axisLine={false} tickLine={false} tick={{ fill: "#87919e", fontSize: 11 }} dy={9} />
          <YAxis axisLine={false} tickLine={false} tick={{ fill: "#87919e", fontSize: 11 }} tickFormatter={(value) => `${value}k`} />
          <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: "#87919e", strokeDasharray: "3 4" }} />
          <Area type="monotone" dataKey="hits" name="Cache hits" stroke="#45d6b5" strokeWidth={2} fill="url(#hitFill)" />
          <Area type="monotone" dataKey="misses" name="Cache misses" stroke="#87919e" strokeWidth={1.5} fill="url(#missFill)" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

export function MemoryChart() {
  return (
    <div className="h-[190px] w-full" role="img" aria-label="Sample memory cache usage over the last 24 hours">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={memorySeries} margin={{ top: 12, right: 4, bottom: 0, left: -20 }}>
          <defs>
            <linearGradient id="redisFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#45d6b5" stopOpacity={0.16} />
              <stop offset="100%" stopColor="#45d6b5" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#252a31" strokeDasharray="3 5" vertical={false} />
          <XAxis dataKey="time" axisLine={false} tickLine={false} tick={{ fill: "#87919e", fontSize: 10 }} dy={8} />
          <YAxis axisLine={false} tickLine={false} tick={{ fill: "#87919e", fontSize: 10 }} tickFormatter={(value) => `${value}%`} />
          <Tooltip contentStyle={tooltipStyle} />
          <Area type="monotone" dataKey="redis" name="Redis · L1" stroke="#45d6b5" strokeWidth={2} fill="url(#redisFill)" />
          <Area type="monotone" dataKey="disk" name="Local disk · L0" stroke="#87919e" strokeWidth={1.5} fill="transparent" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
