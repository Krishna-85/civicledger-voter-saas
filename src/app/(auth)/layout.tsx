import React from "react";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[#f8fafc] p-4 overflow-hidden">
      <div
        aria-hidden="true"
        className="ambient-blob fixed -top-20 -left-20 h-96 w-96 rounded-full bg-[#5865F2]"
      />
      <div
        aria-hidden="true"
        className="ambient-blob fixed -bottom-20 -right-20 h-96 w-96 rounded-full bg-[#10B981]"
        style={{ animationDelay: "-6s" }}
      />
      <div className="relative z-10 w-full max-w-md">{children}</div>
    </div>
  );
}
