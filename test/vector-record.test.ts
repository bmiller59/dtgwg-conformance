// SPDX-License-Identifier: Apache-2.0
// The vector record fields (docs/38-vector-record.md): required enumerated fields, optional ones, the reserved whose_outcome, and the defaults.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyRecord, recordErrors, withScenarioRecord } from "../src/vectors/record.ts";

const ok = { unit: "operation", mode: "unassigned", reach: "unassigned", claim_ceiling: "implemented" };

describe("vector record", () => {
  it("accepts the defaults and the optional fields", () => {
    assert.deepEqual(recordErrors({ ...ok, marker: "negotiable", human_evidence_note: "n", surfaced_result: { check_state: "checked-failed" } }, "$"), []);
  });
  it("tolerates a check state it does not know", () => {
    assert.deepEqual(recordErrors({ ...ok, surfaced_result: { check_state: "something-new" } }, "$"), []);
  });
  it("requires each enumerated field and rejects unknown values", () => {
    for (const k of Object.keys(ok)) assert.ok(recordErrors({ ...ok, [k]: undefined }, "$").some((e) => e.includes(`.${k}:`)), k);
    assert.ok(recordErrors({ ...ok, reach: "world" }, "$").length > 0);
    assert.ok(recordErrors({ ...ok, mode: "federate" }, "$").length > 0);
  });
  it("rejects the reserved whose_outcome", () => {
    assert.ok(recordErrors({ ...ok, whose_outcome: "x" }, "$").some((e) => e.includes("whose_outcome")));
  });
  it("fills defaults and keeps assigned values", () => {
    const f = { vectors: [{ id: "A-001" }, { id: "A-002", mode: "move", reach: "pair" }] };
    applyRecord([f]);
    assert.deepEqual(f.vectors.map((v) => recordErrors(v as never, "$")), [[], []]);
    assert.equal((f.vectors[1] as { mode: string }).mode, "move");
    assert.equal((f.vectors[0] as { mode: string }).mode, "unassigned");
  });
  it("scenarios default to the exchange unit", () => {
    assert.equal((withScenarioRecord({ scenarios: [{ id: "FC-X-001" }] }).scenarios[0] as unknown as { unit: string }).unit, "exchange");
  });
});
