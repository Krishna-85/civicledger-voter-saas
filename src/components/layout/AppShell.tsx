"use client";

import React, { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  Activity,
  BarChart3,
  Bell,
  BookOpenCheck,
  Building2,
  ClipboardCheck,
  ClipboardList,
  Contact,
  Database,
  FileSpreadsheet,
  Globe,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Megaphone,
  Menu,
  Plus,
  Radio,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  UserCircle2,
  Users,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { SessionPayload, WorkerPermissionKey } from "@/domain/types";
import { hasWorkerPermission } from "@/lib/auth/rbac";
import { authRepository, getDataProviderMode } from "@/repositories";
import { useAppLocale, useToast } from "@/components/providers/AppProviders";
import { Badge, BreathingFab, Button } from "@/components/ui/primitives";

export interface SidebarNavItem {
  href: string;
  labelKey: string;
  icon: React.ReactNode;
  permission?: WorkerPermissionKey;
  managerOnly?: boolean;
  adminOnly?: boolean;
}

const CLIENT_NAV_ITEMS: SidebarNavItem[] = [
  {
    href: "/app",
    labelKey: "dashboard",
    icon: <LayoutDashboard className="h-4 w-4" />,
  },
  {
    href: "/app/voters",
    labelKey: "voters",
    icon: <Database className="h-4 w-4" />,
    permission: "view_voters",
  },
  {
    href: "/app/panna",
    labelKey: "panna",
    icon: <BookOpenCheck className="h-4 w-4" />,
    permission: "panna_doorstep",
  },
  {
    href: "/app/poll-day",
    labelKey: "pollDay",
    icon: <Radio className="h-4 w-4" />,
    permission: "polling_war_room",
  },
  {
    href: "/app/grievances",
    labelKey: "grievances",
    icon: <Megaphone className="h-4 w-4" />,
    permission: "grievances",
  },
  {
    href: "/app/contacts",
    labelKey: "contacts",
    icon: <Contact className="h-4 w-4" />,
    permission: "view_contacts",
  },
  {
    href: "/app/booths",
    labelKey: "booths",
    icon: <Building2 className="h-4 w-4" />,
  },
  {
    href: "/app/lists",
    labelKey: "lists",
    icon: <ListChecks className="h-4 w-4" />,
    permission: "view_lists",
  },
  {
    href: "/app/search",
    labelKey: "search",
    icon: <SlidersHorizontal className="h-4 w-4" />,
    permission: "view_voters",
  },
  {
    href: "/app/surveys",
    labelKey: "surveys",
    icon: <ClipboardList className="h-4 w-4" />,
    permission: "field_surveys",
  },
  {
    href: "/app/tasks",
    labelKey: "tasks",
    icon: <ClipboardCheck className="h-4 w-4" />,
  },
  {
    href: "/app/roll-audit",
    labelKey: "rollAudit",
    icon: <ShieldAlert className="h-4 w-4" />,
    permission: "roll_audit",
  },
  {
    href: "/app/workers",
    labelKey: "workers",
    icon: <Users className="h-4 w-4" />,
    managerOnly: true,
  },
  {
    href: "/app/reports",
    labelKey: "reports",
    icon: <BarChart3 className="h-4 w-4" />,
    permission: "reports_view",
  },
  {
    href: "/app/import-export",
    labelKey: "importExport",
    icon: <FileSpreadsheet className="h-4 w-4" />,
    managerOnly: true,
  },
  {
    href: "/app/settings",
    labelKey: "settings",
    icon: <Settings className="h-4 w-4" />,
    adminOnly: true,
  },
];

const ADMIN_NAV_ITEMS: SidebarNavItem[] = [
  {
    href: "/admin",
    labelKey: "adminOverview",
    icon: <ShieldCheck className="h-4 w-4" />,
  },
];

export function AppShell({
  mode = "client",
  workspaceLabel,
  userLabel = "Workspace Guest",
  children,
}: {
  mode?: "client" | "admin" | "preview";
  workspaceLabel?: string;
  userLabel?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const tApp = useTranslations("app");
  const tNav = useTranslations("nav");
  const { locale, setLocale } = useAppLocale();
  const { pushToast } = useToast();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [syncRateBasis, setSyncRateBasis] = useState<"INR" | "USD">("INR");
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [headerSearch, setHeaderSearch] = useState("");

  useEffect(() => {
    let active = true;
    authRepository
      .getCurrentSession()
      .then((current) => {
        if (active) setSession(current);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [pathname]);

  async function handleSignOut() {
    await authRepository.signOut();
    setSession(null);
    router.replace("/login");
    router.refresh();
  }

  const isOnline = useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener("online", onStoreChange);
      window.addEventListener("offline", onStoreChange);
      return () => {
        window.removeEventListener("online", onStoreChange);
        window.removeEventListener("offline", onStoreChange);
      };
    },
    () => navigator.onLine,
    () => true
  );

  const navItems =
    mode === "admin"
      ? ADMIN_NAV_ITEMS
      : CLIENT_NAV_ITEMS.filter((item) => {
          if (!session) return true;
          if (item.adminOnly && session.role !== "client_admin") {
            return false;
          }
          if (
            item.managerOnly &&
            session.role !== "client_admin" &&
            session.role !== "client_manager"
          ) {
            return false;
          }
          if (item.permission && !hasWorkerPermission(session, item.permission)) {
            return false;
          }
          return true;
        });

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-[#e2e8f0] w-[240px]">
      {/* Brand header */}
      <div className="flex h-16 items-center justify-between px-4 border-b border-[#e2e8f0]">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-none bg-[#5865F2] text-white shadow-sm">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold tracking-tight text-slate-900">
              {tApp("brandName")}
            </p>
            <p className="text-[11px] text-slate-500">{tApp("brandSubtitle")}</p>
          </div>
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden rounded-none p-1 text-slate-500 hover:bg-slate-100"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation items */}
      <nav aria-label="Primary Sidebar" className="flex-1 overflow-y-auto py-3 space-y-0.5">
        {navItems.map((item) => {
          const isActive =
            pathname === item.href ||
            (mode === "preview" && item.href === "/app");
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "transition-nav flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium border-l-4",
                isActive
                  ? "border-l-[#5865F2] bg-[#5865F2]/8 text-[#5865F2]"
                  : "border-l-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              )}
            >
              {item.icon}
              <span>{tNav(item.labelKey)}</span>
            </Link>
          );
        })}
      </nav>

      {/* Bottom bordered rate/billing converter widget */}
      <div className="p-3 border-t border-[#e2e8f0]">
        <div className="rounded-none border border-[#e2e8f0] bg-slate-50/70 p-3">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>Billing Rate Ref</span>
            <button
              type="button"
              onClick={() =>
                setSyncRateBasis((prev) => (prev === "INR" ? "USD" : "INR"))
              }
              className="rounded-none bg-white border border-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-[#5865F2] cursor-pointer"
            >
              {syncRateBasis}
            </button>
          </div>
          <p className="mt-1 tabular-nums-mono text-sm font-bold text-slate-900">
            {syncRateBasis === "INR" ? "₹2,499 / mo" : "$30.00 / mo"}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Cash Billing · Local Mode
          </p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative min-h-screen bg-[#f8fafc] text-slate-900 overflow-x-hidden">
      {/* Ambient background blobs */}
      <div
        aria-hidden="true"
        className="ambient-blob fixed -top-24 -left-16 h-96 w-96 rounded-full bg-[#5865F2]"
      />
      <div
        aria-hidden="true"
        className="ambient-blob fixed bottom-0 right-0 h-96 w-96 rounded-full bg-[#10B981]"
        style={{ animationDelay: "-7s" }}
      />

      <div className="relative z-10 flex min-h-screen">
        {/* Desktop fixed 240px sidebar */}
        <aside className="no-print hidden lg:block w-[240px] shrink-0">
          <div className="fixed inset-y-0 left-0 z-30 w-[240px]">
            {sidebarContent}
          </div>
        </aside>

        {/* Mobile drawer sidebar */}
        {mobileOpen && (
          <div className="no-print fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-slate-900/30 backdrop-blur-xs"
              onClick={() => setMobileOpen(false)}
            />
            <div className="relative z-10 h-full">{sidebarContent}</div>
          </div>
        )}

        {/* Main workspace column */}
        <div className="flex flex-1 flex-col min-w-0">
          {/* 64px frosted glass header */}
          <header className="no-print glass-header sticky top-0 z-20 flex h-16 items-center justify-between gap-2 border-b border-[#e2e8f0] px-3 sm:px-4 lg:px-6">
            <div className="flex flex-1 items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="lg:hidden shrink-0 control-radius border border-slate-200 bg-white p-2 text-slate-700"
                aria-label="Open navigation"
              >
                <Menu className="h-4 w-4" />
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const q = headerSearch.trim();
                  if (mode === "admin") {
                    router.push("/admin");
                  } else {
                    router.push(
                      q ? `/app/search?q=${encodeURIComponent(q)}` : "/app/search"
                    );
                  }
                }}
                className="hidden sm:flex flex-1 min-w-0 max-w-xs items-center gap-2 control-radius border border-slate-200 bg-white/90 px-3 py-1.5"
              >
                <Search className="h-4 w-4 text-slate-400 shrink-0" />
                <input
                  type="search"
                  value={headerSearch}
                  onChange={(e) => setHeaderSearch(e.target.value)}
                  placeholder={tApp("searchPlaceholder")}
                  aria-label={tApp("searchPlaceholder")}
                  className="w-full bg-transparent text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none"
                />
              </form>

              <Badge tone="brand" className="hidden xl:inline-flex">
                {session?.tenantName ?? workspaceLabel ?? tApp("tenantWorkspace")}
              </Badge>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
              <Badge tone={isOnline ? "success" : "amber"} className="shrink-0">
                {isOnline ? (
                  <Wifi className="h-3 w-3" />
                ) : (
                  <WifiOff className="h-3 w-3" />
                )}
                <span className="hidden md:inline">
                  {isOnline ? tApp("online") : tApp("offline")}
                </span>
              </Badge>

              <span
                title={
                  getDataProviderMode() === "firebase"
                    ? "Cloud Firestore + Persistent Offline Cache"
                    : tApp("localOnlySync")
                }
                className="hidden md:inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500"
              >
                <Activity className="h-3.5 w-3.5 text-emerald-500" />
                {getDataProviderMode() === "firebase" ? "Firestore" : "Local DB"}
              </span>

              <button
                type="button"
                onClick={() => setLocale(locale === "en" ? "hi" : "en")}
                className="control-radius inline-flex items-center gap-1 border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-premium hover:bg-slate-50 cursor-pointer"
                aria-label="Switch Language"
              >
                <Globe className="h-3.5 w-3.5 text-[#5865F2]" />
                <span>{locale.toUpperCase()}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  pushToast({
                    title: "Local Audit & Sync Status",
                    description: tApp("localOnlySync"),
                  })
                }
                className="control-radius border border-slate-200 bg-white p-2 text-slate-600 transition-premium hover:bg-slate-50 cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
              </button>

              <div
                className="hidden sm:inline-flex items-center gap-1.5 control-radius border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                title={session ? `${session.email} (${session.role})` : userLabel}
              >
                <UserCircle2 className="h-4 w-4 text-slate-500" />
                <span className="max-w-[140px] truncate">
                  {session ? session.displayName : userLabel}
                </span>
                {session && (
                  <span className="hidden xl:inline rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                    {session.role.replace("_", " ")}
                  </span>
                )}
              </div>

              {session && (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="control-radius border border-slate-200 bg-white p-2 text-slate-600 transition-premium hover:bg-red-50 hover:text-red-600 cursor-pointer"
                  aria-label="Sign out"
                  title="Sign out"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              )}

              {mode === "client" &&
                (!session || hasWorkerPermission(session, "view_voters")) && (
                <Button
                  size="sm"
                  className="hidden sm:inline-flex"
                  onClick={() => router.push("/app/voters")}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{tApp("quickAction")}</span>
                </Button>
              )}
            </div>
          </header>

          {/* Main page body */}
          <main className="flex-1 min-w-0 p-3 sm:p-4 pb-32 lg:p-6 lg:pb-24">
            {children}
          </main>

          {/* Horizontal footer */}
          <footer className="no-print hidden lg:flex border-t border-[#e2e8f0] bg-white/70 px-6 py-4 flex-col sm:flex-row items-center justify-between gap-3">
            <p className="text-[11px] text-slate-500">
              © 2026 CivicLedger Voter Management SaaS · Role-Isolated Offline-First Platform
            </p>
            <div className="flex items-center gap-4 text-slate-500">
              {mode === "admin" ? (
                <Link
                  href="/admin"
                  className="text-xs hover:text-[#5865F2]"
                >
                  Super Admin Console
                </Link>
              ) : (
                <>
                  <Link
                    href="/app"
                    className="text-xs hover:text-[#5865F2]"
                  >
                    Dashboard
                  </Link>
                  <Link
                    href="/app/voters"
                    className="text-xs hover:text-[#5865F2]"
                  >
                    Voters
                  </Link>
                </>
              )}
            </div>
          </footer>
        </div>

        {mode === "client" && (
          <nav
            aria-label="Mobile Bottom Navigation"
            className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md px-1.5 py-1.5 flex items-center justify-around gap-1"
          >
            {(
              [
                {
                  href: "/app",
                  label: tNav("shortHome"),
                  icon: <LayoutDashboard className="h-4 w-4" />,
                },
                {
                  href: "/app/voters",
                  label: tNav("shortVoters"),
                  icon: <Database className="h-4 w-4" />,
                  permission: "view_voters" as WorkerPermissionKey,
                },
                {
                  href: "/app/panna",
                  label: tNav("shortPanna"),
                  icon: <BookOpenCheck className="h-4 w-4" />,
                  permission: "panna_doorstep" as WorkerPermissionKey,
                },
                {
                  href: "/app/poll-day",
                  label: tNav("shortPollDay"),
                  icon: <Radio className="h-4 w-4" />,
                  permission: "polling_war_room" as WorkerPermissionKey,
                },
                {
                  href: "/app/tasks",
                  label: tNav("shortTasks"),
                  icon: <ClipboardCheck className="h-4 w-4" />,
                },
              ] as Array<{
                href: string;
                label: string;
                icon: React.ReactNode;
                permission?: WorkerPermissionKey;
              }>
            )
              .filter(
                (item) =>
                  !session ||
                  !item.permission ||
                  hasWorkerPermission(session, item.permission)
              )
              .map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "flex flex-1 min-w-0 flex-col items-center justify-center rounded-none px-1 py-1.5 text-[11px] font-medium transition-colors",
                      active
                        ? "bg-[#5865F2]/10 text-[#5865F2] font-semibold"
                        : "text-slate-600 hover:bg-slate-100"
                    )}
                  >
                    {item.icon}
                    <span className="mt-0.5 max-w-full truncate">{item.label}</span>
                  </Link>
                );
              })}
          </nav>
        )}

        {mode === "client" &&
          (!session || hasWorkerPermission(session, "view_voters")) && (
          <BreathingFab
            label={tApp("quickAction")}
            icon={<Plus className="h-6 w-6" />}
            onClick={() => router.push("/app/voters")}
          />
        )}
      </div>
    </div>
  );
}
