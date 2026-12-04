import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { getLocalDb } from "@/lib/db/dexie";
import { localVoterRepository } from "@/repositories/local/voter-repository";
import { localBoothRepository } from "@/repositories/local/booth-repository";
import { localContactRepository } from "@/repositories/local/contact-repository";
import { localGrievanceRepository } from "@/repositories/local/grievance-repository";
import { localPannaRepository } from "@/repositories/local/panna-repository";
import { localTaskRepository } from "@/repositories/local/task-repository";
import { localWorkerRepository } from "@/repositories/local/worker-repository";
import { localSurveyRepository } from "@/repositories/local/survey-repository";
import { localClientRepository } from "@/repositories/local/client-repository";
import { localAuthRepository } from "@/repositories/local/auth-repository";
import { verifyPassword } from "@/lib/auth/password";
import type { SessionPayload } from "@/domain/types";
import {
  exportTenantBackupBundle,
  restoreTenantBackupBundle,
} from "@/lib/backup/tenant-backup";
import { processTenantSyncQueue } from "@/lib/sync/sync-engine";
import type { VoterInput } from "@/domain/schemas";

function makeVoterInput(overrides: Partial<VoterInput> = {}): VoterInput {
  return {
    voterName: "Asha Devi",
    epicId: "UP1234567",
    relativeName: "Ramesh Kumar",
    relationType: "spouse",
    age: 34,
    gender: "female",
    state: "Uttar Pradesh",
    district: "Lucknow",
    constituency: "Lucknow Central",
    pollingStation: "Govt Primary School",
    boothNumber: "101",
    partNumber: "12",
    serialNumber: "1",
    village: "Alambagh",
    houseNumber: "14A",
    address: "14A Alambagh",
    mobileNumber: "9876543210",
    dataSource: "manual",
    status: "active",
    outreachStatus: "pending",
    fieldNotes: "",
    ...overrides,
  };
}

