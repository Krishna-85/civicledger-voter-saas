"use client";

import React from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { TrendBucket } from "@/features/dashboard/analytics-calc";
import { Card } from "@/components/ui/primitives";

function GlassTrendTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number;
    color?: string;
  }>;
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;

  return (
    <div className="glass-tooltip px-3.5 py-2.5 shadow-lg text-xs">
      <p className="font-semibold text-slate-900">{label}</p>
      <div className="mt-1.5 space-y-1">
        {payload.map((entry) => (
          <div
            key={entry.name}
            className="flex items-center justify-between gap-4"
          >
            <span className="flex items-center gap-1.5 text-slate-600">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color }}
              />
              {entry.name}
            </span>
            <span className="tabular-nums-mono font-bold text-slate-900">
              {entry.value ?? 0}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function DualLineTrendChart({
  data,
  period,
  onPeriodChange,
}: {
  data: TrendBucket[];
  period: 7 | 30 | 90;
  onPeriodChange: (next: 7 | 30 | 90) => void;
}) {
  const hasAnyActivity = data.some(
    (d) => d.votersAdded > 0 || d.verifiedOrSurveyed > 0
  );

  return (
    <Card className="p-7 h-full flex flex-col">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold tracking-tight text-slate-900">
            Voter Additions &amp; Verification Activity
          </h2>
          <p className="text-xs text-slate-500">
            Computed directly from IndexedDB voter timestamps and survey
            responses
          </p>
        </div>

        <div
          role="group"
          aria-label="Chart time period"
          className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100/80 p-1"
        >
          {([7, 30, 90] as const).map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => onPeriodChange(days)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-premium cursor-pointer ${
                period === days
                  ? "bg-[#5865F2] text-white shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {days}d
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-4 text-xs">
        <span className="inline-flex items-center gap-1.5 text-slate-600">
          <span className="h-2.5 w-2.5 rounded-full bg-[#5865F2]" />
          Voters Added
        </span>
        <span className="inline-flex items-center gap-1.5 text-slate-600">
          <span className="h-2.5 w-2.5 rounded-full bg-[#10B981]" />
          Verified / Surveyed
        </span>
      </div>

      <div className="mt-4 h-72 w-full">
        {!hasAnyActivity ? (
          <div className="flex h-full flex-col items-center justify-center rounded-none border border-dashed border-slate-200 bg-slate-50/60 p-6 text-center">
            <p className="text-sm font-semibold text-slate-800">
              No Activity Recorded in Last {period} Days
            </p>
            <p className="mt-1 max-w-sm text-xs text-slate-500">
              Add or import voter records or record survey responses to populate
              real daily trend lines.
            </p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={data}
              margin={{ top: 10, right: 10, left: -18, bottom: 0 }}
            >
              <defs>
                <linearGradient id="blurpleArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#5865F2" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#5865F2" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="emeraldArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10B981" stopOpacity={0.22} />
                  <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: "#64748b" }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fontSize: 11, fill: "#64748b" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<GlassTrendTooltip />} />
              <Area
                type="monotone"
                dataKey="votersAdded"
                name="Voters Added"
                stroke="#5865F2"
                strokeWidth={3.5}
                fill="url(#blurpleArea)"
                animationDuration={2500}
                dot={{ r: 3, fill: "#5865F2", strokeWidth: 2, stroke: "#fff" }}
                activeDot={{ r: 6, fill: "#5865F2", stroke: "#fff", strokeWidth: 2 }}
              />
              <Area
                type="monotone"
                dataKey="verifiedOrSurveyed"
                name="Verified / Surveyed"
                stroke="#10B981"
                strokeWidth={3.5}
                fill="url(#emeraldArea)"
                animationDuration={2500}
                dot={{ r: 3, fill: "#10B981", strokeWidth: 2, stroke: "#fff" }}
                activeDot={{ r: 6, fill: "#10B981", stroke: "#fff", strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </Card>
  );
}
