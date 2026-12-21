// A coloured label for a run or approval status.

const TONE: Record<string, string> = {
  success: "ok",
  approved: "ok",
  completed: "ok",
  "no-changes": "",
  pending: "info",
  queued: "info",
  expired: "",
  failed: "bad",
  rejected: "bad",
  "gate-violation": "bad",
  invalid: "bad",
  "push-failed": "warn",
  "pushed-no-pr": "warn",
  "skipped-budget": "warn",
};

export function StatusBadge({ status }: { status: string }) {
  return <span className={`badge ${TONE[status] ?? ""}`}>{status.replace(/-/g, " ")}</span>;
}
