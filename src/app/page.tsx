"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Database,
  Lock,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { authRepository } from "@/repositories";
import { Badge, Button, Card } from "@/components/ui/primitives";

export default function HomePage() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    authRepository
      .verifyLiveSession()
      .then((check) => {
        if (!active) return;
        if (check.status === "authenticated") {
          router.replace(
            check.session.role === "super_admin" ? "/admin" : "/app"
          );
          return;
        }
        if (check.status === "subscription_blocked") {
          router.replace("/subscription-blocked");
          return;
        }
        setChecking(false);
      })
      .catch(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[#f8fafc] p-6 overflow-hidden">
      <div
        aria-hidden="true"
        className="ambient-blob fixed -top-24 -left-16 h-96 w-96 rounded-full bg-[#5865F2]"
      />
      <div
        aria-hidden="true"
        className="ambient-blob fixed bottom-0 right-0 h-96 w-96 rounded-full bg-[#10B981]"
        style={{ animationDelay: "-7s" }}
      />

      <div className="relative z-10 mx-auto max-w-4xl w-full space-y-6">
        <Card className="p-8">
          <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="brand">Multi-Tenant SaaS</Badge>
                <Badge tone="success">Offline-First IndexedDB</Badge>
                <Badge tone="neutral">Admin-Provisioned Access</Badge>
              </div>
              <h1 className="mt-3 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                CivicLedger Enterprise Voter Management
              </h1>
              <p className="mt-2 max-w-xl text-sm text-slate-600">
                Role-isolated electoral operations workspace. Client
                organization accounts are provisioned exclusively by the
                platform Super Admin with strict tenant separation.
              </p>
            </div>

            <div className="shrink-0">
              <Link href="/login">
                <Button size="lg" disabled={checking}>
                  <Lock className="h-4 w-4" />
                  {checking ? "Checking Session..." : "Sign In to Workspace"}
                </Button>
              </Link>
            </div>
          </div>
        </Card>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          <Card staggerIndex={0} className="p-6">
            <div className="flex h-10 w-10 items-center justify-center rounded-none bg-[#5865F2]/10 text-[#5865F2]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-sm font-bold text-slate-900">
              Strict Role Isolation
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Super Admin (`/admin`) and Tenant Workspaces (`/app`) are strictly
              isolated with live session and subscription verification.
            </p>
          </Card>

          <Card staggerIndex={1} className="p-6">
            <div className="flex h-10 w-10 items-center justify-center rounded-none bg-emerald-50 text-[#10B981]">
              <Database className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-sm font-bold text-slate-900">
              Offline-First IndexedDB
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Full voter rolls, booths, reference lists, surveys, CSV/XLSX
              import/export, and JSON backups work offline.
            </p>
          </Card>

          <Card staggerIndex={2} className="p-6">
            <div className="flex h-10 w-10 items-center justify-center rounded-none bg-amber-50 text-amber-600">
              <Sparkles className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-sm font-bold text-slate-900">
              Controlled Onboarding
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Self-registration is disabled. Every client organization signs in
              only using credentials issued by the platform owner.
            </p>
          </Card>
        </div>
      </div>
    </div>
  );
}
