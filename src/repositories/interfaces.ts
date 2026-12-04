import type {
  AuditLogRecord,
  BoothRecord,
  ContactRecord,
  GrievanceRecord,
  ImportHistoryRecord,
  ManualPaymentRecord,
  PannaAssignmentRecord,
  SavedSearchFilter,
  SessionPayload,
  SubscriptionRecord,
  SubscriptionStatus,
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
import type {
  BoothInput,
  ContactInput,
  CreateClientAccountInput,
  GrievanceInput,
  GrievanceStatusUpdate,
  LoginInput,
  PannaAssignmentInput,
  SurveyInput,
  SurveyResponseInput,
  TenantSettingsInput,
  VoterInput,
  VoterListInput,
  WorkerInput,
  WorkerTaskInput,
  WorkerTaskStatusUpdate,
} from "@/domain/schemas";

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface VoterQueryParams {
  tenantId: string;
  page?: number;
  pageSize?: number;
  search?: string;
  boothNumber?: string;
  village?: string;
  gender?: string;
  status?: string;
  outreachStatus?: string;
  sortBy?: "voterName" | "boothNumber" | "village" | "updatedAt" | "serialNumber";
  sortDir?: "asc" | "desc";
}

export interface DashboardMetricsSummary {
  totalVoters: number;
  totalBooths: number;
  totalVillages: number;
  totalWorkers: number;
  totalSurveys: number;
  totalSurveyResponses: number;
  averageCompleteness: number;
  pendingSyncCount: number;
}

export interface AuthRepository {
  signIn(input: LoginInput): Promise<SessionPayload>;
  signOut(): Promise<void>;
  getCurrentSession(): Promise<SessionPayload | null>;
}

export interface ClientRepository {
  listClients(): Promise<TenantClient[]>;
  getClientById(tenantId: string): Promise<TenantClient | null>;
  createClientWithSubscription(
    input: CreateClientAccountInput,
    actor: SessionPayload
  ): Promise<{
    client: TenantClient;
    subscription: SubscriptionRecord;
    payment: ManualPaymentRecord | null;
    account: Omit<UserAccountRecord, "passwordHash" | "passwordSalt">;
  }>;
  updateClientProfile(
    tenantId: string,
    patch: Partial<Pick<TenantClient, "name" | "organizationName" | "phone">>
  ): Promise<TenantClient>;
}

export interface SubscriptionRepository {
  listAllSubscriptions(): Promise<SubscriptionRecord[]>;
  getByTenantId(tenantId: string): Promise<SubscriptionRecord | null>;
  listPaymentsByTenant(tenantId: string): Promise<ManualPaymentRecord[]>;
  updateStatus(
    subscriptionId: string,
    status: SubscriptionStatus,
    actor: SessionPayload,
    reason?: string
  ): Promise<SubscriptionRecord>;
  renewSubscription(
    subscriptionId: string,
    params: {
      durationMonths: number;
      newExpiresAt: string;
      cashAmountInr: number;
      notes?: string;
    },
    actor: SessionPayload
  ): Promise<{ subscription: SubscriptionRecord; payment: ManualPaymentRecord }>;
}

export interface VoterRepository {
  queryVoters(params: VoterQueryParams): Promise<PaginatedResult<VoterRecord>>;
  getById(tenantId: string, voterId: string): Promise<VoterRecord | null>;
  create(tenantId: string, input: VoterInput): Promise<VoterRecord>;
  update(
    tenantId: string,
    voterId: string,
    patch: Partial<VoterInput>
  ): Promise<VoterRecord>;
  deleteMany(tenantId: string, voterIds: string[]): Promise<number>;
  bulkCreate(
    tenantId: string,
    inputs: VoterInput[]
  ): Promise<{ inserted: VoterRecord[]; skipped: number }>;
  findPotentialDuplicates(
    tenantId: string,
    candidate: Pick<
      VoterInput,
      "epicId" | "voterName" | "relativeName" | "boothNumber" | "serialNumber"
    >
  ): Promise<VoterRecord[]>;
  listSavedSearches(tenantId: string): Promise<SavedSearchFilter[]>;
  saveSearch(
    tenantId: string,
    name: string,
    criteria: SavedSearchFilter["criteria"]
  ): Promise<SavedSearchFilter>;
}

export interface BoothRepository {
  listByTenant(tenantId: string): Promise<BoothRecord[]>;
  getById(tenantId: string, boothId: string): Promise<BoothRecord | null>;
  create(tenantId: string, input: BoothInput): Promise<BoothRecord>;
  update(
    tenantId: string,
    boothId: string,
    patch: Partial<BoothInput>
  ): Promise<BoothRecord>;
  delete(tenantId: string, boothId: string): Promise<void>;
  listVoterLists(tenantId: string): Promise<VoterListRecord[]>;
  createVoterList(
    tenantId: string,
    input: VoterListInput
  ): Promise<VoterListRecord>;
  updateVoterListMembers(
    tenantId: string,
    listId: string,
    voterIds: string[]
  ): Promise<VoterListRecord>;
  deleteVoterList(tenantId: string, listId: string): Promise<void>;
}

export interface ContactRepository {
  listByTenant(tenantId: string): Promise<ContactRecord[]>;
  create(
    tenantId: string,
    input: ContactInput,
    createdByUserId?: string
  ): Promise<ContactRecord>;
  update(
    tenantId: string,
    contactId: string,
    patch: Partial<ContactInput>
  ): Promise<ContactRecord>;
  delete(tenantId: string, contactId: string): Promise<void>;
  bulkCreate(
    tenantId: string,
    inputs: ContactInput[],
    createdByUserId?: string
  ): Promise<ContactRecord[]>;
}

export interface WorkerRepository {
  listByTenant(tenantId: string): Promise<WorkerRecord[]>;
  create(tenantId: string, input: WorkerInput): Promise<WorkerRecord>;
  update(
    tenantId: string,
    workerId: string,
    patch: Partial<WorkerInput>
  ): Promise<WorkerRecord>;
  setStatus(
    tenantId: string,
    workerId: string,
    status: WorkerRecord["status"]
  ): Promise<WorkerRecord>;
}

export interface TaskRepository {
  listByTenant(tenantId: string, workerEmail?: string): Promise<WorkerTaskRecord[]>;
  create(
    tenantId: string,
    input: WorkerTaskInput,
    actor: Pick<SessionPayload, "userId" | "displayName">
  ): Promise<WorkerTaskRecord>;
  update(
    tenantId: string,
    taskId: string,
    patch: Partial<WorkerTaskInput>
  ): Promise<WorkerTaskRecord>;
  updateWorkerProgress(
    tenantId: string,
    taskId: string,
    patch: WorkerTaskStatusUpdate,
    workerEmail?: string
  ): Promise<WorkerTaskRecord>;
  delete(tenantId: string, taskId: string): Promise<void>;
}

export interface PannaRepository {
  listByTenant(
    tenantId: string,
    workerEmail?: string
  ): Promise<PannaAssignmentRecord[]>;
  createMany(
    tenantId: string,
    inputs: PannaAssignmentInput[]
  ): Promise<PannaAssignmentRecord[]>;
  toggleHouseVisited(
    tenantId: string,
    assignmentId: string,
    houseKey: string,
    visited: boolean,
    workerEmail?: string
  ): Promise<PannaAssignmentRecord>;
  delete(tenantId: string, assignmentId: string): Promise<void>;
}

export interface GrievanceRepository {
  listByTenant(tenantId: string): Promise<GrievanceRecord[]>;
  create(
    tenantId: string,
    input: GrievanceInput,
    actor: Pick<SessionPayload, "userId" | "displayName">
  ): Promise<GrievanceRecord>;
  updateStatus(
    tenantId: string,
    grievanceId: string,
    patch: GrievanceStatusUpdate
  ): Promise<GrievanceRecord>;
  delete(tenantId: string, grievanceId: string): Promise<void>;
}

export interface SurveyRepository {
  listByTenant(tenantId: string): Promise<SurveyRecord[]>;
  create(tenantId: string, input: SurveyInput): Promise<SurveyRecord>;
  update(
    tenantId: string,
    surveyId: string,
    patch: Partial<SurveyInput>
  ): Promise<SurveyRecord>;
  submitResponse(
    tenantId: string,
    input: SurveyResponseInput
  ): Promise<SurveyResponseRecord>;
  listResponses(
    tenantId: string,
    surveyId: string
  ): Promise<SurveyResponseRecord[]>;
}

export interface ReportRepository {
  getDashboardSummary(tenantId: string): Promise<DashboardMetricsSummary>;
  getBoothDistribution(
    tenantId: string
  ): Promise<Array<{ boothNumber: string; voterCount: number }>>;
  getVillageDistribution(
    tenantId: string
  ): Promise<Array<{ village: string; voterCount: number }>>;
  listImportHistory(tenantId: string): Promise<ImportHistoryRecord[]>;
  recordImportHistory(
    record: Omit<ImportHistoryRecord, "id" | "createdAt">
  ): Promise<ImportHistoryRecord>;
}

export interface AuditRepository {
  record(
    entry: Omit<AuditLogRecord, "id" | "createdAt">
  ): Promise<AuditLogRecord>;
  listGlobal(limit?: number): Promise<AuditLogRecord[]>;
  listByTenant(tenantId: string, limit?: number): Promise<AuditLogRecord[]>;
}

export interface SettingsRepository {
  getTenantSettings(tenantId: string): Promise<TenantSettingsRecord>;
  updateTenantSettings(
    tenantId: string,
    input: TenantSettingsInput
  ): Promise<TenantSettingsRecord>;
  getSystemSettings(): Promise<SystemSettingsRecord>;
  updateSystemSettings(
    patch: Partial<Omit<SystemSettingsRecord, "id" | "updatedAt">>
  ): Promise<SystemSettingsRecord>;
  listSyncQueue(tenantId: string): Promise<SyncQueueItem[]>;
}