describe("Local Dexie Repositories Integration (Phases 4-12)", () => {
  beforeEach(async () => {
    const db = getLocalDb();
    await Promise.all(db.tables.map((t) => t.clear()));
  });

  it("enforces tenant isolation, CRUD, duplicate detection, and saved searches in LocalVoterRepository", async () => {
    const v1 = await localVoterRepository.create("tenant-a", makeVoterInput());
    await localVoterRepository.create(
      "tenant-b",
      makeVoterInput({ voterName: "Other Tenant Voter", epicId: "UP9999999" })
    );

    const resA = await localVoterRepository.queryVoters({
      tenantId: "tenant-a",
      search: "asha",
    });
    expect(resA.total).toBe(1);
    expect(resA.items[0].id).toBe(v1.id);

    const crossGet = await localVoterRepository.getById("tenant-b", v1.id);
    expect(crossGet).toBeNull();

    const dups = await localVoterRepository.findPotentialDuplicates(
      "tenant-a",
      {
        epicId: "up1234567",
        voterName: "Asha Devi",
        relativeName: "Ramesh Kumar",
        boothNumber: "101",
        serialNumber: "1",
      }
    );
    expect(dups).toHaveLength(1);

    const preset = await localVoterRepository.saveSearch(
      "tenant-a",
      "Booth 101 Females",
      { boothNumber: "101", gender: "female" }
    );
    const matched = await localVoterRepository.queryAdvanced(
      "tenant-a",
      preset.criteria
    );
    expect(matched).toHaveLength(1);

    const deletedCount = await localVoterRepository.deleteMany("tenant-a", [
      v1.id,
    ]);
    expect(deletedCount).toBe(1);
  });

  it("manages booths and reference-based voter lists without duplicating voters", async () => {
    const voter = await localVoterRepository.create(
      "tenant-a",
      makeVoterInput({
        outreachStatus: "slip_delivered",
        fieldNotes: "Requested morning wheelchair assistance",
      })
    );
    expect(voter.outreachStatus).toBe("slip_delivered");
    expect(voter.fieldNotes).toBe("Requested morning wheelchair assistance");

    const filteredOutreach = await localVoterRepository.queryVoters({
      tenantId: "tenant-a",
      outreachStatus: "slip_delivered",
    });
    expect(filteredOutreach.items).toHaveLength(1);

    const booth = await localBoothRepository.create("tenant-a", {
      boothNumber: "101",
      boothName: "Primary School North",
      pollingStationName: "GPS North",
      pollingStationAddress: "Main Road",
      mapsUrl: "https://maps.google.com/?q=GPS+North",
      village: "Alambagh",
      partNumber: "12",
      assignedWorkerIds: [],
    });
    expect(booth.boothNumber).toBe("101");
    expect(booth.mapsUrl).toBe("https://maps.google.com/?q=GPS+North");

    const list = await localBoothRepository.createVoterList("tenant-a", {
      name: "Priority Verification",
      description: "First pass",
    });
    const updatedList = await localBoothRepository.updateVoterListMembers(
      "tenant-a",
      list.id,
      [voter.id, voter.id]
    );
    expect(updatedList.voterIds).toEqual([voter.id]);
  });

  it("provisions RBAC workers with PBKDF2 login and validates survey responses", async () => {
    const worker = await localWorkerRepository.createWithLoginAccount(
      "tenant-a",
      {
        name: "Kiran Verma",
        email: "kiran@tenant.org",
        phone: "9876543210",
        role: "field_worker",
        assignedArea: "Ward 4",
        assignedBoothNumbers: ["101"],
        status: "active",
      },
      "WorkerPass123"
    );
    expect(worker.role).toBe("field_worker");

    const db = getLocalDb();
    const user = await db.users.where("email").equals("kiran@tenant.org").first();
    expect(user?.tenantId).toBe("tenant-a");
    expect(user?.passwordHash).not.toContain("WorkerPass123");

    const survey = await localSurveyRepository.create("tenant-a", {
      title: "Roll Verification",
      status: "active",
      questions: [
        {
          id: "q1",
          prompt: "Present at address?",
          type: "yes_no",
          required: true,
        },
      ],
      assignedWorkerIds: [worker.id],
    });

    await expect(
      localSurveyRepository.submitResponse("tenant-a", {
        surveyId: survey.id,
        answers: {},
      })
    ).rejects.toThrow(/Required question/);

    const resp = await localSurveyRepository.submitResponse("tenant-a", {
      surveyId: survey.id,
      workerId: worker.id,
      answers: { q1: "Yes" },
    });
    expect(resp.answers.q1).toBe("Yes");
  });

  it("exports/restores tenant-scoped backups and processes offline sync queue", async () => {
    await localVoterRepository.create("tenant-a", makeVoterInput());
    const bundle = await exportTenantBackupBundle("tenant-a");
    expect(bundle.voters).toHaveLength(1);

    const db = getLocalDb();
    await db.voters.clear();

    const restored = await restoreTenantBackupBundle("tenant-a", bundle);
    expect(restored.voters).toBe(1);

    const syncResult = await processTenantSyncQueue("tenant-a", async (item) => {
      if (item.operation === "create") {
        return { status: "synced" };
      }
      return { status: "conflict", reason: "Simulated mismatch" };
    });
    expect(syncResult.synced).toBeGreaterThanOrEqual(1);
    expect(syncResult.failed).toBe(0);
  });

  it("allows only Super Admin to provision clients and reset client passwords", async () => {
    const superAdminSession: SessionPayload = {
      userId: "sa-1",
      email: "owner@civicledger.local",
      displayName: "Owner",
      role: "super_admin",
      tenantId: null,
      tenantName: null,
      subscriptionStatus: null,
      issuedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      mode: "local_adapter",
    };

    const created = await localClientRepository.createClientWithSubscription(
      {
        name: "Client Contact",
        organizationName: "Ward Ops",
        email: "ward@ops.org",
        phone: "9876543210",
        temporaryPassword: "InitialPass88",
        planName: "Standard",
        durationMonths: 12,
        startDate: "2026-12-01",
        expiresAt: "2027-12-01",
        activateImmediately: true,
        cashAmountInr: 12000,
      },
      superAdminSession
    );

    const db = getLocalDb();
    const userBefore = await db.users.where("email").equals("ward@ops.org").first();
    expect(userBefore).toBeDefined();
    expect(
      await verifyPassword(
        "InitialPass88",
        userBefore!.passwordHash,
        userBefore!.passwordSalt
      )
    ).toBe(true);

    await localClientRepository.resetClientPassword(
      created.client.id,
      "UpdatedPass99",
      superAdminSession
    );

    const userAfter = await db.users.where("email").equals("ward@ops.org").first();
    expect(
      await verifyPassword(
        "UpdatedPass99",
        userAfter!.passwordHash,
        userAfter!.passwordSalt
      )
    ).toBe(true);

    const clientActor: SessionPayload = {
      ...superAdminSession,
      role: "client_admin",
      tenantId: created.client.id,
      subscriptionStatus: "active",
    };
    await expect(
      localClientRepository.resetClientPassword(
        created.client.id,
        "HackPass123",
        clientActor
      )
    ).rejects.toThrow(/Only Super Admin/);
  });

  it("supports household grouping, list renaming, worker deletion, and self password change", async () => {
    await localVoterRepository.create(
      "tenant-a",
      makeVoterInput({ voterName: "Member One", houseNumber: "14A", serialNumber: "1" })
    );
    await localVoterRepository.create(
      "tenant-a",
      makeVoterInput({
        voterName: "Member Two",
        epicId: "UP1234568",
        houseNumber: "14a",
        serialNumber: "2",
      })
    );
    const household = await localVoterRepository.listHouseholdMembers(
      "tenant-a",
      "101",
      "14A"
    );
    expect(household).toHaveLength(2);

    const list = await localBoothRepository.createVoterList("tenant-a", {
      name: "Old Name",
    });
    const renamed = await localBoothRepository.renameVoterList(
      "tenant-a",
      list.id,
      "New Name"
    );
    expect(renamed.name).toBe("New Name");

    const worker = await localWorkerRepository.createWithLoginAccount(
      "tenant-a",
      {
        name: "Temp Worker",
        email: "temp@tenant.org",
        role: "field_worker",
        assignedArea: "Ward 2",
        assignedBoothNumbers: ["101"],
        status: "active",
      },
      "TempPass88"
    );
    const db = getLocalDb();
    const workerUser = await db.users.where("email").equals("temp@tenant.org").first();
    expect(workerUser).toBeDefined();

    await localAuthRepository.changeOwnPassword(
      workerUser!.id,
      "TempPass88",
      "NewTempPass99"
    );
    const updatedUser = await db.users.get(workerUser!.id);
    expect(
      await verifyPassword(
        "NewTempPass99",
        updatedUser!.passwordHash,
        updatedUser!.passwordSalt
      )
    ).toBe(true);

    await localWorkerRepository.deleteWorker("tenant-a", worker.id);
    expect(await db.workers.get(worker.id)).toBeUndefined();
    expect(await db.users.get(workerUser!.id)).toBeUndefined();
  });

  it("manages tenant-isolated Contacts Directory records (create, update, list, delete)", async () => {
    const c1 = await localContactRepository.create("tenant-a", {
      fullName: "Meena Gupta",
      phone: "9876543210",
      whatsappNumber: "",
      address: "18B Main Market",
      village: "Alambagh",
      boothNumber: "101",
      category: "key_contact",
      notes: "Ward point of contact",
    });
    await localContactRepository.create("tenant-b", {
      fullName: "Other Tenant Contact",
      phone: "9111111111",
      address: "Other Ward",
      village: "Other",
      boothNumber: "202",
      category: "resident",
    });

    const listA = await localContactRepository.listByTenant("tenant-a");
    expect(listA).toHaveLength(1);
    expect(listA[0].whatsappNumber).toBe("9876543210");

    const updated = await localContactRepository.update("tenant-a", c1.id, {
      notes: "Confirmed booth desk helper",
    });
    expect(updated.notes).toBe("Confirmed booth desk helper");

    await expect(
      localContactRepository.update("tenant-b", c1.id, { notes: "Hack" })
    ).rejects.toThrow(/not found/);

    await localContactRepository.delete("tenant-a", c1.id);
    expect(await localContactRepository.listByTenant("tenant-a")).toHaveLength(0);
  });

  it("manages tenant-isolated Worker Tasks with worker ownership enforcement", async () => {
    const task = await localTaskRepository.create(
      "tenant-a",
      {
        assignedWorkerId: "w-1",
        assignedWorkerName: "Asha Worker",
        assignedWorkerEmail: "Asha.Worker@ward12.org",
        title: "Distribute voter slips Booth 101",
        taskType: "slip_distribution",
        priority: "high",
        status: "pending",
        assignedBoothNumber: "101",
        targetCount: 40,
      },
      {
        userId: "admin-1",
        displayName: "Ward Admin",
      }
    );

    expect(task.assignedWorkerEmail).toBe("asha.worker@ward12.org");
    expect(task.status).toBe("pending");

    expect(
      await localTaskRepository.listByTenant("tenant-a", "asha.worker@ward12.org")
    ).toHaveLength(1);
    expect(
      await localTaskRepository.listByTenant("tenant-a", "other@ward12.org")
    ).toHaveLength(0);
    expect(await localTaskRepository.listByTenant("tenant-b")).toHaveLength(0);

    await expect(
      localTaskRepository.updateWorkerProgress(
        "tenant-a",
        task.id,
        { status: "in_progress", completedCount: 5 },
        "other@ward12.org"
      )
    ).rejects.toThrow(/tasks assigned to your account/i);

    const progressed = await localTaskRepository.updateWorkerProgress(
      "tenant-a",
      task.id,
      {
        status: "completed",
        completedCount: 40,
        workerNotes: "All slips distributed in Ward 12.",
      },
      "asha.worker@ward12.org"
    );
    expect(progressed.status).toBe("completed");
    expect(progressed.completedCount).toBe(40);
    expect(progressed.workerNotes).toContain("Ward 12");

    await localTaskRepository.delete("tenant-a", task.id);
    expect(await localTaskRepository.listByTenant("tenant-a")).toHaveLength(0);
  });

  it("manages granular worker permissions, Panna assignments, and Grievances lifecycle", async () => {
    const worker = await localWorkerRepository.createWithLoginAccount(
      "tenant-a",
      {
        name: "Booth Runner",
        email: "runner@ward12.org",
        role: "field_worker",
        assignedArea: "Ward 12",
        assignedBoothNumbers: ["101"],
        permissions: ["view_voters", "polling_war_room"],
        status: "active",
      },
      "RunnerPass12"
    );
    expect(worker.permissions).toEqual(["view_voters", "polling_war_room"]);

    const db = getLocalDb();
    const userRow = await db.users.where("email").equals("runner@ward12.org").first();
    expect(userRow?.permissions).toEqual(["view_voters", "polling_war_room"]);

    const updatedWorker = await localWorkerRepository.update("tenant-a", worker.id, {
      permissions: ["view_voters", "panna_doorstep", "grievances"],
    });
    expect(updatedWorker.permissions).toEqual([
      "view_voters",
      "panna_doorstep",
      "grievances",
    ]);

    const pannaBatches = await localPannaRepository.createMany("tenant-a", [
      {
        boothNumber: "101",
        pannaName: "Panna 1 (S.No 1-30)",
        serialFrom: 1,
        serialTo: 30,
        assignedWorkerId: worker.id,
        assignedWorkerName: worker.name,
        assignedWorkerEmail: worker.email,
      },
    ]);
    expect(pannaBatches).toHaveLength(1);

    await expect(
      localPannaRepository.toggleHouseVisited(
        "tenant-a",
        pannaBatches[0]!.id,
        "101::14a",
        true,
        "other@ward12.org"
      )
    ).rejects.toThrow(/Panna batches assigned/i);

    const visited = await localPannaRepository.toggleHouseVisited(
      "tenant-a",
      pannaBatches[0]!.id,
      "101::14a",
      true,
      "runner@ward12.org"
    );
    expect(visited.visitedHouseKeys).toEqual(["101::14a"]);

    const grievance = await localGrievanceRepository.create(
      "tenant-a",
      {
        citizenName: "Ramlal",
        citizenPhone: "9876543210",
        boothNumber: "101",
        village: "Alambagh",
        category: "water",
        title: "Handpump repair needed",
        description: "Primary school gate handpump handle broken.",
        priority: "high",
      },
      { userId: worker.id, displayName: worker.name }
    );
    expect(grievance.status).toBe("logged");

    const resolved = await localGrievanceRepository.updateStatus(
      "tenant-a",
      grievance.id,
      { status: "resolved", resolutionNotes: "Replaced piston rod." }
    );
    expect(resolved.status).toBe("resolved");
    expect(resolved.resolvedAt).toBeDefined();
  });
});
