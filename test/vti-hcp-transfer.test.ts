// SPDX-License-Identifier: Apache-2.0
// The HCP row's harness actors for export, import and the chunked transfer (docs/46): each document an actor builds verifies with the suite's own proof code, addresses the provider, carries
// exactly the members the scenario names, and validates against the vendored payload schema of its task; the upload's chunks are the manifest's, or the one defect the scenario asks for. The
// runner's transfer check reads a transfer the way the specification has a client read it. The actors never decide. Not a statement about a platform.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { HcpOracle } from "../src/adapters/reference/hcp-reference.ts";
import { BEHAVIOURAL_KINDS, HcpActor } from "../src/adapters/vti-hcp/adapter.ts";
import { SEEDS, TRANSFER_TASKS, chunkDigestMultibase, chunkParts, exportFixture, importInitiatePayload, signerFor } from "../src/adapters/vti-hcp/documents.ts";
import { verifyDocumentProof } from "../src/crypto/proof.ts";
import { hcpTaskFor } from "../src/hcp/catalog.ts";
import { payloadErrors } from "../src/hcp/validate.ts";
import { base58Encode } from "../src/crypto/base58.ts";
import { chunkDigest, sameDigest, valueTest, verifyTransfer } from "../src/ceremony/runner.ts";

const B = "5f0e4c1a-8b2d-4e6f-9a3c-7d1b2e4f6aff";
const E1 = "urn:uuid:13462b18-de39-4fcc-b94d-56b776184381";
const FIX = { entries: [{ id: E1, value: "alpha", pad: 20000 }] };

describe("the HCP row: the transfer documents of the harness actors (docs/46)", () => {
  it("both actors offer every transfer kind", async () => {
    const oracle = new HcpOracle();
    for (const role of ["client", "manager"] as const) {
      const caps = await new HcpActor(role, oracle.ctl, "test", 0, 1).capabilities();
      for (const k of Object.keys(TRANSFER_TASKS)) { assert.ok(caps.initiates!.includes(k), `${role} ${k}`); assert.ok((BEHAVIOURAL_KINDS as readonly string[]).includes(k)); }
    }
  });
  const CASES: Array<{ kind: string; slug: string; ver: string; args: Record<string, unknown>; members: string[] }> = [
    { kind: "export", slug: "hcp/export", ver: "0.1", args: { payload: { excludeDeleted: true } }, members: ["excludeDeleted"] },
    { kind: "export-initiate", slug: "hcp/export/initiate", ver: "0.1", args: { payload: { maxChunkSize: 16384, includeAudit: true } }, members: ["includeAudit", "maxChunkSize"] },
    { kind: "import", slug: "hcp/import", ver: "0.2", args: { payload: { dryRun: true }, fixture: FIX }, members: ["dryRun", "export"] },
    { kind: "import", slug: "hcp/import", ver: "0.1", args: { payload: {}, fixture: FIX, version: "0.1" }, members: ["export"] },
    { kind: "import-initiate", slug: "hcp/import/initiate", ver: "0.1", args: { payload: { dryRun: true }, fixture: FIX, chunkSize: 16384 }, members: ["chunks", "dryRun", "expectedSha256", "expectedSizeBytes"] },
    { kind: "import-finalize", slug: "hcp/import/finalize", ver: "0.1", args: { payload: { bundleId: B } }, members: ["bundleId"] },
    { kind: "transfer-get-chunk", slug: "hcp/transfer/get-chunk", ver: "0.1", args: { payload: { bundleId: B, index: 1 } }, members: ["bundleId", "index"] },
    { kind: "transfer-end", slug: "hcp/transfer/end", ver: "0.1", args: { payload: { bundleId: B } }, members: ["bundleId"] },
    { kind: "transfer-get-chunk", slug: "hcp/transfer/get-chunk", ver: "0.1", args: { payload: { bundleId: B, index: 0 }, token: "t" }, members: ["accessToken", "bundleId", "index"] },
  ];
  for (const c of CASES) {
    it(`${c.kind} ${c.ver} ${JSON.stringify(c.args).slice(0, 50)}: a proof that verifies, the provider as recipient, the named members, valid against the schema (unless the scenario asked for a bad one)`, async () => {
      const oracle = new HcpOracle();
      const actor = new HcpActor("manager", oracle.ctl, "test", 0, 1);
      const doc = JSON.parse((await actor.initiate({ by: "K", to: oracle.did, kind: c.kind, capture: "x", args: c.args } as never)).documents[0]!) as Record<string, any>;
      const type = `https://trusttasks.org/spec/${c.slug}/${c.ver}`;
      assert.equal(doc.type, type);
      assert.equal(doc.recipient, oracle.did);
      const signer = signerFor(SEEDS.manager, doc.issuer, doc.proof.verificationMethod);
      assert.equal(verifyDocumentProof(doc, { nowMs: Date.now(), resolve: (vm) => (vm === signer.verificationMethod ? { publicKey: signer.publicKey, purposes: ["authentication", "assertionMethod"] } : null) }).valid, true);
      assert.deepEqual(Object.keys(doc.payload).sort(), c.members);
      if (!("accessToken" in doc.payload)) assert.deepEqual(payloadErrors(hcpTaskFor(type)!, "request", doc.payload), []);
    });
  }
  it("an import-initiate's manifest is the one its bytes make, and a put-chunk carries the chunk, its digest and the defect the scenario names", async () => {
    const oracle = new HcpOracle();
    const actor = new HcpActor("manager", oracle.ctl, "test", 0, 1);
    const open = JSON.parse((await actor.initiate({ by: "K", to: oracle.did, kind: "import-initiate", capture: "u", args: { fixture: FIX, chunkSize: 16384 } } as never)).documents[0]!);
    const bytes = Buffer.from(JSON.stringify(exportFixture(FIX)), "utf8");
    assert.equal(open.payload.expectedSizeBytes, bytes.length);
    assert.equal(open.payload.expectedSha256, createHash("sha256").update(bytes).digest("hex"));
    assert.equal(open.payload.chunks.chunkCount, Math.ceil(bytes.length / 16384));
    assert.deepEqual(open.payload.chunks.chunkDigests, chunkParts(bytes, 16384).map(chunkDigestMultibase));
    const put = async (args: Record<string, unknown>) => JSON.parse((await actor.initiate({ by: "K", to: oracle.did, kind: "transfer-put-chunk", thread: open.threadId, args: { bundleId: B, ...args } } as never)).documents[0]!).payload;
    const good = await put({ index: 1 });
    assert.equal(good.digestMultibase, open.payload.chunks.chunkDigests[1]);
    assert.equal(Buffer.from(good.data, "base64url").length, bytes.length - 16384);
    assert.notEqual(chunkDigestMultibase(Buffer.from((await put({ index: 0, flip: true })).data, "base64url")), open.payload.chunks.chunkDigests[0]);
    assert.ok(Buffer.from((await put({ index: 0, short: true })).data, "base64url").length < 16384);
    for (const defect of [{ badSha: true }, { badCount: true }, { fewDigests: true }]) {
      const p = importInitiatePayload(bytes, 16384, defect, {}) as any;
      const ok = importInitiatePayload(bytes, 16384, {}, {}) as any;
      assert.notDeepEqual(p, ok);
    }
  });
});

