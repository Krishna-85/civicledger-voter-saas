import { z } from "zod";

export const userRoleSchema = z.enum([
  "super_admin",
  "client_admin",
  "client_manager",
  "field_worker",
]);

export const workerPermissionKeySchema = z.enum([
  "view_voters",
  "edit_voters",
  "view_contacts",
  "view_lists",
  "field_surveys",
  "panna_doorstep",
  "polling_war_room",
  "grievances",
  "roll_audit",
  "reports_view",
  "offline_pack",
]);

export const subscriptionStatusSchema = z.enum([
  "active",
  "expired",
  "suspended",
  "pending_activation",
]);

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export const createClientAccountSchema = z.object({
  name: z.string().trim().min(2, "Contact name is required").max(120),
  organizationName: z
    .string()
    .trim()
    .min(2, "Organization name is required")
    .max(160),
  email: z.string().trim().email("Valid email is required"),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s]{7,20}$/, "Invalid phone number")
    .optional()
    .or(z.literal("")),
  temporaryPassword: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128),
  planName: z.string().trim().min(2).max(80),
  durationMonths: z.number().int().min(1).max(60),
  startDate: z.string().min(10),
  expiresAt: z.string().min(10),
  activateImmediately: z.boolean(),
  cashAmountInr: z.number().min(0),
  paymentNotes: z.string().trim().max(400).optional(),
});

export const voterInputSchema = z.object({
  voterName: z.string().trim().min(2, "Voter name is required").max(140),
  epicId: z
    .string()
    .trim()
    .regex(/^[A-Z0-9/-]{5,24}$/i, "Invalid EPIC/Voter ID format")
    .optional()
    .or(z.literal("")),
  relativeName: z.string().trim().min(1, "Relative name is required").max(140),
  relationType: z.enum(["father", "mother", "spouse", "guardian", "other"]),
  age: z.number().int().min(18, "Minimum age is 18").max(120).optional(),
  gender: z.enum(["male", "female", "other", "unspecified"]),
  state: z.string().trim().min(2).max(80),
  district: z.string().trim().min(2).max(80),
  constituency: z.string().trim().min(2).max(120),
  pollingStation: z.string().trim().min(1).max(160),
  boothNumber: z.string().trim().min(1, "Booth number is required").max(32),
  partNumber: z.string().trim().max(32).default(""),
  serialNumber: z.string().trim().max(32).default(""),
  village: z.string().trim().min(1, "Village/locality is required").max(120),
  houseNumber: z.string().trim().max(40).default(""),
  address: z.string().trim().max(300).default(""),
  mobileNumber: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s]{7,20}$/, "Invalid mobile number")
    .optional()
    .or(z.literal("")),
  dataSource: z
    .enum(["manual", "csv_import", "xlsx_import", "field_survey"])
    .default("manual"),
  status: z
    .enum(["active", "verified", "flagged_duplicate", "archived"])
    .default("active"),
  outreachStatus: z
    .enum([
      "pending",
      "contacted",
      "slip_delivered",
      "assistance_needed",
      "shifted",
      "outstation_migrant",
      "deceased_unavailable",
    ])
    .default("pending"),
  votedOnPollDay: z.boolean().optional(),
  assistanceRequested: z.boolean().optional(),
  fieldNotes: z.string().trim().max(400).optional().or(z.literal("")),
});

export const boothInputSchema = z.object({
  boothNumber: z.string().trim().min(1, "Booth number is required").max(32),
  boothName: z.string().trim().min(2, "Booth name is required").max(140),
  pollingStationName: z.string().trim().min(2).max(160),
  pollingStationAddress: z.string().trim().max(300).default(""),
  village: z.string().trim().min(1).max(120),
  partNumber: z.string().trim().max(32).default(""),
  mapsUrl: z.string().trim().max(400).optional().or(z.literal("")),
  assignedWorkerIds: z.array(z.string()).default([]),
  blaName: z.string().trim().max(120).optional().or(z.literal("")),
  blaPhone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s]{7,20}$/, "Invalid BLA phone")
    .optional()
    .or(z.literal("")),
  hasRamp: z.boolean().optional(),
  hasDrinkingWater: z.boolean().optional(),
  hasShade: z.boolean().optional(),
  hasElectricity: z.boolean().optional(),
  kitReady: z.boolean().optional(),
});

export const voterListInputSchema = z.object({
  name: z.string().trim().min(2, "List name is required").max(120),
  description: z.string().trim().max(300).optional(),
});

export const contactCategorySchema = z.enum([
  "resident",
  "volunteer",
  "key_contact",
  "senior_citizen",
  "family_head",
]);

export const contactInputSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(140),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s]{7,20}$/, "Enter a valid mobile number"),
  whatsappNumber: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s]{7,20}$/, "Invalid WhatsApp number")
    .optional()
    .or(z.literal("")),
  address: z.string().trim().min(2, "Address is required").max(300),
  village: z.string().trim().max(120).default(""),
  boothNumber: z.string().trim().max(32).default(""),
  category: contactCategorySchema.default("resident"),
  notes: z.string().trim().max(400).optional().or(z.literal("")),
});

export const workerInputSchema = z.object({
  name: z.string().trim().min(2, "Worker name is required").max(120),
  email: z.string().trim().email("Valid email is required"),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s]{7,20}$/, "Invalid phone number")
    .optional()
    .or(z.literal("")),
  role: z.enum(["client_manager", "field_worker"]),
  assignedArea: z.string().trim().min(2).max(140),
  assignedBoothNumbers: z.array(z.string()).default([]),
  permissions: z.array(workerPermissionKeySchema).optional(),
  status: z.enum(["active", "inactive"]).default("active"),
});

