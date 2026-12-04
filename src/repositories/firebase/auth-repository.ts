"use client";

import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  updatePassword,
} from "firebase/auth";
import type { SessionPayload } from "@/domain/types";
import { loginSchema, type LoginInput } from "@/domain/schemas";
import { getFirebaseClientAuth } from "@/lib/firebase/client";
import type { AuthRepository } from "@/repositories/interfaces";
import type { LiveSessionCheck } from "@/repositories/local/auth-repository";

export class FirebaseAuthRepository implements AuthRepository {
  async hasSuperAdmin(): Promise<boolean> {
    const res = await fetch("/api/auth/bootstrap-admin", { cache: "no-store" });
    if (!res.ok) return true;
    const data = (await res.json()) as { hasSuperAdmin?: boolean };
    return Boolean(data.hasSuperAdmin);
  }

  async bootstrapSuperAdmin(input: {
    displayName: string;
    email: string;
    password: string;
  }): Promise<SessionPayload> {
    const res = await fetch("/api/auth/bootstrap-admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || "Failed to initialize Firebase Super Admin.");
    }
    return this.signIn({ email: input.email, password: input.password });
  }

  async signIn(input: LoginInput): Promise<SessionPayload> {
    const validated = loginSchema.parse(input);
    const auth = getFirebaseClientAuth();
    const cred = await signInWithEmailAndPassword(
      auth,
      validated.email.toLowerCase(),
      validated.password
    );
    const idToken = await cred.user.getIdToken(true);
    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    });
    if (!res.ok) {
      await firebaseSignOut(auth).catch(() => undefined);
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || "Failed to establish Firebase session.");
    }
    const data = (await res.json()) as { session: SessionPayload };
    // Force-refresh ID token so Firestore client SDK picks up newly synced custom claims
    await cred.user.getIdToken(true);
    return data.session;
  }

  async verifyLiveSession(): Promise<LiveSessionCheck> {
    const session = await this.getCurrentSession();
    if (!session) {
      return { status: "unauthenticated", session: null };
    }
    try {
      const auth = getFirebaseClientAuth();
      await auth.authStateReady();
      if (!auth.currentUser) {
        await fetch("/api/auth/session", { method: "DELETE" }).catch(
          () => undefined
        );
        return { status: "unauthenticated", session: null };
      }
      const tokenResult = await auth.currentUser.getIdTokenResult();
      if (
        tokenResult.claims.role !== session.role ||
        tokenResult.claims.subscriptionStatus !== session.subscriptionStatus ||
        tokenResult.claims.tenantId !== session.tenantId
      ) {
        await auth.currentUser.getIdToken(true);
      }
    } catch {
      // Ignore if auth client fails in non-browser environment
    }
    if (
      session.role !== "super_admin" &&
      session.subscriptionStatus !== "active"
    ) {
      return { status: "subscription_blocked", session };
    }
    return { status: "authenticated", session };
  }

  async changeOwnPassword(
    _userId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    if (newPassword.length < 8) {
      throw new Error("New password must be at least 8 characters.");
    }
    const auth = getFirebaseClientAuth();
    const user = auth.currentUser;
    if (!user || !user.email) {
      throw new Error("Please sign in again to update your password.");
    }
    const cred = EmailAuthProvider.credential(user.email, currentPassword);
    await reauthenticateWithCredential(user, cred);
    await updatePassword(user, newPassword);
  }

  async signOut(): Promise<void> {
    try {
      const auth = getFirebaseClientAuth();
      await firebaseSignOut(auth);
    } catch {
      // Ignore if client SDK not initialized
    }
    await fetch("/api/auth/session", { method: "DELETE" });
  }

  async getCurrentSession(): Promise<SessionPayload | null> {
    const res = await fetch("/api/auth/session", { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { session: SessionPayload | null };
    return data.session ?? null;
  }
}

export const firebaseAuthRepository = new FirebaseAuthRepository();
