export class FirebaseNotConfiguredError extends Error {
  public readonly dependency = "Firebase SDK & Firebase Admin SDK (Phase 12)";

  constructor(operation: string) {
    super(
      `${operation} requires Firebase configuration. Complete FIREBASE_INTEGRATION_CHECKLIST.md and set NEXT_PUBLIC_DATA_PROVIDER=firebase.`
    );
    this.name = "FirebaseNotConfiguredError";
  }
}

export function isFirebaseConfigured(): boolean {
  return (
    process.env.NEXT_PUBLIC_DATA_PROVIDER === "firebase" &&
    Boolean(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID)
  );
}
