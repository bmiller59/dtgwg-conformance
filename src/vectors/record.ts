// SPDX-License-Identifier: Apache-2.0
// The vector record fields of the discussion-35 record draft (docs/38-vector-record.md). The generators call `applyRecord` on every file they emit,
// after the other metadata passes: a field a vector already carries is kept, a missing one gets the default below. `mode` and `reach` are never
// guessed: until the owner assigns them per ceremony they are `unassigned`.

export const UNITS = ["operation", "exchange", "boundary"] as const;
export const MODES = ["move", "grant", "sync", "coordinate", "unassigned"] as const;
export const REACHES = ["pair", "community", "federation", "network", "unassigned"] as const;
export const CLAIM_CEILINGS = ["implemented", "demonstrated-one-pair", "needs-human-evidence"] as const;
/** The check states the suite knows today. Readers must tolerate others, so the validator accepts any non-empty string. */
export const KNOWN_CHECK_STATES = ["checked-failed", "could-not-check", "checks-disagree"] as const;

type J = Record<string, unknown>;

export interface RecordDefaults { unit: (typeof UNITS)[number]; mode: (typeof MODES)[number]; reach: (typeof REACHES)[number]; claim_ceiling: (typeof CLAIM_CEILINGS)[number] }

/** Single-document vectors are one validation operation; mode and reach are not derivable from a vector; the ceiling is what a fixture shows. */
export const VECTOR_DEFAULTS: RecordDefaults = { unit: "operation", mode: "unassigned", reach: "unassigned", claim_ceiling: "implemented" };

const fill = (v: unknown, d: RecordDefaults): J => {
  const o = v as J;
  return { ...o, unit: o.unit ?? d.unit, mode: o.mode ?? d.mode, reach: o.reach ?? d.reach, claim_ceiling: o.claim_ceiling ?? d.claim_ceiling };
};

/** Fill in the record fields on every vector of the files (in place), keeping any the vector already carries. */
export function applyRecord(files: { vectors: unknown[] }[], defaults: RecordDefaults = VECTOR_DEFAULTS): void {
  for (const f of files) f.vectors = f.vectors.map((v) => fill(v, defaults));
}

/** Ceremony scenarios are whole exchanges. */
export const SCENARIO_DEFAULTS: RecordDefaults = { ...VECTOR_DEFAULTS, unit: "exchange" };

/** A scenario file with the record fields filled in on every scenario (a copy). */
export function withScenarioRecord<F extends { scenarios: unknown[] }>(f: F): F {
  return { ...f, scenarios: f.scenarios.map((s) => fill(s, SCENARIO_DEFAULTS)) };
}

/** Problems with the record fields of one vector object, for the validators. `p` is the path prefix. */
export function recordErrors(v: J, p: string): string[] {
  const errs: string[] = [];
  const oneOf = (k: string, allowed: readonly string[]): void => {
    if (typeof v[k] !== "string" || !allowed.includes(v[k] as string)) errs.push(`${p}.${k}: one of ${allowed.join(", ")} required`);
  };
  oneOf("unit", UNITS);
  oneOf("mode", MODES);
  oneOf("reach", REACHES);
  oneOf("claim_ceiling", CLAIM_CEILINGS);
  if (v.marker !== undefined && (typeof v.marker !== "string" || v.marker === "")) errs.push(`${p}.marker: non-empty string when present`);
  if (v.human_evidence_note !== undefined && (typeof v.human_evidence_note !== "string" || v.human_evidence_note === "")) errs.push(`${p}.human_evidence_note: non-empty string when present`);
  if (v.surfaced_result !== undefined) {
    const s = v.surfaced_result as J | null;
    if (typeof s !== "object" || s === null || Array.isArray(s) || typeof s.check_state !== "string" || s.check_state === "") errs.push(`${p}.surfaced_result: object with a non-empty check_state required`);
  }
  if ("whose_outcome" in v) errs.push(`${p}.whose_outcome: reserved, not yet defined (docs/38-vector-record.md); do not use`);
  return errs;
}
