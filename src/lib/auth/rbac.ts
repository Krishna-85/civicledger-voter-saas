import type {
  SessionPayload,
  UserRole,
  WorkerPermissionKey,
} from "@/domain/types";

export const TENANT_OPERATOR_ROLES: UserRole[] = [
  "client_admin",
  "client_manager",
  "field_worker",
];

export const TENANT_MANAGER_ROLES: UserRole[] = [
  "client_admin",
  "client_manager",
];

export interface WorkerPermissionDefinition {
  key: WorkerPermissionKey;
  label: string;
  description: string;
  defaultForFieldWorker: boolean;
  defaultForManager: boolean;
}

export const WORKER_PERMISSION_DEFINITIONS: WorkerPermissionDefinition[] = [
  {
    key: "view_voters",
    label: "Voter Database & Voice Search",
    description: "Search voters, view details, mark outreach/migrant status, send slips",
    defaultForFieldWorker: true,
    defaultForManager: true,
  },
  {
    key: "edit_voters",
    label: "Add / Edit / Camera Scan Voters",
    description: "Register voters manually or scan printed rolls via AI Vision OCR",
    defaultForFieldWorker: true,
    defaultForManager: true,
  },
  {
    key: "view_contacts",
    label: "People & Contacts Directory",
    description: "View shared ward/booth contacts and add new people",
    defaultForFieldWorker: true,
    defaultForManager: true,
  },
  {
    key: "view_lists",
    label: "Voter Lists & PNG Slip Cards",
    description: "View custom lists, print slips, and export visual WhatsApp cards",
    defaultForFieldWorker: true,
    defaultForManager: true,
  },
  {
    key: "panna_doorstep",
    label: "Panna Slicer & Door-to-Door Family Cards",
    description: "Work through assigned S.No/Panna batches and 1-tap family visits",
    defaultForFieldWorker: true,
    defaultForManager: true,
  },
  {
    key: "polling_war_room",
    label: "Polling-Day Live War Room",
    description: "1-tap S.No vote tap-off, turnout radar, and elderly/PwD pickup queue",
    defaultForFieldWorker: true,
    defaultForManager: true,
  },
  {
    key: "grievances",
    label: "Jan Samasya / Grievance Desk",
    description: "Log mohalla issues (water, road, pension) and track resolutions",
    defaultForFieldWorker: true,
    defaultForManager: true,
  },
  {
    key: "field_surveys",
    label: "Field Surveys",
    description: "Conduct household and ward feedback surveys",
    defaultForFieldWorker: true,
    defaultForManager: true,
  },
  {
    key: "roll_audit",
    label: "Roll Audit & Duplicate EPIC Finder",
    description: "Inspect duplicate EPICs, odd house clusters, and incomplete rows",
    defaultForFieldWorker: false,
    defaultForManager: true,
  },
  {
    key: "reports_view",
    label: "Reports & Analytics",
    description: "View constituency demographic & booth outreach charts",
    defaultForFieldWorker: false,
    defaultForManager: true,
  },
  {
    key: "offline_pack",
    label: "Offline Booth Pack Cache",
    description: "Pre-download booth voter & contact packs for zero-signal areas",
    defaultForFieldWorker: true,
    defaultForManager: true,
  },
];

export const ALL_WORKER_PERMISSIONS: WorkerPermissionKey[] =
  WORKER_PERMISSION_DEFINITIONS.map((d) => d.key);

export const DEFAULT_FIELD_WORKER_PERMISSIONS: WorkerPermissionKey[] =
  WORKER_PERMISSION_DEFINITIONS.filter((d) => d.defaultForFieldWorker).map(
    (d) => d.key
  );

export const WORKER_PERMISSION_PRESETS: Array<{
  id: string;
  label: string;
  permissions: WorkerPermissionKey[];
}> = [
  {
    id: "booth_agent",
    label: "Booth Worker",
    permissions: [
      "view_voters",
      "edit_voters",
      "view_contacts",
      "view_lists",
      "panna_doorstep",
      "polling_war_room",
      "grievances",
      "offline_pack",
    ],
  },
  {
    id: "panna_pramukh",
    label: "Panna Pramukh",
    permissions: [
      "view_voters",
      "view_contacts",
      "view_lists",
      "panna_doorstep",
      "grievances",
    ],
  },
  {
    id: "poll_day_runner",
    label: "Polling-Day Agent",
    permissions: [
      "view_voters",
      "view_lists",
      "polling_war_room",
      "offline_pack",
    ],
  },
  {
    id: "survey_team",
    label: "Survey & Grievance",
    permissions: [
      "view_voters",
      "view_contacts",
      "field_surveys",
      "grievances",
    ],
  },
];

export function getEffectiveWorkerPermissions(
  role: UserRole,
  explicitPermissions?: WorkerPermissionKey[]
): WorkerPermissionKey[] {
  if (role === "super_admin" || role === "client_admin") {
    return ALL_WORKER_PERMISSIONS;
  }
  if (Array.isArray(explicitPermissions)) {
    return explicitPermissions;
  }
  if (role === "client_manager") {
    return ALL_WORKER_PERMISSIONS;
  }
  return DEFAULT_FIELD_WORKER_PERMISSIONS;
}

export function hasWorkerPermission(
  session: SessionPayload | null,
  permission: WorkerPermissionKey
): boolean {
  if (!session) return false;
  if (session.role === "super_admin" || session.role === "client_admin") {
    return true;
  }
  const effective = getEffectiveWorkerPermissions(
    session.role,
    session.permissions
  );
  return effective.includes(permission);
}

export function canEditVoters(role: UserRole): boolean {
  return (
    role === "client_admin" ||
    role === "client_manager" ||
    role === "field_worker"
  );
}

export function canDeleteVoters(role: UserRole): boolean {
  return role === "client_admin" || role === "client_manager";
}

export function canImportExport(role: UserRole): boolean {
  return role === "client_admin" || role === "client_manager";
}

export function canManageBoothsAndLists(role: UserRole): boolean {
  return role === "client_admin" || role === "client_manager";
}

export function canManageWorkers(role: UserRole): boolean {
  return role === "client_admin" || role === "client_manager";
}

export function canManageSurveys(role: UserRole): boolean {
  return role === "client_admin" || role === "client_manager";
}

export function canSubmitSurveyResponse(role: UserRole): boolean {
  return (
    role === "client_admin" ||
    role === "client_manager" ||
    role === "field_worker"
  );
}

export function canResolveDuplicates(role: UserRole): boolean {
  return role === "client_admin" || role === "client_manager";
}

export function canEditTenantSettings(role: UserRole): boolean {
  return role === "client_admin";
}

export function canBackupRestore(role: UserRole): boolean {
  return role === "client_admin";
}

export function assertTenantPermission(
  session: SessionPayload | null,
  allowedRoles: UserRole[],
  actionLabel: string
): asserts session is SessionPayload & { tenantId: string } {
  if (!session) {
    throw new Error(`Authentication required to ${actionLabel}.`);
  }
  if (!session.tenantId) {
    throw new Error(`Tenant workspace context required to ${actionLabel}.`);
  }
  if (!allowedRoles.includes(session.role)) {
    throw new Error(
      `Role "${session.role}" is not authorized to ${actionLabel}.`
    );
  }
}
