// SPDX-License-Identifier: Apache-2.0
// The HCP row's harness actors for the audit and summary tasks, discovery and a versioned grants/list (docs/44): each document an actor builds for a scenario step verifies with the suite's
// own proof code, addresses the provider, carries only the members the scenario names, and (where the scenario means it to be valid) validates against the vendored payload schema of its task.
// The actors never decide, so a scenario can tell a Context Client to build a Management Client's task. Not a statement about a platform.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HcpOracle } from "../src/adapters/reference/hcp-reference.ts";
import { BEHAVIOURAL_KINDS, HcpActor } from "../src/adapters/vti-hcp/adapter.ts";
import { SEEDS, signerFor } from "../src/adapters/vti-hcp/documents.ts";
import { verifyDocumentProof } from "../src/crypto/proof.ts";
import { hcpTaskFor } from "../src/hcp/catalog.ts";
import { payloadErrors } from "../src/hcp/validate.ts";

const CASES: Array<{ kind: string; args: Record<string, unknown>; type: string; valid: boolean; members?: string[] }> = [
  { kind: "audit-read", args: {}, type: "hcp/audit/read/0.1", valid: true, members: [] },
  { kind: "audit-read", args: { token: "t", client: "c", category: "preferences", eventType: "context.read", from: "2026-01-01T00:00:00Z", to: "2026-02-01T00:00:00Z", cursor: "k", limit: 2 }, type: "hcp/audit/read/0.1", valid: true },
  { kind: "audit-read", args: { version: "0.2", limit: 1 }, type: "hcp/audit/read/0.2", valid: true, members: ["limit"] },
  { kind: "disclosures-summary", args: { client: "c", category: "preferences", from: "2026-01-01T00:00:00Z", eventType: "context.read" }, type: "hcp/disclosures/summary/0.2", valid: true, members: ["category", "client", "from"] },
  { kind: "disclosures-summary", args: { version: "0.1", token: "t" }, type: "hcp/disclosures/summary/0.1", valid: true, members: ["accessToken"] },
  { kind: "disclosures-summary", args: { version: "0.3" }, type: "hcp/disclosures/summary/0.3", valid: true, members: [] },
  { kind: "grants-list", args: { version: "0.2", status: "revoked" }, type: "hcp/grants/list/0.2", valid: true, members: ["status"] },
  { kind: "grants-list", args: { token: "t" }, type: "hcp/grants/list/0.1", valid: true, members: ["accessToken"] },
];

describe("the HCP row: the audit, summary and discovery documents of the harness actors (docs/44)", () => {
  it("both actors offer the tranche 3 kinds", async () => {
    const oracle = new HcpOracle();
    for (const role of ["client", "manager"] as const) {
      const caps = await new HcpActor(role, oracle.ctl, "test", 0, 1).capabilities();
      for (const k of ["audit-read", "disclosures-summary", "discovery"]) { assert.ok(caps.initiates!.includes(k), `${role} ${k}`); assert.ok((BEHAVIOURAL_KINDS as readonly string[]).includes(k)); }
    }
  });
  for (const c of CASES) {
    it(`${c.kind} ${JSON.stringify(c.args).slice(0, 70)}: a proof that verifies, the provider as recipient, only the named members`, async () => {
      const oracle = new HcpOracle();
      const actor = new HcpActor("manager", oracle.ctl, "test", 0, 1);
      const r = await actor.initiate({ by: "K", to: oracle.did, kind: c.kind, capture: "x", args: c.args } as never);
      const doc = JSON.parse(r.documents[0]!) as Record<string, any>;
      assert.equal(doc.type, `https://trusttasks.org/spec/${c.type}`);
      assert.equal(doc.recipient, oracle.did);
      const signer = signerFor(SEEDS.manager, doc.issuer, doc.proof.verificationMethod);
      assert.equal(verifyDocumentProof(doc, { nowMs: Date.now(), resolve: (vm) => (vm === signer.verificationMethod ? { publicKey: signer.publicKey, purposes: ["authentication", "assertionMethod"] } : null) }).valid, true);
      if (c.members !== undefined) assert.deepEqual(Object.keys(doc.payload).sort(), [...c.members].sort());
      const task = hcpTaskFor(`https://trusttasks.org/spec/${c.type}`);
      if (task !== undefined) assert.deepEqual(payloadErrors(task, "request", doc.payload), []);
    });
  }
  it("a discovery request names the slug globs it narrows to, or none", async () => {
    const oracle = new HcpOracle(); const actor = new HcpActor("client", oracle.ctl, "test", 0, 1);
    const doc = async (args: Record<string, unknown>) => JSON.parse((await actor.initiate({ by: "C", to: oracle.did, kind: "discovery", capture: "x", args } as never)).documents[0]!) as any;
    assert.equal((await doc({ patterns: ["hcp/*"] })).type, "https://trusttasks.org/spec/trust-task-discovery/0.4");
    assert.deepEqual((await doc({ patterns: ["hcp/*"] })).payload, { patterns: ["hcp/*"] });
    assert.deepEqual((await doc({})).payload, {});
  });
});
