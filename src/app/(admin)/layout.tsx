import React from "react";
import { AppShell } from "@/components/layout/AppShell";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AppShell mode="admin" workspaceLabel="Super Admin Portal" userLabel="Platform Owner">
      {children}
    </AppShell>
  );
}
