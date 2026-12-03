// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { ReferenceAdapter } from "../src/adapters/reference/reference.ts";
import { ed25519SignerAs, seedOf } from "../src/crypto/didkey.ts";
import { signDocument, verifyDocumentProof } from "../src/crypto/proof.ts";
import { makeActors, unreachableDid, withinMs } from "../src/runner/engine.ts";
import { runSuite } from "../src/runner/suite.ts";
import { loadSuite } from "../src/vectors/load.ts";
import type { Vector } from "../src/vectors/types.ts";
import { FIXTURES, ROOT, VECTORS } from "./helpers.ts";

const suite = loadSuite(VECTORS);
const run = (adapter: ReferenceAdapter, salt?: string) => runSuite({ adapter, suite, tier: 1, exceptions: [], today: "2026-12-02", fixtureRoot: FIXTURES, ...(salt === undefined ? {} : { salt }) });
const prf = (id: string): Vector => suite.files.flatMap((f) => f.file.vectors).find((v) => v.id === id)!;
const status = (r: Awaited<ReturnType<typeof run>>, id: string) => r.results.find((x) => x.id === id)?.status;

describe("the unreachable-signer actor U", () => {
  it("names a did:web on an .invalid host that changes with the run salt", () => {
    const a = makeActors("salt-one").U!;
    assert.match(a.vid, /^did:web:unreachable-[0-9a-f]{12}\.invalid$/);
    assert.equal(a.signer.verificationMethod, `${a.vid}#key-1`);
    assert.equal(makeActors("salt-one").U!.vid, a.vid);
    assert.notEqual(makeActors("salt-two").U!.vid, a.vid);
    assert.equal(unreachableDid("salt-one"), a.vid);
    assert.equal(makeActors().U!.vid, unreachableDid(""));
  });
  it("signs genuinely: the proof verifies against the key it was made with, and only when that key is supplied", () => {
    const u = makeActors("s").U!;
    const doc = signDocument({ id: "urn:uuid:11111111-1111-4111-8111-111111111111", type: "https://example.test/t/0.1", issuer: u.vid, recipient: "did:key:zX", issuedAt: "2026-12-02T10:00:00Z", payload: {} }, u.signer, { created: Date.parse("2026-12-02T10:00:00Z") });
    assert.equal(doc.proof.verificationMethod, `${u.vid}#key-1`);
    const resolve = (vm: string) => (vm === u.signer.verificationMethod ? { publicKey: u.signer.publicKey, purposes: ["authentication"] } : null);
    assert.equal(verifyDocumentProof(doc, { nowMs: Date.parse("2026-12-02T10:00:30Z"), resolve: resolve as never }).valid, true);
    assert.equal(verifyDocumentProof(doc, { nowMs: Date.parse("2026-12-02T10:00:30Z") }).valid, false);
  });
  it("ed25519SignerAs keeps the key of the seed under another identifier", () => {
    const s = ed25519SignerAs(seedOf(7), "did:web:x.invalid", "k");
    assert.equal(s.did, "did:web:x.invalid");
    assert.equal(s.verificationMethod, "did:web:x.invalid#k");
    assert.equal(s.sign(new Uint8Array([1])).length, 64);
  });
  it("withinMs fails a send that does not return in time, and passes one that does", async () => {
    await assert.rejects(withinMs(new Promise(() => {}), 10), /no answer within 10 ms \(inconclusive, not a pass\)/);
    assert.equal(await withinMs(Promise.resolve(5), 1000), 5);
  });
});

describe("PRF-109 (could not check) and PRF-110 (checked and failed)", () => {
  it("carry the record fields and a bounded wait, and the vector file holds no run-specific host", () => {
    const a = prf("PRF-109"), b = prf("PRF-110");
    assert.equal(a.expected_result, "indeterminate");
    assert.deepEqual(a.surfaced_result, { check_state: "could-not-check" });
    assert.equal(b.expected_result, "unassigned");
    assert.deepEqual(b.surfaced_result, { check_state: "checked-failed" });
    for (const v of [a, b]) {
      assert.equal(v.mode, "unassigned");
      assert.equal(v.reach, "unassigned");
      assert.equal(v.claim_ceiling, "implemented");
      assert.match(v.human_evidence_note!, /could-not-check versus checked-and-failed/);
    }
    assert.equal(a.steps[0]!.send!.timeoutMs, 30000);
    const text = readFileSync(join(ROOT, "vectors/framework/prf.json"), "utf8");
    assert.ok(!/unreachable-[0-9a-f]{12}/.test(text));
    assert.equal(a.steps[0]!.send!.params!.issuer, "$U");
  });
  it("the reference oracle passes both, under any run salt", async () => {
    for (const salt of [undefined, "", "another-salt"]) {
      const r = await run(new ReferenceAdapter(), salt);
      assert.equal(status(r, "PRF-109"), "PASS", `salt ${String(salt)}`);
      assert.equal(status(r, "PRF-110"), "PASS", `salt ${String(salt)}`);
    }
  });
  it("the mutants that collapse the two are caught, in both directions", async () => {
    const caught = async (m: "unretrievableAsProofInvalid" | "unretrievableAsPermissionDenied" | "invalidAsIndeterminate" | "acceptUnverifiedProof") => {
      const r = await run(new ReferenceAdapter({ mutants: [m] }));
      return [status(r, "PRF-109"), status(r, "PRF-110")];
    };
    assert.deepEqual(await caught("unretrievableAsProofInvalid"), ["FAIL", "PASS"]);
    assert.deepEqual(await caught("unretrievableAsPermissionDenied"), ["FAIL", "PASS"]);
    assert.deepEqual(await caught("invalidAsIndeterminate"), ["PASS", "FAIL"]);
    assert.deepEqual(await caught("acceptUnverifiedProof"), ["FAIL", "FAIL"]);
  });
});
