import type { SyncQueueItem } from "@/domain/types";
import { getLocalDb } from "@/lib/db/dexie";

export interface SyncDispatchResult {
  itemId: string;
  outcome: "synced" | "conflict" | "failed";
  error?: string;
}

export type RemoteSyncHandler = (
  item: SyncQueueItem
) => Promise<{ status: "synced" } | { status: "conflict"; reason: string }>;

/**
 * Processes pending offline mutations in FIFO order.
 * Detects version/timestamp conflicts cleanly and preserves failed items for retry.
 */
export async function processTenantSyncQueue(
  tenantId: string,
  handler: RemoteSyncHandler
): Promise<{ synced: number; conflicts: number; failed: number }> {
  const db = getLocalDb();
  const pending = await db.syncQueue
    .where("[tenantId+status]")
    .equals([tenantId, "pending"])
    .sortBy("createdAt");

  let synced = 0;
  let conflicts = 0;
  let failed = 0;

  for (const item of pending) {
    const now = new Date().toISOString();
    await db.syncQueue.update(item.id, { status: "syncing", updatedAt: now });
    try {
      const res = await handler(item);
      if (res.status === "synced") {
        await db.syncQueue.delete(item.id);
        synced += 1;
      } else {
        await db.syncQueue.update(item.id, {
          status: "conflict",
          lastError: res.reason,
          updatedAt: new Date().toISOString(),
        });
        conflicts += 1;
      }
    } catch (error) {
      await db.syncQueue.update(item.id, {
        status: "failed",
        retryCount: item.retryCount + 1,
        lastError: error instanceof Error ? error.message : "Sync failed",
        updatedAt: new Date().toISOString(),
      });
      failed += 1;
    }
  }

  return { synced, conflicts, failed };
}
