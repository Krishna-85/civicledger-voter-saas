"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { ArrowLeft, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { loginSchema, type LoginInput } from "@/domain/schemas";
import { authRepository, getDataProviderMode } from "@/repositories";
import { Badge, Button, Card, Skeleton } from "@/components/ui/primitives";
import { useToast } from "@/components/providers/AppProviders";

const bootstrapAdminSchema = z.object({
  displayName: z.string().trim().min(2, "Name is required").max(80),
  email: z.string().trim().email("Valid email is required"),
  password: z
    .string()
    .min(10, "Password must be at least 10 characters")
    .max(128),
});

type BootstrapAdminInput = z.infer<typeof bootstrapAdminSchema>;

export default function LoginPage() {
  const t = useTranslations("auth");
  const router = useRouter();
  const { pushToast } = useToast();

  const [checkingSetup, setCheckingSetup] = useState(true);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      authRepository.hasSuperAdmin(),
      authRepository.verifyLiveSession(),
    ])
      .then(([exists, live]) => {
        if (!active) return;
        if (live.status === "authenticated") {
          router.replace(
            live.session.role === "super_admin" ? "/admin" : "/app"
          );
          return;
        }
        if (live.status === "subscription_blocked") {
          router.replace("/subscription-blocked");
          return;
        }
        setNeedsBootstrap(!exists);
        setCheckingSetup(false);
      })
      .catch(() => {
        if (active) setCheckingSetup(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  const loginForm = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const bootstrapForm = useForm<BootstrapAdminInput>({
    resolver: zodResolver(bootstrapAdminSchema),
    defaultValues: { displayName: "", email: "", password: "" },
  });

  async function handleLogin(values: LoginInput) {
    setAuthError(null);
    setSubmitting(true);
    try {
      const session = await authRepository.signIn(values);
      pushToast({
        title: `Welcome, ${session.displayName}`,
        description: `Signed in as ${session.role.replace("_", " ")}`,
        variant: "success",
      });
      if (session.role === "super_admin") {
        router.push("/admin");
      } else if (session.subscriptionStatus !== "active") {
        router.push("/subscription-blocked");
      } else {
        router.push("/app");
      }
      router.refresh();
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : "Unable to sign in."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleBootstrap(values: BootstrapAdminInput) {
    setAuthError(null);
    setSubmitting(true);
    try {
      await authRepository.bootstrapSuperAdmin(values);
      pushToast({
        title: "Super Admin Initialized",
        description:
          "PBKDF2 credentials stored locally in IndexedDB with signed HttpOnly cookie.",
        variant: "success",
      });
      router.push("/admin");
      router.refresh();
    } catch (error) {
      setAuthError(
        error instanceof Error
          ? error.message
          : "Unable to initialize Super Admin."
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (checkingSetup) {
    return (
      <Card className="p-7 space-y-4">
        <Skeleton className="h-10 w-10 rounded-none" />
        <Skeleton className="h-7 w-2/3" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </Card>
    );
  }

  return (
    <Card className="p-7">
      <div className="flex items-center justify-between">
        <div className="flex h-10 w-10 items-center justify-center rounded-none bg-[#5865F2] text-white">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <Badge tone={needsBootstrap ? "brand" : "success"}>
          {needsBootstrap
            ? "First-Run Owner Setup"
            : getDataProviderMode() === "firebase"
              ? "Firebase Auth"
              : "Local PBKDF2 Auth"}
        </Badge>
      </div>

      {needsBootstrap ? (
        <>
          <h1 className="mt-5 text-2xl font-bold tracking-tight text-slate-900">
            Initialize Platform Owner
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {getDataProviderMode() === "firebase"
              ? "No Super Admin account exists in Firebase Auth / Firestore yet. Create your platform owner account."
              : "No Super Admin account exists in local IndexedDB yet. Create your owner account (hashed locally with PBKDF2-SHA256; never stored in plaintext)."}
          </p>

          {authError && (
            <div className="mt-4 control-radius border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {authError}
            </div>
          )}

          <form
            onSubmit={bootstrapForm.handleSubmit(handleBootstrap)}
            className="mt-5 space-y-4"
          >
            <div>
              <label
                htmlFor="displayName"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-600"
              >
                Owner Display Name
              </label>
              <input
                id="displayName"
                type="text"
                {...bootstrapForm.register("displayName")}
                placeholder="Platform Owner"
                className="mt-1.5 w-full control-radius border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#5865F2] focus:outline-none"
              />
              {bootstrapForm.formState.errors.displayName && (
                <p className="mt-1 text-xs text-red-600">
                  {bootstrapForm.formState.errors.displayName.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="bootstrap-email"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-600"
              >
                {t("email")}
              </label>
              <input
                id="bootstrap-email"
                type="email"
                {...bootstrapForm.register("email")}
                placeholder="owner@civicledger.local"
                className="mt-1.5 w-full control-radius border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#5865F2] focus:outline-none"
              />
              {bootstrapForm.formState.errors.email && (
                <p className="mt-1 text-xs text-red-600">
                  {bootstrapForm.formState.errors.email.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="bootstrap-password"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-600"
              >
                Master Password (min 10 chars)
              </label>
              <input
                id="bootstrap-password"
                type="password"
                {...bootstrapForm.register("password")}
                placeholder="••••••••••••"
                className="mt-1.5 w-full control-radius border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#5865F2] focus:outline-none"
              />
              {bootstrapForm.formState.errors.password && (
                <p className="mt-1 text-xs text-red-600">
                  {bootstrapForm.formState.errors.password.message}
                </p>
              )}
            </div>

            <Button type="submit" disabled={submitting} className="w-full">
              <KeyRound className="h-4 w-4" />
              {submitting ? "Initializing..." : "Create Super Admin & Enter"}
            </Button>
          </form>
        </>
      ) : (
        <>
          <h1 className="mt-5 text-2xl font-bold tracking-tight text-slate-900">
            {t("loginTitle")}
          </h1>
          <p className="mt-1 text-sm text-slate-600">{t("loginSubtitle")}</p>

          {authError && (
            <div className="mt-4 control-radius border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {authError}
            </div>
          )}

          <form
            onSubmit={loginForm.handleSubmit(handleLogin)}
            className="mt-6 space-y-4"
          >
            <div>
              <label
                htmlFor="email"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-600"
              >
                {t("email")}
              </label>
              <input
                id="email"
                type="email"
                {...loginForm.register("email")}
                placeholder="admin@organization.org"
                className="mt-1.5 w-full control-radius border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#5865F2] focus:outline-none"
              />
              {loginForm.formState.errors.email && (
                <p className="mt-1 text-xs text-red-600">
                  {loginForm.formState.errors.email.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="password"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-600"
              >
                {t("password")}
              </label>
              <input
                id="password"
                type="password"
                {...loginForm.register("password")}
                placeholder="••••••••••••"
                className="mt-1.5 w-full control-radius border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-[#5865F2] focus:outline-none"
              />
              {loginForm.formState.errors.password && (
                <p className="mt-1 text-xs text-red-600">
                  {loginForm.formState.errors.password.message}
                </p>
              )}
            </div>

            <Button type="submit" disabled={submitting} className="w-full">
              <Lock className="h-4 w-4" />
              {submitting ? "Verifying..." : t("signIn")}
            </Button>
          </form>
        </>
      )}

      <div className="mt-5 border-t border-slate-100 pt-4 text-center">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#5865F2]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Workspace Entry
        </Link>
      </div>
    </Card>
  );
}
