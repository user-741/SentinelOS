"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const AXIS = { stroke: "hsl(215 12% 45%)", fontSize: 11, tickLine: false, axisLine: false } as const;
const GRID = "hsl(220 10% 16%)";
const TOOLTIP = {
  contentStyle: { background: "hsl(220 12% 13%)", border: "1px solid hsl(220 10% 20%)", borderRadius: 6, fontSize: 12 },
  labelStyle: { color: "hsl(215 12% 65%)" },
};

export const SERIES = { cpu: "hsl(213 88% 60%)", memory: "hsl(180 55% 48%)", disk: "hsl(38 92% 55%)", net: "hsl(265 60% 66%)" };
export const STATUS_COLORS: Record<string, string> = {
  Online: "hsl(152 60% 45%)",
  Warning: "hsl(38 92% 55%)",
  Critical: "hsl(0 78% 58%)",
  Maintenance: "hsl(265 60% 66%)",
  Offline: "hsl(215 12% 40%)",
};

function timeTick(iso: string, spanHours: number) {
  const d = new Date(iso);
  return spanHours > 48
    ? d.toLocaleDateString("en-AU", { day: "numeric", month: "short" })
    : d.toLocaleTimeString("en-AU", { hour: "2-digit", minute: "2-digit", hour12: false });
}

/** Fleet or device CPU / memory history. `data` comes straight from the metrics query. */
export function UtilisationChart({
  data,
  spanHours = 24,
  series = ["cpu", "memory"],
  height = 240,
}: {
  data: { t: string; cpu?: number | null; memory?: number | null; disk?: number | null }[];
  spanHours?: number;
  series?: ("cpu" | "memory" | "disk")[];
  height?: number;
}) {
  const label = { cpu: "CPU", memory: "Memory", disk: "Disk" };
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        <defs>
          {series.map((s) => (
            <linearGradient key={s} id={`g-${s}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={SERIES[s]} stopOpacity={0.25} />
              <stop offset="100%" stopColor={SERIES[s]} stopOpacity={0} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="t" {...AXIS} tickFormatter={(v) => timeTick(v, spanHours)} minTickGap={40} />
        <YAxis {...AXIS} domain={[0, 100]} tickFormatter={(v) => `${v}%`} width={48} />
        <Tooltip
          {...TOOLTIP}
          labelFormatter={(v) => new Date(v as string).toLocaleString("en-AU", { dateStyle: "medium", timeStyle: "short" })}
          formatter={(v, name) => [v === null || v === undefined ? "—" : `${Number(v).toFixed(1)}%`, name]}
        />
        <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
        {series.map((s) => (
          <Area
            key={s}
            type="monotone"
            dataKey={s}
            name={label[s]}
            stroke={SERIES[s]}
            strokeWidth={1.75}
            fill={`url(#g-${s})`}
            connectNulls={false}
            isAnimationActive={false}
            dot={false}
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function NetworkChart({ data, height = 200 }: { data: { t: string; netIn: number | null; netOut: number | null }[]; height?: number }) {
  const kb = (v: number) => (v >= 1024 * 1024 ? `${(v / 1024 / 1024).toFixed(1)} MB/s` : `${(v / 1024).toFixed(0)} KB/s`);
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="t" {...AXIS} tickFormatter={(v) => timeTick(v, 24)} minTickGap={40} />
        <YAxis {...AXIS} tickFormatter={kb} width={70} />
        <Tooltip {...TOOLTIP} labelFormatter={(v) => new Date(v as string).toLocaleString("en-AU")} formatter={(v, n) => [kb(Number(v)), n]} />
        <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
        <Line type="monotone" dataKey="netIn" name="Inbound" stroke={SERIES.memory} dot={false} strokeWidth={1.5} isAnimationActive={false} />
        <Line type="monotone" dataKey="netOut" name="Outbound" stroke={SERIES.net} dot={false} strokeWidth={1.5} isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function HorizontalBars({ data, height = 200, colorBy }: { data: { name: string; value: number }[]; height?: number; colorBy?: Record<string, string> }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={GRID} horizontal={false} />
        <XAxis type="number" {...AXIS} allowDecimals={false} />
        <YAxis type="category" dataKey="name" {...AXIS} width={140} />
        <Tooltip {...TOOLTIP} cursor={{ fill: "hsl(220 10% 16% / 0.5)" }} formatter={(v) => [v, "Devices"]} />
        <Bar dataKey="value" radius={[0, 4, 4, 0]} isAnimationActive={false} maxBarSize={22}>
          {data.map((d) => (
            <Cell key={d.name} fill={colorBy?.[d.name] ?? SERIES.cpu} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
