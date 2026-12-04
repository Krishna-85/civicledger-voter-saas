import {
  extractSheetRowsFromBuffer,
  inferColumnMapping,
  mapRawRowsToVoters,
  type ImportDefaults,
} from "@/lib/import-export/parser";
import type { VoterInput } from "@/domain/schemas";

export interface WorkerParseRequest {
  type: "PARSE_FILE";
  buffer: ArrayBuffer;
  fileName: string;
  defaults: ImportDefaults;
  mappingOverrides?: Partial<Record<keyof VoterInput, string>>;
}

self.onmessage = (event: MessageEvent<WorkerParseRequest>) => {
  const msg = event.data;
  if (msg.type !== "PARSE_FILE") return;

  try {
    const { headers, rows } = extractSheetRowsFromBuffer(
      msg.buffer,
      msg.fileName
    );
    const inferred = inferColumnMapping(headers);
    const mapping = { ...inferred, ...(msg.mappingOverrides ?? {}) };

    const parsed = mapRawRowsToVoters(
      rows,
      mapping,
      msg.defaults,
      (processed, total) => {
        self.postMessage({ type: "PROGRESS", processed, total });
      }
    );

    self.postMessage({
      type: "DONE",
      headers,
      mapping,
      totalRows: rows.length,
      parsed,
    });
  } catch (error) {
    self.postMessage({
      type: "ERROR",
      error: error instanceof Error ? error.message : "Failed to parse file",
    });
  }
};
