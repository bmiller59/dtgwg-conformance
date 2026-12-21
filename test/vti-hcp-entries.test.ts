// SPDX-License-Identifier: Apache-2.0
// The HCP row's harness actors for the entries/* tasks (docs/43): each document an actor builds for a scenario step verifies with the suite's own proof code, addresses the provider,
// carries only the members the scenario names, and (where the scenario means it to be valid) validates against the vendored payload schema of its task. The actors never decide, so a
// scenario can tell a Context Client to build a Management Client's task. Not a statement about a platform.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HcpOracle } from "../src/adapters/reference/hcp-reference.ts";
import { BEHAVIOURAL_KINDS, HcpActor } from "../src/adapters/vti-hcp/adapter.ts";
import { SEEDS, signerFor } from "../src/adapters/vti-hcp/documents.ts";
import { verifyDocumentProof } from "../src/crypto/proof.ts";
import { hcpTaskFor } from "../src/hcp/catalog.ts";
import { payloadErrors } from "../src/hcp/validate.ts";

const ENTRY_ID = "urn:uuid:7d4e2a91-5b3c-4f6a-8e1d-9c0b2a3f4e65";
const CASES: Array<{ kind: string; args: Record<string, unknown>; type: string; valid: boolean }> = [
  { kind: "entries-get", args: { token: "t", ref: "hcp-ref-1" }, type: "hcp/entries/get/0.3", valid: true },
  { kind: "entries-get", args: { entryId: ENTRY_ID }, type: "hcp/entries/get/0.3", valid: true },
  { kind: "entries-get", args: { version: "0.2", entryId: ENTRY_ID }, type: "hcp/entries/get/0.2", valid: true },
  { kind: "entries-get", args: { version: "0.1", token: "t", ref: "r" }, type: "hcp/entries/get/0.1", valid: true },
  { kind: "entries-revise", args: { entryId: ENTRY_ID, expectedVersion: 2, value: "v", language: "en" }, type: "hcp/entries/revise/0.3", valid: true },
  { kind: "entries-revise", args: { entryId: ENTRY_ID, omitPurpose: true }, type: "hcp/entries/revise/0.3", valid: false },
  { kind: "entries-revise", args: { version: "0.2", entryId: ENTRY_ID }, type: "hcp/entries/revise/0.2", valid: true },
  { kind: "entries-withdraw", args: { token: "t", ref: "r" }, type: "hcp/entries/withdraw/0.3", valid: true },
  { kind: "entries-withdraw", args: { entryId: ENTRY_ID, omitPurpose: true }, type: "hcp/entries/withdraw/0.3", valid: false },
  { kind: "entries-confirm", args: { entryId: ENTRY_ID, disposition: "rejected", expectedVersion: 3 }, type: "hcp/entries/confirm/0.1", valid: true },
  { kind: "entries-hard-delete", args: { entryId: ENTRY_ID }, type: "hcp/entries/hard-delete/0.1", valid: true },
  { kind: "entries-restrict-purposes", args: { entryId: ENTRY_ID, permittedPurposes: null }, type: "hcp/entries/restrict-purposes/0.1", valid: true },
  { kind: "entries-restrict-purposes", args: { entryId: ENTRY_ID, permittedPurposes: [] }, type: "hcp/entries/restrict-purposes/0.1", valid: true },
  { kind: "entries-set-categories", args: { entryId: ENTRY_ID, categories: ["work_context"] }, type: "hcp/entries/set-categories/0.1", valid: true },
  { kind: "entries-create", args: { language: "en", confidence: "high" }, type: "hcp/entries/create/0.1", valid: true },
  { kind: "entries-query", args: { token: "t", maxEntries: 2, categories: ["preferences"] }, type: "hcp/entries/query/0.1", valid: true },
];

describe("the HCP row: the entries/* documents of the harness actors (docs/43)", () => {
  it("both actors offer every entries/* kind", async () => {
    const oracle = new HcpOracle();
    for (const role of ["client", "manager"] as const) {
      const caps = await new HcpActor(role, oracle.ctl, "test", 0, 1).capabilities();
      for (const k of ["entries-get", "entries-revise", "entries-withdraw", "entries-confirm", "entries-hard-delete", "entries-restrict-purposes", "entries-set-categories"]) { assert.ok(caps.initiates!.includes(k), `${role} ${k}`); assert.ok((BEHAVIOURAL_KINDS as readonly string[]).includes(k)); }
    }
  });
  for (const c of CASES) {
    it(`${c.kind} ${JSON.stringify(c.args).slice(0, 70)}: a proof that verifies, the provider as recipient, ${c.valid ? "a payload that validates" : "a payload the schema refuses"}`, async () => {
      const oracle = new HcpOracle();
      const actor = new HcpActor("manager", oracle.ctl, "test", 0, 1);
      const r = await actor.initiate({ by: "K", to: oracle.did, kind: c.kind, capture: "x", args: c.args } as never);
      const doc = JSON.parse(r.documents[0]!) as Record<string, any>;
      assert.equal(doc.type, `https://trusttasks.org/spec/${c.type}`);
      assert.equal(doc.recipient, oracle.did);
      const signer = signerFor(SEEDS.manager, doc.issuer, doc.proof.verificationMethod);
      assert.equal(verifyDocumentProof(doc, { nowMs: Date.now(), resolve: (vm) => (vm === signer.verificationMethod ? { publicKey: signer.publicKey, purposes: ["authentication", "assertionMethod"] } : null) }).valid, true);
      const errs = payloadErrors(hcpTaskFor(`https://trusttasks.org/spec/${c.type}`)!, "request", doc.payload);
      assert.equal(errs.length === 0, c.valid, errs.join("; "));
    });
  }
  it("the actor puts only what the scenario names in the document: no ref and no entryId means neither, both means both", async () => {
    const oracle = new HcpOracle(); const actor = new HcpActor("manager", oracle.ctl, "test", 0, 1);
    const p = async (args: Record<string, unknown>) => (JSON.parse((await actor.initiate({ by: "K", to: oracle.did, kind: "entries-get", capture: "x", args } as never)).documents[0]!) as any).payload;
    assert.deepEqual(Object.keys(await p({})), []);
    assert.deepEqual(Object.keys(await p({ entryId: ENTRY_ID, ref: "r" })).sort(), ["entryId", "ref"]);
  });
});