describe("the runner's transfer reading and value tests (docs/46)", () => {
  const bytes = Buffer.from(JSON.stringify({ hello: "world", pad: "y".repeat(20000) }));
  const parts = chunkParts(bytes, 16384);
  const desc = { bundleId: B, algorithm: "chunkedTrustTask", chunks: { chunkSize: 16384, chunkCount: parts.length, chunkDigests: parts.map(chunkDigest) }, expectedSha256: createHash("sha256").update(bytes).digest("hex"), expectedSizeBytes: bytes.length };
  const chunks = parts.map((p, i) => ({ bundleId: B, index: i, digestMultibase: chunkDigest(p), data: p.toString("base64url") }));
  it("accepts a consistent transfer and returns the document", () => { const r = verifyTransfer(desc, chunks); assert.equal(r.problem, undefined); assert.equal(r.size, bytes.length); assert.deepEqual((r.document as any).hello, "world"); });
  it("names the first rule a transfer breaks", () => {
    assert.match(verifyTransfer({ ...desc, chunks: { ...desc.chunks, chunkCount: 3 } }, chunks).problem ?? "", /chunk/i);
    assert.match(verifyTransfer(desc, [chunks[0]!]).problem ?? "", /chunk/i);
    assert.match(verifyTransfer({ ...desc, expectedSha256: "0".repeat(64) }, chunks).problem ?? "", /sha|digest|hash/i);
    assert.match(verifyTransfer(desc, [{ ...chunks[0]!, digestMultibase: chunkDigest(Buffer.from("x")) }, chunks[1]!]).problem ?? "", /digest/i);
    assert.match(verifyTransfer(desc, [{ ...chunks[0]!, data: Buffer.from(parts[0]!.subarray(0, 100)).toString("base64url") }, chunks[1]!]).problem ?? "", /./);
  });
  it("a digest is the same in base58btc (z) and base64url (u) spelling, and a transfer whose manifest and chunks use the z spelling is accepted", () => {
    const z = (b: Uint8Array): string => `z${base58Encode(Buffer.from(chunkDigest(b).slice(1), "base64url"))}`;
    assert.equal(sameDigest(z(parts[0]!), chunkDigest(parts[0]!)), true);
    assert.equal(sameDigest(z(parts[0]!), chunkDigest(parts[1]!)), false);
    assert.equal(sameDigest("not a digest", chunkDigest(parts[0]!)), false);
    const zd = { ...desc, chunks: { ...desc.chunks, chunkDigests: parts.map(z) } };
    assert.equal(verifyTransfer(zd, chunks.map((c, i) => ({ ...c, digestMultibase: z(parts[i]!) }))).problem, undefined);
  });
  it("the value tests", () => {
    assert.equal(valueTest("abc", { lacks: "x" }).ok, true); assert.equal(valueTest(undefined, { lacks: "x" }).ok, true); assert.equal(valueTest("abc", { lacks: "b" }).ok, false);
    assert.equal(valueTest("a", { oneOf: ["a", "b"] }).ok, true); assert.equal(valueTest("c", { oneOf: ["a", "b"] }).ok, false); assert.equal(valueTest(undefined, { oneOf: ["a"] }).ok, false);
    assert.equal(valueTest([1, 2], { length: 2 }).ok, true); assert.equal(valueTest(1, { equals: 1 }).ok, true); assert.equal(valueTest(undefined, { absent: true }).ok, true);
  });
});
