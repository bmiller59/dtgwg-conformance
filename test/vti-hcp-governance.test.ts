// SPDX-License-Identifier: Apache-2.0
// The HCP row's harness actors for the governance tasks (docs/45): each document an actor builds for a scenario step verifies with the suite's own proof code, addresses the provider, carries
// exactly the members the scenario names (and the token where it presents one), and validates against the vendored payload schema of its task. The actors never decide. Not a statement about a platform.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HcpOracle } from "../src/adapters/reference/hcp-reference.ts";
import { BEHAVIOURAL_KINDS, HcpActor } from "../src/adapters/vti-hcp/adapter.ts";
import { GOVERNANCE_TASKS, SEEDS, signerFor } from "../src/adapters/vti-hcp/documents.ts";
import { verifyDocumentProof } from "../src/crypto/proof.ts";
import { hcpTaskFor } from "../src/hcp/catalog.ts";
import { payloadErrors } from "../src/hcp/validate.ts";

const D = "urn:uuid:5f0e4c1a-8b2d-4e6f-9a3c-7d1b2e4f6aff";
const GENERAL = { contextId: "general", prefixes: [], defaultCategory: "general_preferences" };
const CASES: Array<{ kind: string; args: Record<string, unknown>; members: string[] }> = [
  { kind: "directives-set", args: { payload: { action: "share", effect: "deny", text: "Never." } }, members: ["action", "effect", "text"] },
  { kind: "directives-set", args: { payload: { action: "share", effect: "deny", text: "Never.", categories: ["preferences"] }, token: "t" }, members: ["accessToken", "action", "categories", "effect", "text"] },
  { kind: "directives-list", args: {}, members: [] }, { kind: "directives-remove", args: { payload: { directiveId: D } }, members: ["directiveId"] },
  { kind: "rules-set", args: { payload: { operators: ["ads.example"], categories: ["health_context"] } }, members: ["categories", "operators"] },
  { kind: "rules-list", args: {}, members: [] }, { kind: "rules-remove", args: { payload: { ruleId: D } }, members: ["ruleId"] },
  { kind: "context-sources-get", args: {}, members: [] }, { kind: "context-sources-set", args: { payload: { sources: [GENERAL] } }, members: ["sources"] },
  { kind: "management-client-get", args: {}, members: [] }, { kind: "management-client-set", args: { payload: { action: "add", did: "did:key:z6MkExample" } }, members: ["action", "did"] },
  { kind: "delegations-list", args: { payload: { status: "ended" } }, members: ["status"] }, { kind: "delegations-end", args: { payload: { delegationId: D } }, members: ["delegationId"] },
];

describe("the HCP row: the governance documents of the harness actors (docs/45)", () => {
  it("both actors offer every governance kind, and the kinds are the ones the table builds", async () => {
    const oracle = new HcpOracle();
    for (const role of ["client", "manager"] as const) {
      const caps = await new HcpActor(role, oracle.ctl, "test", 0, 1).capabilities();
      for (const k of Object.keys(GOVERNANCE_TASKS)) { assert.ok(caps.initiates!.includes(k), `${role} ${k}`); assert.ok((BEHAVIOURAL_KINDS as readonly string[]).includes(k)); }
    }
    assert.deepEqual(new Set(CASES.map((c) => c.kind)), new Set(Object.keys(GOVERNANCE_TASKS)));
  });
  for (const c of CASES) {
    it(`${c.kind} ${JSON.stringify(c.args).slice(0, 60)}: a proof that verifies, the provider as recipient, only the named members, valid against the payload schema`, async () => {
      const oracle = new HcpOracle();
      const actor = new HcpActor("manager", oracle.ctl, "test", 0, 1);
      const doc = JSON.parse((await actor.initiate({ by: "K", to: oracle.did, kind: c.kind, capture: "x", args: c.args } as never)).documents[0]!) as Record<string, any>;
      const type = `https://trusttasks.org/spec/${GOVERNANCE_TASKS[c.kind]}/0.1`;
      assert.equal(doc.type, type);
      assert.equal(doc.recipient, oracle.did);
      const signer = signerFor(SEEDS.manager, doc.issuer, doc.proof.verificationMethod);
      assert.equal(verifyDocumentProof(doc, { nowMs: Date.now(), resolve: (vm) => (vm === signer.verificationMethod ? { publicKey: signer.publicKey, purposes: ["authentication", "assertionMethod"] } : null) }).valid, true);
      assert.deepEqual(Object.keys(doc.payload).sort(), c.members);
      assert.deepEqual(payloadErrors(hcpTaskFor(type)!, "request", doc.payload), []);
    });
  }
});
