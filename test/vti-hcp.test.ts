// SPDX-License-Identifier: Apache-2.0
// The HCP row (src/adapters/vti-hcp, docs/40): the two harness actors and the FC-HCP scenarios, run against the reference HCP provider (src/adapters/reference/hcp-reference.ts,
// the independent oracle of the provider role) in place of the Rust host. It shows that the scenarios are playable end to end, that the actors build documents that
// verify with the suite's own proof code, and that a provider with a deliberate defect ends the scenario that watches for it `failed`. The oracle's own rules and
// every mutant are tested in test/hcp-oracle.test.ts. No host binary is needed; the real row is run by hand (docs/40, section 4).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hcpFiles, playOracle } from "./hcp-play.ts";
import { ed25519Signer, seedOf } from "../src/crypto/didkey.ts";
import { verifyDocumentProof } from "../src/crypto/proof.ts";
import { SEEDS, T, buildDocument, signerFor } from "../src/adapters/vti-hcp/documents.ts";
import { createAdapter } from "../src/adapters/vti-hcp/index.ts";
import { makeAdapter } from "../src/runner/adapters.ts";

const MANAGER = ed25519Signer(seedOf(SEEDS.manager)).did;

const files = hcpFiles;

describe("the HCP row: the FC-HCP scenarios against the reference HCP provider", () => {
  it("there are six harness scenarios and three paired keyring ones (docs/41 section 5), each with the provider, the Context Client and the Management Client", () => {
    assert.deepEqual(files[0]!.scenarios.map((s) => s.id), ["FC-HCP-001", "FC-HCP-002", "FC-HCP-003", "FC-HCP-004", "FC-HCP-005", "FC-HCP-006", "FC-HCP-101", "FC-HCP-102", "FC-HCP-103"]);
    for (const s of files[0]!.scenarios) assert.deepEqual(Object.keys(s.participants), ["P", "C", "K"]);
  });
  it("every scenario ends as specified against the oracle: completed, or refused where the scenario names the refusal", async () => {
    const { run } = await playOracle();
    assert.deepEqual(run.results.map((r) => `${r.id} ${r.status}${r.reason === "" ? "" : ` ${r.reason}`}`), [
      "FC-HCP-001 completed", "FC-HCP-002 completed", "FC-HCP-003 completed", "FC-HCP-004 ended-as-specified", "FC-HCP-005 completed", "FC-HCP-006 ended-as-specified",
      // the paired scenarios need a Management Client whose documents are built by the product (`initiate.productDocuments`): the reference provider now serves hcp/grants/list (docs/42), so the Management Client's missing capability is the reason (docs/41 section 5)
      ...["101", "102", "103"].map((n) => `FC-HCP-${n} skipped K (verifiable-trust-infrastructure-hcp-management-client) does not offer optional:initiate.productDocuments`),
    ]);
    for (const r of run.results) assert.equal(r.countedAsConformance, false);
  });
  it("the documents the actors send carry a proof that verifies, are signed for the purpose the task needs and address the provider", async () => {
    const { oracle } = await playOracle([], ["FC-HCP-001"]);
    const sent = oracle.model.log.in;
    const VTA = oracle.did;
    const AGENT = String(sent[0]!.issuer);
    const kinds = sent.map((d) => `${String(d.type).split("/").slice(-3).join("/")}:${d.proof.proofPurpose}`);
    assert.deepEqual(kinds, ["grants/request/0.1:authentication", "task-consent/decision/0.2:assertionMethod", "grants/request/0.1:authentication"]);
    for (const d of sent) {
      assert.equal(d.recipient, VTA);
      const signer = d.issuer === AGENT ? signerFor(SEEDS.client, AGENT, `${AGENT}#key-0`) : ed25519Signer(seedOf(SEEDS.manager));
      assert.equal(d.proof.verificationMethod, signer.verificationMethod);
      const verdict = verifyDocumentProof(d, { nowMs: Date.now(), resolve: (vm) => (vm === signer.verificationMethod ? { publicKey: signer.publicKey, purposes: ["authentication", "assertionMethod"] } : null) });
      assert.equal(verdict.valid, true, verdict.detail);
    }
    assert.equal(sent[1]!.threadId === sent[0]!.threadId, false, "the decision is its own thread; it names the held thread through the consent request");
    assert.equal(sent[2]!.threadId, sent[0]!.threadId, "the resubmission keeps the held request's thread and has a fresh id");
    assert.notEqual(sent[2]!.id, sent[0]!.id);
  });
  it("a provider that keeps honouring a revoked token ends FC-HCP-004 failed", async () => {
    const { run } = await playOracle(["revokedTokenStillWorks"], ["FC-HCP-004"]);
    assert.equal(run.results[0]!.status, "failed");
  });
  it("a provider that sends no revocation notice ends FC-HCP-005 failed", async () => {
    const { run } = await playOracle(["noNotice"], ["FC-HCP-005"]);
    assert.equal(run.results[0]!.status, "failed");
  });
  it("the actors' identities are the host's: a did:key signer for the manager, the key-0 method for the agent", () => {
    const AGENT = "did:webvh:test:agent.example", VTA = "did:example:vta";
    assert.equal(signerFor(SEEDS.manager, MANAGER, "x").did, MANAGER);
    assert.equal(signerFor(SEEDS.client, AGENT, `${AGENT}#key-0`).verificationMethod, `${AGENT}#key-0`);
    const d = buildDocument(signerFor(SEEDS.client, AGENT, `${AGENT}#key-0`), { type: T.entriesQuery, recipient: VTA, payload: {} });
    assert.equal(d.threadId, d.id);
  });
});

describe("the HCP row: adapter specs and options", () => {
  it("module specs pass their options to createAdapter", async () => {
    assert.equal(typeof createAdapter, "function");
    await assert.rejects(() => makeAdapter("module:src/adapters/vti-hcp/index.ts?role=C"), /VTI_INPROCESS_BIN/);
  });
});
