"use client";

import { useEffect, useState } from "react";
import type { SessionPayload } from "@/domain/types";
import { authRepository } from "@/repositories";

export function useTenantSession() {
  const [session, setSession] = useState<SessionPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    authRepository
      .getCurrentSession()
      .then((current) => {
        if (active) {
          setSession(current);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return { session, loading };
}
