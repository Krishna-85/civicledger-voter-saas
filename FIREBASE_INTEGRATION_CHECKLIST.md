# Firebase Integration Checklist (Phase 12)

> **Switchable Provider:** Set `NEXT_PUBLIC_DATA_PROVIDER=local` for IndexedDB/Dexie or `NEXT_PUBLIC_DATA_PROVIDER=firebase` with your Firebase credentials in `.env.local` to activate Firebase Auth + Cloud Firestore.

## 1. Firebase Project & Authentication
- [x] Create Firebase project (`civicledger-voter-saas`) and enable **Firebase Authentication** (Email/Password).
- [x] Populate `NEXT_PUBLIC_FIREBASE_*` and server-only `FIREBASE_ADMIN_*` variables in `.env.local`.
- [x] Configure Firebase Admin SDK initialization in `src/lib/firebase/admin.ts` (server-only).
- [x] Configure Firebase Client SDK + persistent offline Firestore cache in `src/lib/firebase/client.ts`.
- [x] Implement `POST /api/auth/session` to exchange a Firebase ID Token for an `HttpOnly`, `SameSite=Lax` Firebase Session Cookie + Edge-verified session token.
- [x] Implement `POST /api/auth/bootstrap-admin` for first-run Super Admin setup in Firebase mode.
- [x] Implement server-side provisioning Route Handlers (`/api/admin/clients`, `/api/admin/clients/[tenantId]/reset-password`, `/api/admin/subscriptions/[subscriptionId]`, `/api/tenant/workers`) so Super Admin issues client credentials and custom claims (`role`, `tenantId`, `subscriptionStatus`) without storing plaintext passwords.

## 2. Firestore Collections & Indexes
- [x] Define composite indexes in `firestore.indexes.json` matching Dexie compound indexes:
  - `tenants/{tenantId}/voters`: `(boothNumber, serialNumber)`, `(village, boothNumber)`, `(epicId)`, `(voterName)`
  - `tenants/{tenantId}/auditLogs`: `(createdAt desc)`
  - `subscriptions`: `(tenantId, status, expiresAt)`
- [x] Deploy `firestore.rules` directly to `civicledger-voter-saas` via Firebase Security Rules Admin SDK. (Optional composite indexes in `firestore.indexes.json` can be deployed via personal `firebase login` CLI if needed.)
- [x] Implement Firestore adapters under `src/repositories/firebase/` for all 10 repository interfaces:
  - `AuthRepository` (`auth-repository.ts`)
  - `ClientRepository` (`client-repository.ts`)
  - `SubscriptionRepository` (`subscription-repository.ts`)
  - `VoterRepository` (`voter-repository.ts`)
  - `BoothRepository` (`booth-repository.ts`)
  - `WorkerRepository` (`worker-repository.ts`)
  - `SurveyRepository` (`survey-repository.ts`)
  - `ReportRepository` (`report-repository.ts`)
  - `AuditRepository` (`audit-repository.ts`)
  - `SettingsRepository` (`settings-repository.ts`)

## 3. Firestore Security Rules (`firestore.rules`)
- [x] Enforce `request.auth != null` on all reads/writes.
- [x] Enforce `request.auth.token.role == 'super_admin'` for `/tenants`, `/subscriptions`, `/payments`, and `/systemSettings`.
- [x] Enforce `request.auth.token.tenantId == tenantId` AND active subscription check (`request.auth.token.subscriptionStatus == 'active'`) for all `/tenants/{tenantId}/**` subcollections.
- [x] Deny direct client writes to `/subscriptions`, `/payments`, and `/auditLogs` (server/Admin SDK only via `/api/audit` and `/api/admin/*`).

## 4. Offline Sync & Deployment
- [x] Enable Firestore `persistentLocalCache` (`persistentMultipleTabManager`) in `src/lib/firebase/client.ts`.
- [x] Implement `SyncQueueItem` processor in `src/lib/sync/sync-engine.ts`.
- [x] Add `apphosting.yaml` deployment config and CSP `connect-src` rules in `next.config.ts`.
