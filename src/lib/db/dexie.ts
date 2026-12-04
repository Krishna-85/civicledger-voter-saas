import Dexie, { type Table } from "dexie";
import type {
  AuditLogRecord,
  BoothRecord,
  ContactRecord,
  GrievanceRecord,
  ImportHistoryRecord,
  ManualPaymentRecord,
  PannaAssignmentRecord,
  SavedSearchFilter,
  SubscriptionRecord,
  SurveyRecord,
  SurveyResponseRecord,
  SyncQueueItem,
  SystemSettingsRecord,
  TenantClient,
  TenantSettingsRecord,
  UserAccountRecord,
  VoterListRecord,
  VoterRecord,
  WorkerRecord,
  WorkerTaskRecord,
} from "@/domain/types";

export class VoterSaasDexieDb extends Dexie {
  voters!: Table<VoterRecord, string>;
  booths!: Table<BoothRecord, string>;
  lists!: Table<VoterListRecord, string>;
  contacts!: Table<ContactRecord, string>;
  workers!: Table<WorkerRecord, string>;
  tasks!: Table<WorkerTaskRecord, string>;
  pannaAssignments!: Table<PannaAssignmentRecord, string>;
  grievances!: Table<GrievanceRecord, string>;
  surveys!: Table<SurveyRecord, string>;
  surveyResponses!: Table<SurveyResponseRecord, string>;
  savedSearches!: Table<SavedSearchFilter, string>;
  importHistory!: Table<ImportHistoryRecord, string>;
  clients!: Table<TenantClient, string>;
  subscriptions!: Table<SubscriptionRecord, string>;
  payments!: Table<ManualPaymentRecord, string>;
  users!: Table<UserAccountRecord, string>;
  auditLogs!: Table<AuditLogRecord, string>;
  tenantSettings!: Table<TenantSettingsRecord, string>;
  systemSettings!: Table<SystemSettingsRecord, string>;
  syncQueue!: Table<SyncQueueItem, string>;

