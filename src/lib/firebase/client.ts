"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";
import { getFirebaseClientConfig } from "@/lib/firebase/config";
import { FirebaseNotConfiguredError } from "@/repositories/firebase";

let clientApp: FirebaseApp | null = null;
let clientAuth: Auth | null = null;
let clientDb: Firestore | null = null;

export function getFirebaseClientApp(): FirebaseApp {
  if (typeof window === "undefined") {
    throw new Error("Firebase Client SDK cannot be initialized on the server.");
  }
  if (clientApp) return clientApp;

  const existing = getApps();
  if (existing.length > 0) {
    clientApp = existing[0]!;
    return clientApp;
  }

  const config = getFirebaseClientConfig();
  if (!config) {
    throw new FirebaseNotConfiguredError("Firebase Client SDK");
  }
  clientApp = initializeApp(config);
  return clientApp;
}

export function getFirebaseClientAuth(): Auth {
  if (!clientAuth) {
    clientAuth = getAuth(getFirebaseClientApp());
  }
  return clientAuth;
}

export function getFirebaseClientDb(): Firestore {
  if (clientDb) return clientDb;
  const app = getFirebaseClientApp();
  try {
    clientDb = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    clientDb = getFirestore(app);
  }
  return clientDb;
}

export function resetFirebaseClientCacheForTests(): void {
  clientApp = null;
  clientAuth = null;
  clientDb = null;
}

export { getApp };
