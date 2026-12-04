import type {
  AuditRepository,
  AuthRepository,
  BoothRepository,
  ClientRepository,
  ContactRepository,
  GrievanceRepository,
  PannaRepository,
  ReportRepository,
  SettingsRepository,
  SubscriptionRepository,
  SurveyRepository,
  TaskRepository,
  VoterRepository,
  WorkerRepository,
} from "@/repositories/interfaces";
import { FirebaseNotConfiguredError } from "@/repositories/firebase";

function unconfigured(op: string): never {
  throw new FirebaseNotConfiguredError(op);
}

export const firebaseAuthRepository: AuthRepository = {
  signIn: () => unconfigured("FirebaseAuthRepository.signIn"),
  signOut: () => unconfigured("FirebaseAuthRepository.signOut"),
  getCurrentSession: () =>
    unconfigured("FirebaseAuthRepository.getCurrentSession"),
};

export const firebaseClientRepository: ClientRepository = {
  listClients: () => unconfigured("FirebaseClientRepository.listClients"),
  getClientById: () => unconfigured("FirebaseClientRepository.getClientById"),
  createClientWithSubscription: () =>
    unconfigured("FirebaseClientRepository.createClientWithSubscription"),
  updateClientProfile: () =>
    unconfigured("FirebaseClientRepository.updateClientProfile"),
};

export const firebaseSubscriptionRepository: SubscriptionRepository = {
  listAllSubscriptions: () =>
    unconfigured("FirebaseSubscriptionRepository.listAllSubscriptions"),
  getByTenantId: () =>
    unconfigured("FirebaseSubscriptionRepository.getByTenantId"),
  listPaymentsByTenant: () =>
    unconfigured("FirebaseSubscriptionRepository.listPaymentsByTenant"),
  updateStatus: () =>
    unconfigured("FirebaseSubscriptionRepository.updateStatus"),
  renewSubscription: () =>
    unconfigured("FirebaseSubscriptionRepository.renewSubscription"),
};

export const firebaseVoterRepository: VoterRepository = {
  queryVoters: () => unconfigured("FirebaseVoterRepository.queryVoters"),
  getById: () => unconfigured("FirebaseVoterRepository.getById"),
  create: () => unconfigured("FirebaseVoterRepository.create"),
  update: () => unconfigured("FirebaseVoterRepository.update"),
  deleteMany: () => unconfigured("FirebaseVoterRepository.deleteMany"),
  bulkCreate: () => unconfigured("FirebaseVoterRepository.bulkCreate"),
  findPotentialDuplicates: () =>
    unconfigured("FirebaseVoterRepository.findPotentialDuplicates"),
  listSavedSearches: () =>
    unconfigured("FirebaseVoterRepository.listSavedSearches"),
  saveSearch: () => unconfigured("FirebaseVoterRepository.saveSearch"),
};

export const firebaseBoothRepository: BoothRepository = {
  listByTenant: () => unconfigured("FirebaseBoothRepository.listByTenant"),
  getById: () => unconfigured("FirebaseBoothRepository.getById"),
  create: () => unconfigured("FirebaseBoothRepository.create"),
  update: () => unconfigured("FirebaseBoothRepository.update"),
  delete: () => unconfigured("FirebaseBoothRepository.delete"),
  listVoterLists: () =>
    unconfigured("FirebaseBoothRepository.listVoterLists"),
  createVoterList: () =>
    unconfigured("FirebaseBoothRepository.createVoterList"),
  updateVoterListMembers: () =>
    unconfigured("FirebaseBoothRepository.updateVoterListMembers"),
  deleteVoterList: () =>
    unconfigured("FirebaseBoothRepository.deleteVoterList"),
};

