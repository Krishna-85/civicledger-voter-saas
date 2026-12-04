export type UserRole =
  | "super_admin"
  | "client_admin"
  | "client_manager"
  | "field_worker";

export type SubscriptionStatus =
  | "active"
  | "expired"
  | "suspended"
  | "pending_activation";

export type LocaleCode = "en" | "hi";

export type WorkerPermissionKey =
  | "view_voters"
  | "edit_voters"
  | "view_contacts"
  | "view_lists"
  | "field_surveys"
  | "panna_doorstep"
  | "polling_war_room"
  | "grievances"
  | "roll_audit"
  | "reports_view"
  | "offline_pack";

export interface SessionPayload {
  userId: string;
  email: string;
  displayName: string;
  role: UserRole;
  tenantId: string | null;
  tenantName: string | null;
  subscriptionStatus: SubscriptionStatus | null;
  permissions?: WorkerPermissionKey[];
  issuedAt: string;
  expiresAt: string;
  mode: "local_adapter" | "firebase";
}

export interface TenantClient {
  id: string;
  name: string;
  organizationName: string;
  email: string;
  phone?: string;
  subscriptionStatus: SubscriptionStatus;
  subscriptionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionRecord {
  id: string;
  tenantId: string;
  planName: string;
  durationMonths: number;
  status: SubscriptionStatus;
  startDate: string;
  expiresAt: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ManualPaymentRecord {
  id: string;
  tenantId: string;
  subscriptionId: string;
  amountInr: number;
  paymentMethod: "cash";
  receiptNumber: string;
  receivedAt: string;
  notes?: string;
  recordedByUserId: string;
  createdAt: string;
}

export interface UserAccountRecord {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  tenantId: string | null;
  passwordHash: string;
  passwordSalt: string;
  isActive: boolean;
  mustResetPassword: boolean;
  permissions?: WorkerPermissionKey[];
  createdAt: string;
  updatedAt: string;
}

export type RelationType = "father" | "mother" | "spouse" | "guardian" | "other";
export type VoterGender = "male" | "female" | "other" | "unspecified";
export type VoterDataSource =
  | "manual"
  | "csv_import"
  | "xlsx_import"
  | "field_survey";
export type VoterRecordStatus =
  | "active"
  | "verified"
  | "flagged_duplicate"
  | "archived";

export type VoterOutreachStatus =
  | "pending"
  | "contacted"
  | "slip_delivered"
  | "assistance_needed"
  | "shifted"
  | "outstation_migrant"
  | "deceased_unavailable";

export interface VoterRecord {
  id: string;
  tenantId: string;
  voterName: string;
  normalizedVoterName: string;
  epicId?: string;
  relativeName: string;
  normalizedRelativeName: string;
  relationType: RelationType;
  age?: number;
  gender: VoterGender;
  state: string;
  district: string;
  constituency: string;
  pollingStation: string;
  boothNumber: string;
  partNumber: string;
  serialNumber: string;
  village: string;
  houseNumber: string;
  address: string;
  mobileNumber?: string;
  dataSource: VoterDataSource;
  status: VoterRecordStatus;
  outreachStatus?: VoterOutreachStatus;
  votedOnPollDay?: boolean;
  votedAt?: string;
  assistanceRequested?: boolean;
  fieldNotes?: string;
  completenessScore: number;
  createdAt: string;
  updatedAt: string;
}

export interface BoothRecord {
  id: string;
  tenantId: string;
  boothNumber: string;
  boothName: string;
  pollingStationName: string;
  pollingStationAddress: string;
  village: string;
  partNumber: string;
  mapsUrl?: string;
  assignedWorkerIds: string[];
  blaName?: string;
  blaPhone?: string;
  hasRamp?: boolean;
  hasDrinkingWater?: boolean;
  hasShade?: boolean;
  hasElectricity?: boolean;
  kitReady?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ContactCategory =
  | "resident"
  | "volunteer"
  | "key_contact"
  | "senior_citizen"
  | "family_head";

export interface ContactRecord {
  id: string;
  tenantId: string;
  fullName: string;
  normalizedName: string;
  phone: string;
  whatsappNumber?: string;
  address: string;
  village: string;
  boothNumber: string;
  category: ContactCategory;
  notes?: string;
  createdByUserId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface VoterListRecord {
  id: string;
  tenantId: string;
  name: string;
  description?: string;
  voterIds: string[];
  createdAt: string;
  updatedAt: string;
}

export type WorkerStatus = "active" | "inactive";

export interface WorkerRecord {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  phone?: string;
  role: Extract<UserRole, "client_manager" | "field_worker">;
  assignedArea: string;
  assignedBoothNumbers: string[];
  permissions?: WorkerPermissionKey[];
  status: WorkerStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PannaAssignmentRecord {
  id: string;
  tenantId: string;
  boothNumber: string;
  pannaName: string;
  serialFrom: number;
  serialTo: number;
  assignedWorkerId: string;
  assignedWorkerName: string;
  assignedWorkerEmail: string;
  visitedHouseKeys: string[];
  createdAt: string;
  updatedAt: string;
}

export type GrievanceCategory =
  | "water"
  | "electricity"
  | "road_drain"
  | "pension_ration"
  | "health_sanitation"
  | "other";

export type GrievancePriority = "low" | "medium" | "high" | "urgent";
export type GrievanceStatus = "logged" | "in_review" | "escalated" | "resolved";

export interface GrievanceRecord {
  id: string;
  tenantId: string;
  citizenName: string;
  citizenPhone?: string;
  boothNumber: string;
  village: string;
  address?: string;
  category: GrievanceCategory;
  title: string;
  description: string;
  priority: GrievancePriority;
  status: GrievanceStatus;
  resolutionNotes?: string;
  reportedByUserId: string;
  reportedByName: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
}

export type WorkerTaskType =
  | "voter_verification"
  | "slip_distribution"
  | "contact_outreach"
  | "survey"
  | "general";

export type WorkerTaskPriority = "low" | "medium" | "high" | "urgent";
export type WorkerTaskStatus = "pending" | "in_progress" | "completed";

export interface WorkerTaskRecord {
  id: string;
  tenantId: string;
  title: string;
  description?: string;
  taskType: WorkerTaskType;
  priority: WorkerTaskPriority;
  status: WorkerTaskStatus;
  assignedWorkerId: string;
  assignedWorkerName: string;
  assignedWorkerEmail: string;
  assignedBoothNumber?: string;
  targetCount?: number;
  completedCount?: number;
  dueDate?: string;
  workerNotes?: string;
  createdByUserId: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export type SurveyQuestionType = "text" | "multiple_choice" | "yes_no" | "date";
export type SurveyStatus = "draft" | "active" | "archived";

export interface SurveyQuestion {
  id: string;
  prompt: string;
  type: SurveyQuestionType;
  required: boolean;
  options?: string[];
}

export interface SurveyRecord {
  id: string;
  tenantId: string;
  title: string;
  description?: string;
  status: SurveyStatus;
  questions: SurveyQuestion[];
  assignedWorkerIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SurveyResponseRecord {
  id: string;
  tenantId: string;
  surveyId: string;
  voterId?: string;
  workerId?: string;
  answers: Record<string, string>;
  submittedAt: string;
}

export interface SavedSearchFilter {
  id: string;
  tenantId: string;
  name: string;
  criteria: {
    boothNumber?: string;
    village?: string;
    pollingStation?: string;
    houseNumber?: string;
    partNumber?: string;
    serialNumber?: string;
    gender?: VoterGender;
    ageMin?: number;
    ageMax?: number;
    status?: VoterRecordStatus;
    minCompleteness?: number;
  };
  createdAt: string;
}

export interface ImportHistoryRecord {
  id: string;
  tenantId: string;
  fileName: string;
  fileType: "csv" | "xlsx";
  totalRows: number;
  importedCount: number;
  skippedCount: number;
  duplicateFlaggedCount: number;
  importedByUserId: string;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  tenantId: string | null;
  actorUserId: string;
  actorEmail: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  metadata?: Record<string, string | number | boolean | null>;
  createdAt: string;
}

export interface TenantSettingsRecord {
  id: string;
  tenantId: string;
  organizationName: string;
  defaultState: string;
  defaultDistrict: string;
  defaultConstituency: string;
  locale: LocaleCode;
  tablePageSize: number;
  updatedAt: string;
}

export interface SystemSettingsRecord {
  id: "global";
  platformName: string;
  defaultTrialDays: number;
  allowSelfRegistration: false;
  maintenanceMode: boolean;
  updatedAt: string;
}

export type SyncOperation = "create" | "update" | "delete";
export type SyncStatus = "pending" | "syncing" | "failed" | "conflict";

export interface SyncQueueItem {
  id: string;
  tenantId: string;
  entityType:
    | "voter"
    | "booth"
    | "list"
    | "worker"
    | "survey"
    | "survey_response"
    | "settings";
  entityId: string;
  operation: SyncOperation;
  payloadJson: string;
  status: SyncStatus;
  retryCount: number;
  lastError?: string;
  createdAt: string;
  updatedAt: string;
}
