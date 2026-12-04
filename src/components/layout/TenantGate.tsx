"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Database, ShieldAlert } from "lucide-react";
import type {
  SessionPayload,
  UserRole,
  WorkerPermissionKey,
} from "@/domain/types";
import { hasWorkerPermission } from "@/lib/auth/rbac";
import { authRepository } from "@/repositories";
import { Button, EmptyState, Skeleton } from "@/components/ui/primitives";

export function TenantGate({
  allowedRoles,
  requiredPermission,
  children,
}: {
  allowedRoles?: UserRole[];
  requiredPermission?: WorkerPermissionKey;
  children: (session: SessionPayload & { tenantId: string }) => React.ReactNode;
}) {
  const router = useRouter();
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [blockedReason, setBlockedReason] = useState<
    | "unauthenticated"
    | "subscription"
    | "forbidden_role"
    | "forbidden_permission"
    | null
  >(null);

  useEffect(() => {
    let active = true;
    authRepository
      .verifyLiveSession()
      .then((check) => {
        if (!active) return;
        if (check.status === "unauthenticated") {
          setBlockedReason("unauthenticated");
          setLoading(false);
          router.replace("/login");
          return;
        }
        if (check.session.role === "super_admin") {
          setLoading(false);
          router.replace("/admin");
          return;
        }
        if (check.status === "subscription_blocked") {
          setBlockedReason("subscription");
          setLoading(false);
          router.replace("/subscription-blocked");
          return;
        }
        if (allowedRoles && !allowedRoles.includes(check.session.role)) {
          setSession(check.session);
          setBlockedReason("forbidden_role");
          setLoading(false);
          return;
        }
        if (
          requiredPermission &&
          !hasWorkerPermission(check.session, requiredPermission)
        ) {
          setSession(check.session);
          setBlockedReason("forbidden_permission");
          setLoading(false);
          return;
        }
        setSession(check.session);
        setBlockedReason(null);
        setLoading(false);
      })
      .catch(() => {
        if (active) {
          setBlockedReason("unauthenticated");
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [allowedRoles, requiredPermission, router]);

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl space-y-6">
        <Skeleton className="h-24 rounded-none" />
        <Skeleton className="h-96 rounded-none" />
      </div>
    );
  }

  if (
    (blockedReason === "forbidden_role" ||
      blockedReason === "forbidden_permission") &&
    session
  ) {
    return (
      <EmptyState
        icon={<ShieldAlert className="h-6 w-6 text-amber-600" />}
        title={
          blockedReason === "forbidden_permission"
            ? "Feature Not Enabled for Your Account"
            : "Access Restricted for Your Role"
        }
        description={
          blockedReason === "forbidden_permission"
            ? "Your workspace admin has not enabled this tool for your login. Ask your admin to tick this permission under Team & Credentials if needed."
            : `Your account role (${session.role.replace("_", " ")}) is not authorized to open this workspace section.`
        }
        action={
          <Link href="/app">
            <Button>Return to Dashboard</Button>
          </Link>
        }
      />
    );
  }

  if (!session?.tenantId || blockedReason) {
    return (
      <EmptyState
        icon={<Database className="h-6 w-6" />}
        title="Tenant Session Required"
        description="Sign in with an active organization account issued by the platform Super Admin."
        action={
          <Link href="/login">
            <Button>Go to Sign In</Button>
          </Link>
        }
      />
    );
  }

  return <>{children(session as SessionPayload & { tenantId: string })}</>;
}