  constructor() {
    super("CivicLedgerVoterSaasDB");

    this.version(1).stores({
      voters:
        "id, tenantId, [tenantId+boothNumber], [tenantId+village], [tenantId+epicId], [tenantId+boothNumber+serialNumber], [tenantId+normalizedVoterName], [tenantId+status], updatedAt",
      booths: "id, tenantId, [tenantId+boothNumber], [tenantId+village]",
      lists: "id, tenantId, [tenantId+name]",
      workers: "id, tenantId, [tenantId+email], [tenantId+status]",
      surveys: "id, tenantId, [tenantId+status]",
      surveyResponses: "id, tenantId, [tenantId+surveyId], [tenantId+voterId]",
      savedSearches: "id, tenantId",
      importHistory: "id, tenantId, createdAt",
      clients: "id, email, subscriptionStatus",
      subscriptions: "id, tenantId, status, expiresAt",
      payments: "id, tenantId, subscriptionId, receiptNumber",
      users: "id, email, tenantId, role",
      auditLogs: "id, tenantId, [tenantId+createdAt], actorUserId, createdAt",
      tenantSettings: "id, tenantId",
      systemSettings: "id",
      syncQueue: "id, tenantId, [tenantId+status], createdAt",
    });

    this.version(2).stores({
      voters:
        "id, tenantId, [tenantId+boothNumber], [tenantId+village], [tenantId+epicId], [tenantId+boothNumber+serialNumber], [tenantId+normalizedVoterName], [tenantId+status], updatedAt",
      booths: "id, tenantId, [tenantId+boothNumber], [tenantId+village]",
      lists: "id, tenantId, [tenantId+name]",
      contacts:
        "id, tenantId, [tenantId+boothNumber], [tenantId+village], [tenantId+category], updatedAt",
      workers: "id, tenantId, [tenantId+email], [tenantId+status]",
      surveys: "id, tenantId, [tenantId+status]",
      surveyResponses: "id, tenantId, [tenantId+surveyId], [tenantId+voterId]",
      savedSearches: "id, tenantId",
      importHistory: "id, tenantId, createdAt",
      clients: "id, email, subscriptionStatus",
      subscriptions: "id, tenantId, status, expiresAt",
      payments: "id, tenantId, subscriptionId, receiptNumber",
      users: "id, email, tenantId, role",
      auditLogs: "id, tenantId, [tenantId+createdAt], actorUserId, createdAt",
      tenantSettings: "id, tenantId",
      systemSettings: "id",
      syncQueue: "id, tenantId, [tenantId+status], createdAt",
    });

    this.version(3).stores({
      voters:
        "id, tenantId, [tenantId+boothNumber], [tenantId+village], [tenantId+epicId], [tenantId+boothNumber+serialNumber], [tenantId+normalizedVoterName], [tenantId+status], updatedAt",
      booths: "id, tenantId, [tenantId+boothNumber], [tenantId+village]",
      lists: "id, tenantId, [tenantId+name]",
      contacts:
        "id, tenantId, [tenantId+boothNumber], [tenantId+village], [tenantId+category], updatedAt",
      workers: "id, tenantId, [tenantId+email], [tenantId+status]",
      tasks:
        "id, tenantId, [tenantId+assignedWorkerId], [tenantId+status], updatedAt",
      surveys: "id, tenantId, [tenantId+status]",
      surveyResponses: "id, tenantId, [tenantId+surveyId], [tenantId+voterId]",
      savedSearches: "id, tenantId",
      importHistory: "id, tenantId, createdAt",
      clients: "id, email, subscriptionStatus",
      subscriptions: "id, tenantId, status, expiresAt",
      payments: "id, tenantId, subscriptionId, receiptNumber",
      users: "id, email, tenantId, role",
      auditLogs: "id, tenantId, [tenantId+createdAt], actorUserId, createdAt",
      tenantSettings: "id, tenantId",
      systemSettings: "id",
      syncQueue: "id, tenantId, [tenantId+status], createdAt",
    });

    this.version(4).stores({
      voters:
        "id, tenantId, [tenantId+boothNumber], [tenantId+village], [tenantId+epicId], [tenantId+boothNumber+serialNumber], [tenantId+normalizedVoterName], [tenantId+status], updatedAt",
      booths: "id, tenantId, [tenantId+boothNumber], [tenantId+village]",
      lists: "id, tenantId, [tenantId+name]",
      contacts:
        "id, tenantId, [tenantId+boothNumber], [tenantId+village], [tenantId+category], updatedAt",
      workers: "id, tenantId, [tenantId+email], [tenantId+status]",
      tasks:
        "id, tenantId, [tenantId+assignedWorkerId], [tenantId+status], updatedAt",
      pannaAssignments:
        "id, tenantId, [tenantId+boothNumber], [tenantId+assignedWorkerEmail], updatedAt",
      grievances:
        "id, tenantId, [tenantId+boothNumber], [tenantId+status], [tenantId+category], updatedAt",
      surveys: "id, tenantId, [tenantId+status]",
      surveyResponses: "id, tenantId, [tenantId+surveyId], [tenantId+voterId]",
      savedSearches: "id, tenantId",
      importHistory: "id, tenantId, createdAt",
      clients: "id, email, subscriptionStatus",
      subscriptions: "id, tenantId, status, expiresAt",
      payments: "id, tenantId, subscriptionId, receiptNumber",
      users: "id, email, tenantId, role",
      auditLogs: "id, tenantId, [tenantId+createdAt], actorUserId, createdAt",
      tenantSettings: "id, tenantId",
      systemSettings: "id",
      syncQueue: "id, tenantId, [tenantId+status], createdAt",
    });
  }
}

let dbInstance: VoterSaasDexieDb | null = null;

/**
 * Client-only Dexie accessor. Guards against accidental SSR/Server Component usage.
 */
export function getLocalDb(): VoterSaasDexieDb {
  if (typeof window === "undefined") {
    throw new Error(
      "Dexie IndexedDB cannot be accessed during Server-Side Rendering. Use client components or server adapters."
    );
  }
  if (!dbInstance) {
    dbInstance = new VoterSaasDexieDb();
  }
  return dbInstance;
}
