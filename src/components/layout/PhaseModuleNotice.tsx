"use client";

import React from "react";
import { Layers } from "lucide-react";
import { Badge, Card } from "@/components/ui/primitives";

export function PhaseModuleNotice({
  phase,
  title,
  description,
}: {
  phase: string;
  title: string;
  description: string;
}) {
  return (
    <Card className="p-7">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-none bg-[#5865F2]/10 text-[#5865F2]">
            <Layers className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              {title}
            </h1>
            <p className="text-sm text-slate-600">{description}</p>
          </div>
        </div>
        <Badge tone="brand">{phase}</Badge>
      </div>
    </Card>
  );
}
