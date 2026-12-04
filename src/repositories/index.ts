"use client";

import { localAuditRepository } from "@/repositories/local/audit-repository";
import { localAuthRepository } from "@/repositories/local/auth-repository";
import { localBoothRepository } from "@/repositories/local/booth-repository";
import { localClientRepository } from "@/repositories/local/client-repository";
import { localContactRepository } from "@/repositories/local/contact-repository";
import { localGrievanceRepository } from "@/repositories/local/grievance-repository";
import { localPannaRepository } from "@/repositories/local/panna-repository";
import { localReportRepository } from "@/repositories/local/report-repository";
import { localSettingsRepository } from "@/repositories/local/settings-repository";
import { localSubscriptionRepository } from "@/repositories/local/subscription-repository";
import { localSurveyRepository } from "@/repositories/local/survey-repository";
import { localTaskRepository } from "@/repositories/local/task-repository";
import { localVoterRepository } from "@/repositories/local/voter-repository";
import { localWorkerRepository } from "@/repositories/local/worker-repository";

import { firebaseAuditRepository } from "@/repositories/firebase/audit-repository";
import { firebaseAuthRepository } from "@/repositories/firebase/auth-repository";
import { firebaseBoothRepository } from "@/repositories/firebase/booth-repository";
import { firebaseClientRepository } from "@/repositories/firebase/client-repository";
import { firebaseContactRepository } from "@/repositories/firebase/contact-repository";
import { firebaseGrievanceRepository } from "@/repositories/firebase/grievance-repository";
import { firebasePannaRepository } from "@/repositories/firebase/panna-repository";
import { firebaseReportRepository } from "@/repositories/firebase/report-repository";
import { firebaseSettingsRepository } from "@/repositories/firebase/settings-repository";
import { firebaseSubscriptionRepository } from "@/repositories/firebase/subscription-repository";
import { firebaseSurveyRepository } from "@/repositories/firebase/survey-repository";
import { firebaseTaskRepository } from "@/repositories/firebase/task-repository";
import { firebaseVoterRepository } from "@/repositories/firebase/voter-repository";
import { firebaseWorkerRepository } from "@/repositories/firebase/worker-repository";

export type { ClientDashboardSnapshot } from "@/repositories/local/report-repository";
export type { DuplicateGroup } from "@/repositories/local/voter-repository";

export function getDataProviderMode(): "local" | "firebase" {
  return process.env.NEXT_PUBLIC_DATA_PROVIDER === "firebase"
    ? "firebase"
    : "local";
}

const isFirebase = getDataProviderMode() === "firebase";

export const authRepository = isFirebase
  ? firebaseAuthRepository
  : localAuthRepository;

export const clientRepository = isFirebase
  ? firebaseClientRepository
  : localClientRepository;

export const subscriptionRepository = isFirebase
  ? firebaseSubscriptionRepository
  : localSubscriptionRepository;

export const voterRepository = isFirebase
  ? firebaseVoterRepository
  : localVoterRepository;

export const boothRepository = isFirebase
  ? firebaseBoothRepository
  : localBoothRepository;

export const contactRepository = isFirebase
  ? firebaseContactRepository
  : localContactRepository;

export const workerRepository = isFirebase
  ? firebaseWorkerRepository
  : localWorkerRepository;

export const taskRepository = isFirebase
  ? firebaseTaskRepository
  : localTaskRepository;

export const pannaRepository = isFirebase
  ? firebasePannaRepository
  : localPannaRepository;

export const grievanceRepository = isFirebase
  ? firebaseGrievanceRepository
  : localGrievanceRepository;

export const surveyRepository = isFirebase
  ? firebaseSurveyRepository
  : localSurveyRepository;

export const reportRepository = isFirebase
  ? firebaseReportRepository
  : localReportRepository;

export const auditRepository = isFirebase
  ? firebaseAuditRepository
  : localAuditRepository;

export const settingsRepository = isFirebase
  ? firebaseSettingsRepository
  : localSettingsRepository;

export const localRepositories = {
  auth: localAuthRepository,
  clients: localClientRepository,
  subscriptions: localSubscriptionRepository,
  voters: localVoterRepository,
  booths: localBoothRepository,
  contacts: localContactRepository,
  workers: localWorkerRepository,
  tasks: localTaskRepository,
  panna: localPannaRepository,
  grievances: localGrievanceRepository,
  surveys: localSurveyRepository,
  reports: localReportRepository,
  audit: localAuditRepository,
  settings: localSettingsRepository,
};
