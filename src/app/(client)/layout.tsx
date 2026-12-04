import React from "react";
import { AppShell } from "@/components/layout/AppShell";

export default function ClientLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AppShell mode="client" workspaceLabel="Tenant Workspace">
      {children}
    </AppShell>
  );
}