export const pannaAssignmentInputSchema = z.object({
  boothNumber: z.string().trim().min(1, "Booth number is required").max(32),
  pannaName: z.string().trim().min(2, "Panna label is required").max(120),
  serialFrom: z.number().int().min(1).max(50000),
  serialTo: z.number().int().min(1).max(50000),
  assignedWorkerId: z.string().min(1, "Select a worker"),
  assignedWorkerName: z.string().min(1),
  assignedWorkerEmail: z.string().email(),
});

export const grievanceCategorySchema = z.enum([
  "water",
  "electricity",
  "road_drain",
  "pension_ration",
  "health_sanitation",
  "other",
]);

export const grievancePrioritySchema = z.enum([
  "low",
  "medium",
  "high",
  "urgent",
]);

export const grievanceStatusSchema = z.enum([
  "logged",
  "in_review",
  "escalated",
  "resolved",
]);

export const grievanceInputSchema = z.object({
  citizenName: z.string().trim().min(2, "Citizen name is required").max(140),
  citizenPhone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s]{7,20}$/, "Invalid mobile number")
    .optional()
    .or(z.literal("")),
  boothNumber: z.string().trim().min(1, "Booth number is required").max(32),
  village: z.string().trim().max(120).default(""),
  address: z.string().trim().max(300).optional().or(z.literal("")),
  category: grievanceCategorySchema.default("other"),
  title: z.string().trim().min(3, "Issue summary is required").max(160),
  description: z.string().trim().min(3, "Details are required").max(600),
  priority: grievancePrioritySchema.default("medium"),
});

export const grievanceStatusUpdateSchema = z.object({
  status: grievanceStatusSchema,
  resolutionNotes: z.string().trim().max(500).optional().or(z.literal("")),
});

export const workerTaskInputSchema = z.object({
  title: z.string().trim().min(2, "Task title is required").max(160),
  description: z.string().trim().max(500).optional().or(z.literal("")),
  taskType: z
    .enum([
      "voter_verification",
      "slip_distribution",
      "contact_outreach",
      "survey",
      "general",
    ])
    .default("general"),
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
  status: z.enum(["pending", "in_progress", "completed"]).default("pending"),
  assignedWorkerId: z.string().min(1, "Select a worker"),
  assignedWorkerName: z.string().min(1),
  assignedWorkerEmail: z.string().email(),
  assignedBoothNumber: z.string().trim().max(32).optional().or(z.literal("")),
  targetCount: z.number().int().min(0).max(100_000).optional(),
  completedCount: z.number().int().min(0).max(100_000).optional(),
  dueDate: z.string().trim().max(40).optional().or(z.literal("")),
  workerNotes: z.string().trim().max(500).optional().or(z.literal("")),
});

export const workerTaskStatusUpdateSchema = z.object({
  status: z.enum(["pending", "in_progress", "completed"]).optional(),
  completedCount: z.number().int().min(0).max(100_000).optional(),
  workerNotes: z.string().trim().max(500).optional().or(z.literal("")),
});

export const surveyQuestionSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().trim().min(3, "Question text is required").max(260),
  type: z.enum(["text", "multiple_choice", "yes_no", "date"]),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1)).optional(),
});

export const surveyInputSchema = z.object({
  title: z.string().trim().min(3, "Survey title is required").max(160),
  description: z.string().trim().max(400).optional(),
  status: z.enum(["draft", "active", "archived"]).default("draft"),
  questions: z.array(surveyQuestionSchema).min(1, "Add at least one question"),
  assignedWorkerIds: z.array(z.string()).default([]),
});

export const surveyResponseInputSchema = z.object({
  surveyId: z.string().min(1),
  voterId: z.string().optional(),
  workerId: z.string().optional(),
  answers: z.record(z.string(), z.string()),
});

export const tenantSettingsSchema = z.object({
  organizationName: z.string().trim().min(2).max(160),
  defaultState: z.string().trim().max(80).default(""),
  defaultDistrict: z.string().trim().max(80).default(""),
  defaultConstituency: z.string().trim().max(120).default(""),
  locale: z.enum(["en", "hi"]),
  tablePageSize: z.number().int().min(10).max(200),
});

export type LoginInput = z.infer<typeof loginSchema>;
export type CreateClientAccountInput = z.infer<typeof createClientAccountSchema>;
export type VoterInput = z.infer<typeof voterInputSchema>;
export type BoothInput = z.infer<typeof boothInputSchema>;
export type VoterListInput = z.infer<typeof voterListInputSchema>;
export type ContactInput = z.infer<typeof contactInputSchema>;
export type WorkerInput = z.infer<typeof workerInputSchema>;
export type WorkerTaskInput = z.infer<typeof workerTaskInputSchema>;
export type WorkerTaskStatusUpdate = z.infer<typeof workerTaskStatusUpdateSchema>;
export type PannaAssignmentInput = z.infer<typeof pannaAssignmentInputSchema>;
export type GrievanceInput = z.infer<typeof grievanceInputSchema>;
export type GrievanceStatusUpdate = z.infer<typeof grievanceStatusUpdateSchema>;
export type SurveyInput = z.infer<typeof surveyInputSchema>;
export type SurveyResponseInput = z.infer<typeof surveyResponseInputSchema>;
export type TenantSettingsInput = z.infer<typeof tenantSettingsSchema>;
