"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, ShieldAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { authRepository } from "@/repositories";
import { Button, Card } from "@/components/ui/primitives";

export default function SubscriptionBlockedPage() {
  const t = useTranslations("auth");
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await authRepository.signOut();
      router.replace("/login");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <Card className="p-7 text-center">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-none bg-amber-50 text-amber-600">
        <ShieldAlert className="h-6 w-6" />
      </div>
      <h1 className="text-xl font-bold tracking-tight text-slate-900">
        {t("blockedTitle")}
      </h1>
      <p className="mt-2 text-sm text-slate-600">{t("blockedSubtitle")}</p>
      <p className="mt-2 text-xs text-slate-500">
        Contact your platform administrator to activate or renew your
        subscription before accessing the workspace.
      </p>
      <div className="mt-6 flex justify-center">
        <Button
          variant="outline"
          onClick={handleSignOut}
          disabled={signingOut}
        >
          <LogOut className="h-4 w-4" />
          {signingOut ? "Signing out..." : "Sign Out & Return to Login"}
        </Button>
      </div>
    </Card>
  );
}