export const firebaseContactRepository: ContactRepository = {
  listByTenant: () => unconfigured("FirebaseContactRepository.listByTenant"),
  create: () => unconfigured("FirebaseContactRepository.create"),
  update: () => unconfigured("FirebaseContactRepository.update"),
  delete: () => unconfigured("FirebaseContactRepository.delete"),
  bulkCreate: () => unconfigured("FirebaseContactRepository.bulkCreate"),
};

export const firebaseWorkerRepository: WorkerRepository = {
  listByTenant: () => unconfigured("FirebaseWorkerRepository.listByTenant"),
  create: () => unconfigured("FirebaseWorkerRepository.create"),
  update: () => unconfigured("FirebaseWorkerRepository.update"),
  setStatus: () => unconfigured("FirebaseWorkerRepository.setStatus"),
};

export const firebaseTaskRepository: TaskRepository = {
  listByTenant: () => unconfigured("FirebaseTaskRepository.listByTenant"),
  create: () => unconfigured("FirebaseTaskRepository.create"),
  update: () => unconfigured("FirebaseTaskRepository.update"),
  updateWorkerProgress: () =>
    unconfigured("FirebaseTaskRepository.updateWorkerProgress"),
  delete: () => unconfigured("FirebaseTaskRepository.delete"),
};

export const firebasePannaRepository: PannaRepository = {
  listByTenant: () => unconfigured("FirebasePannaRepository.listByTenant"),
  createMany: () => unconfigured("FirebasePannaRepository.createMany"),
  toggleHouseVisited: () =>
    unconfigured("FirebasePannaRepository.toggleHouseVisited"),
  delete: () => unconfigured("FirebasePannaRepository.delete"),
};

export const firebaseGrievanceRepository: GrievanceRepository = {
  listByTenant: () => unconfigured("FirebaseGrievanceRepository.listByTenant"),
  create: () => unconfigured("FirebaseGrievanceRepository.create"),
  updateStatus: () => unconfigured("FirebaseGrievanceRepository.updateStatus"),
  delete: () => unconfigured("FirebaseGrievanceRepository.delete"),
};

export const firebaseSurveyRepository: SurveyRepository = {
  listByTenant: () => unconfigured("FirebaseSurveyRepository.listByTenant"),
  create: () => unconfigured("FirebaseSurveyRepository.create"),
  update: () => unconfigured("FirebaseSurveyRepository.update"),
  submitResponse: () => unconfigured("FirebaseSurveyRepository.submitResponse"),
  listResponses: () => unconfigured("FirebaseSurveyRepository.listResponses"),
};

export const firebaseReportRepository: ReportRepository = {
  getDashboardSummary: () =>
    unconfigured("FirebaseReportRepository.getDashboardSummary"),
  getBoothDistribution: () =>
    unconfigured("FirebaseReportRepository.getBoothDistribution"),
  getVillageDistribution: () =>
    unconfigured("FirebaseReportRepository.getVillageDistribution"),
  listImportHistory: () =>
    unconfigured("FirebaseReportRepository.listImportHistory"),
  recordImportHistory: () =>
    unconfigured("FirebaseReportRepository.recordImportHistory"),
};

export const firebaseAuditRepository: AuditRepository = {
  record: () => unconfigured("FirebaseAuditRepository.record"),
  listGlobal: () => unconfigured("FirebaseAuditRepository.listGlobal"),
  listByTenant: () => unconfigured("FirebaseAuditRepository.listByTenant"),
};

export const firebaseSettingsRepository: SettingsRepository = {
  getTenantSettings: () =>
    unconfigured("FirebaseSettingsRepository.getTenantSettings"),
  updateTenantSettings: () =>
    unconfigured("FirebaseSettingsRepository.updateTenantSettings"),
  getSystemSettings: () =>
    unconfigured("FirebaseSettingsRepository.getSystemSettings"),
  updateSystemSettings: () =>
    unconfigured("FirebaseSettingsRepository.updateSystemSettings"),
  listSyncQueue: () => unconfigured("FirebaseSettingsRepository.listSyncQueue"),
};
