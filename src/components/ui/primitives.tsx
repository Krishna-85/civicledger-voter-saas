"use client";

import React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex max-w-full items-center justify-center gap-1.5 sm:gap-2 whitespace-normal sm:whitespace-nowrap text-center leading-tight font-medium control-radius transition-premium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5865F2] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 cursor-pointer [&>svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-[#5865F2] text-white hover:bg-[#4752c4] active:scale-95 shadow-sm",
        secondary:
          "bg-slate-100 text-slate-900 hover:bg-slate-200 border border-slate-200 active:scale-95",
        outline:
          "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 active:scale-95",
        success:
          "bg-[#10B981] text-white hover:bg-[#059669] active:scale-95 shadow-sm",
        ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
      },
      size: {
        sm: "min-h-9 h-auto px-3 py-1.5 text-xs",
        md: "min-h-10 h-auto px-4 py-2 text-sm",
        lg: "min-h-11 h-auto px-5 py-2.5 text-sm",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export function Button({ className, variant, size, ...props }: ButtonProps) {
  return (
    <button
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export function Card({
  className,
  staggerIndex = 0,
  children,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & { staggerIndex?: number }) {
  return (
    <div
      style={{ animationDelay: `${staggerIndex * 100}ms` }}
      className={cn("card-surface animate-fade-in-up p-6", className)}
      {...props}
    >
      {children}
    </div>
  );
}

export function Badge({
  children,
  tone = "neutral",
  className,
}: {
  children: React.ReactNode;
  tone?: "neutral" | "brand" | "success" | "amber" | "danger";
  className?: string;
}) {
  const toneClasses: Record<typeof tone, string> = {
    neutral: "bg-slate-100 text-slate-700 border-slate-200",
    brand: "bg-[#5865F2]/10 text-[#5865F2] border-[#5865F2]/20",
    success: "bg-emerald-50 text-emerald-700 border-emerald-200",
    amber: "bg-amber-50 text-amber-700 border-amber-200",
    danger: "bg-red-50 text-red-700 border-red-200",
  };
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium",
        toneClasses[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

export function ShimmerProgress({
  value,
  label,
}: {
  value: number;
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div className="w-full">
      {label && (
        <div className="mb-1.5 flex items-center justify-between text-xs text-slate-600">
          <span>{label}</span>
          <span className="tabular-nums-mono font-semibold text-slate-900">
            {clamped}%
          </span>
        </div>
      )}
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
        <div
          className="shimmer-bar h-full rounded-full bg-gradient-to-r from-amber-400 to-amber-500 transition-premium"
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

export function BreathingFab({
  onClick,
  label,
  icon,
}: {
  onClick?: () => void;
  label: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="no-print fixed bottom-20 right-4 lg:bottom-6 lg:right-6 z-40">
      <div
        aria-hidden="true"
        className="animate-pulse-soft absolute inset-0 rounded-full bg-[#5865F2]/35 blur-md"
      />
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        title={label}
        className="group relative flex h-13 w-13 items-center justify-center rounded-full bg-[#5865F2] text-white shadow-xl transition-premium hover:bg-[#4752c4] active:scale-95 cursor-pointer"
      >
        <span className="transition-premium group-hover:rotate-12">{icon}</span>
      </button>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn("animate-pulse rounded-none bg-slate-200/70", className)}
    />
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="card-surface flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-none bg-slate-100 text-slate-600">
        {icon}
      </div>
      <h3 className="text-base font-bold tracking-tight text-slate-900">
        {title}
      </h3>
      <p className="mt-1 max-w-md text-sm text-slate-600">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
