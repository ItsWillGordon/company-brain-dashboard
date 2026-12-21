// Checks what the runner sends to POST /api/ingest before any of it is stored.
// A valid signature says who sent it. It says nothing about the shape.

import { parseGraphDoc } from "./graph.ts";
import { safeHttpsUrl } from "./guards.ts";
import { APPROVAL_TYPES, RUN_STATUSES } from "./types.ts";
import type { ApprovalType, IngestPayload, RunStatus } from "./types.ts";

/** Largest request body the endpoint reads, in bytes. */
export const MAX_BODY_BYTES = 2 * 1024 * 1024;

/**
 * Reads a request body as text, counting bytes as they arrive. Returns null as
 * soon as the limit is passed, without reading the rest.
 */
export async function readLimited(stream: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<string | null> {
  if (!stream) return "";
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export type IngestParse = { ok: true; payload: IngestPayload } | { ok: false; error: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function requiredText(v: unknown, max: number): string | null {
  return typeof v === "string" && v.trim() !== "" && v.length <= max ? v : null;
}

function optionalText(v: unknown, max: number): string | null {
  return typeof v === "string" && v !== "" ? v.slice(0, max) : null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

export function parseIngestPayload(input: unknown): IngestParse {
  if (!isRecord(input)) return { ok: false, error: "payload must be an object" };

  switch (input["kind"]) {
    case "graph.update": {
      const parsed = parseGraphDoc(input["graph"]);
      if (!parsed.ok) return { ok: false, error: `graph: ${parsed.error}` };
      return { ok: true, payload: { kind: "graph.update", graph: parsed.graph } };
    }

    case "run.finish": {
      const run = input["run"];
      if (!isRecord(run)) return { ok: false, error: "run must be an object" };
      const runId = requiredText(run["run_id"], 100);
      const job = requiredText(run["job"], 100);
      const date = requiredText(run["date"], 10);
      const start = requiredText(run["start"], 40);
      const status = run["status"];
      if (!runId || !job) return { ok: false, error: "run needs run_id and job" };
      if (!date || !ISO_DATE.test(date)) return { ok: false, error: "run.date must be YYYY-MM-DD" };
      if (!start || !ISO_TIME.test(start)) return { ok: false, error: "run.start must be an ISO time in UTC" };
      if (typeof status !== "string" || !(RUN_STATUSES as readonly string[]).includes(status)) {
        return { ok: false, error: "run.status is not a known status" };
      }
      const end = optionalText(run["end"], 40);
      if (end !== null && !ISO_TIME.test(end)) return { ok: false, error: "run.end must be an ISO time in UTC" };
      const maxTurns = run["max_turns"];
      return {
        ok: true,
        payload: {
          kind: "run.finish",
          run: {
            run_id: runId,
            job,
            date,
            start,
            end,
            model: optionalText(run["model"], 60),
            max_turns: typeof maxTurns === "number" && Number.isInteger(maxTurns) && maxTurns >= 0 ? maxTurns : 0,
            branch: optionalText(run["branch"], 200),
            pr_url: safeHttpsUrl(run["pr_url"]),
            status: status as RunStatus,
            error: optionalText(run["error"], 200),
          },
        },
      };
    }

    case "approval.create": {
      const approval = input["approval"];
      if (!isRecord(approval)) return { ok: false, error: "approval must be an object" };
      const title = requiredText(approval["title"], 200);
      const type = approval["type"];
      if (!title) return { ok: false, error: "approval needs a title of 200 characters or fewer" };
      if (typeof type !== "string" || !(APPROVAL_TYPES as readonly string[]).includes(type)) {
        return { ok: false, error: "approval.type is not a known type" };
      }
      return {
        ok: true,
        payload: {
          kind: "approval.create",
          approval: {
            run_id: optionalText(approval["run_id"], 100),
            project: optionalText(approval["project"], 100),
            type: type as ApprovalType,
            title,
            deep_link: safeHttpsUrl(approval["deep_link"]),
          },
        },
      };
    }

    case "prune":
      return { ok: true, payload: { kind: "prune" } };

    default:
      return { ok: false, error: "unknown kind" };
  }
}
