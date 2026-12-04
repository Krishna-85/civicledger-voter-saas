"use client";

import React from "react";
import Link from "next/link";
import { AlertTriangle, FileQuestion } from "lucide-react";
import { Button, Card, Skeleton } from "@/components/ui/primitives";

export function RouteErrorFallback({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <Card className="max-w-md w-full p-7 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-none bg-red-50 text-red-600">
          <AlertTriangle className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-bold tracking-tight text-slate-900">
          Something went wrong
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          {error.message || "An unexpected route error occurred."}
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Button onClick={reset}>Try Again</Button>
          <Link href="/">
            <Button variant="outline">Back Home</Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}

export function RouteLoadingSkeleton() {
  return (
    <div className="p-6 space-y-6">
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <Skeleton className="h-36 rounded-none" />
        <Skeleton className="h-36 rounded-none" />
        <Skeleton className="h-36 rounded-none" />
      </div>
      <Skeleton className="h-72 rounded-none" />
    </div>
  );
}

export function RouteNotFoundView() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center p-6">
      <Card className="max-w-md w-full p-7 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-none bg-slate-100 text-slate-700">
          <FileQuestion className="h-6 w-6" />
        </div>
        <h2 className="text-lg font-bold tracking-tight text-slate-900">
          Page Not Found
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          The requested workspace route does not exist.
        </p>
        <div className="mt-6">
          <Link href="/">
            <Button>Return to Workspace Entry</Button>
          </Link>
        </div>
      </Card>
    </div>
  );
}
