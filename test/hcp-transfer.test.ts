// SPDX-License-Identifier: Apache-2.0
// The export, import and chunked-transfer tasks of the reference HCP provider (docs/46). A model probe for every tranche 5 mutant (HCP_T5_MUTANT_IDS): each probe passes on the oracle and fails on
// the mutant that breaks its rule. The probes build their own documents (not the VTI adapter's), so the oracle and the VTI row cannot agree by construction. Never a statement about a platform,
// never a conformance count.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { HCP_TRANSFER_MUTANTS, chunkDigestOf } from "../src/adapters/reference/hcp-transfer.ts";
import { HCP_T5_MUTANT_IDS, hcpUri } from "../src/adapters/reference/hcp-provider.ts";
import type { HcpProviderMutant } from "../src/adapters/reference/hcp-provider.ts";
import { hcpTaskFor } from "../src/hcp/catalog.ts";
import { payloadErrors } from "../src/hcp/validate.ts";
import { code, isDenied, World } from "./hcp-world.ts";
import type { Doc } from "./hcp-world.ts";

type Who = { did: string; sign: any };
const U = (slug: string, v = "0.1"): string => hcpUri(`hcp/${slug}`, v);
const send = (w: World, slug: string, payload: Doc, as: Who = w.manager, v = "0.1"): Promise<Doc | null> => w.send(w.doc(as, U(slug, v), payload));
const ok = (r: Doc | null, slug: string, v = "0.1"): Doc => { assert.ok(r !== null && r.type === `${U(slug, v)}#response`, `${slug}: ${JSON.stringify(r?.payload)}`); return r.payload; };
const errCode = (r: Doc | null): string => (r !== null && r.type.endsWith("trust-task-error/0.6") ? String(r.payload.code) : `answer ${String(r?.type)}`);
const HOLDS = "https://hcp.example/contexts/v2";
/** An entry as an export carries it (HCP 4.2). */
const EN = (id: string, value: string, o: Doc = {}): Doc => ({
  "@context": [HOLDS], schema: "https://hcp.example/spec/entry/2.0", id, subject: { id: "did:web:person.example" }, content: { profile: "https://hcp.example/spec/content/text", value },
  assertion: { declarationType: o.declarationType ?? "person-declared" }, classification: { categories: o.categories ?? ["preferences"] },
  record: { status: o.status ?? "active", version: o.version ?? 1, provenance: { assertedBy: { id: "did:web:person.example", assurance: "authenticated" }, assertedAt: "2026-08-03T07:15:00Z", source: "person-input", recordedByProvider: "https://other.provider.example", recordedAt: "2026-08-03T07:15:01Z" } },
});
const E1 = "urn:uuid:13462b18-de39-4fcc-b94d-56b776184381", E2 = "urn:uuid:fa146974-0465-4023-9ec4-1c36ee8341f8", E3 = "urn:uuid:9f752f44-cf3e-469a-9def-a7253e13c969";
const EXPORT = (entries: Doc[], o: Doc = {}): Doc => ({ "@context": [HOLDS], type: "ContextExport", schema: "https://hcp.example/spec/export/2.0", subject: { id: "did:web:person.example" }, exportedBy: "https://other.provider.example", exportedAt: "2026-11-25T09:00:02Z", entries, rules: [], ...o });
const RULE = { ruleId: "urn:uuid:712a4602-9af5-401f-b0bf-8f631dd82a5b", effect: "deny", operators: ["ads.example"], categories: ["health_context"], setBy: "context-subject", createdAt: "2026-09-01T00:00:00Z" };
const DIRECTIVE = { directiveId: "urn:uuid:a71d3e09-2c4b-4d8f-9e15-b6f0c8a2d473", action: "share", effect: "deny", text: "Never pass my context to another agent.", setBy: "context-subject", createdAt: "2026-09-01T00:00:00Z" };
const DELEGATION = { delegationId: "urn:uuid:2e4a6c8d-0f1b-4d3e-b5a7-9c1e3a5c7e08", subject: { id: "did:web:person.example" }, delegate: { id: "did:web:delegate.example", name: "Casey" }, relationship: "caregiver", basis: { method: "appointed", description: "Appointed.", establishedBy: "https://auth.example", establishedAt: "2026-01-01T00:00:00Z" }, scope: { categories: ["preferences"], actions: ["read"] }, term: { endsAt: "2030-01-01T00:00:00Z", atMajority: false } };
const imp = (w: World, exp: Doc, o: Doc = {}, as: Who = w.manager, v = "0.2"): Promise<Doc | null> => send(w, "import", { export: exp, ...o }, as, v);
const outcomes = (r: Doc | null): string[] => ok(r, "import", "0.2").outcomes.map((x: Doc) => x.outcome);
const exportOf = async (w: World, o: Doc = {}): Promise<Doc> => ok(await send(w, "export", o), "export").export;
const events = async (w: World, eventType: string): Promise<Doc[]> => ok(await send(w, "audit/read", { eventType }), "audit/read").events;
const created = async (w: World, value = "Prefers a window seat"): Promise<string> => (await w.create(w.manager, value))!.payload.entry.id as string;

// ---- the chunk helpers (the probes' own: sha2-256 over the raw bytes of a chunk) ----
const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");
const chunks = (bytes: Buffer, size: number): Buffer[] => Array.from({ length: Math.max(1, Math.ceil(bytes.length / size)) }, (_, i) => bytes.subarray(i * size, (i + 1) * size));
const SIZE = 16384;
/** An export of two entries, the first padded so the document is at least `pad` bytes (two chunks at 16384). */
const padded = (pad: number): Buffer => Buffer.from(JSON.stringify(EXPORT([EN(E1, "x".repeat(pad)), EN(E2, "Prefers window seats")])));
/** Open an import transfer for `bytes` (the manifest as the bytes make it, unless `o` changes a member). */
async function open(w: World, bytes: Buffer, o: Doc = {}, as: Who = w.manager): Promise<{ bundleId: string; parts: Buffer[]; reply: Doc | null }> {
  const parts = chunks(bytes, SIZE);
  const reply = await send(w, "import/initiate", { expectedSha256: sha(bytes), expectedSizeBytes: bytes.length, chunks: { chunkSize: SIZE, chunkCount: parts.length, chunkDigests: parts.map(chunkDigestOf) }, ...o }, as);
  return { bundleId: reply?.payload?.bundleId, parts, reply };
}
const put = (w: World, bundleId: string, index: number, data: Buffer, digest = chunkDigestOf(data), as: Who = w.manager): Promise<Doc | null> => send(w, "transfer/put-chunk", { bundleId, index, digestMultibase: digest, data: data.toString("base64url") }, as);
const get = (w: World, bundleId: string, index: number, as: Who = w.manager): Promise<Doc | null> => send(w, "transfer/get-chunk", { bundleId, index }, as);
const finalize = (w: World, bundleId: string, as: Who = w.manager): Promise<Doc | null> => send(w, "import/finalize", { bundleId }, as);
/** A staged export of padded entries, retrieved whole: the descriptor and the reassembled bytes. */
async function staged(w: World, o: Doc = {}): Promise<{ d: Doc; bytes: Buffer }> {
  const d = ok(await send(w, "export/initiate", o), "export/initiate").descriptor;
  const parts: Buffer[] = [];
  for (let i = 0; i < d.chunks.chunkCount; i++) parts.push(Buffer.from(ok(await get(w, d.bundleId, i), "transfer/get-chunk").data, "base64url"));
  return { d, bytes: Buffer.concat(parts) };
}
/** More entries than the provider's cap for one transfer lets it stage (the oracle's cap is 1 MiB: EXI Errors, tooLarge names a smaller cap the provider sets). */
const huge = async (w: World): Promise<void> => { for (let i = 0; i < 3; i++) await w.create(w.manager, `${i}`.repeat(400_000)); };
const big = async (w: World): Promise<void> => { await w.create(w.manager, "y".repeat(20_000)); };

const PROBES: Record<(typeof HCP_T5_MUTANT_IDS)[number], (w: World) => Promise<void>> = {
  // ---- who may call ----
  async exportAnyone(w) { assert.ok(isDenied(await send(w, "export", {}, w.client))); },
  async exportInitiateAnyone(w) { assert.ok(isDenied(await send(w, "export/initiate", {}, w.client))); },
  async importAnyone(w) { assert.ok(isDenied(await imp(w, EXPORT([EN(E1, "a")]), {}, w.client))); assert.equal((await exportOf(w)).entries.length, 0); },
  async importInitiateAnyone(w) { assert.ok(isDenied((await open(w, padded(10), {}, w.client)).reply)); },
  async transferTokenAuthorizes(w) {
    const g = await w.grant();
    assert.ok(isDenied(await send(w, "export", { accessToken: g.token }, w.client)));
    assert.ok(isDenied(await send(w, "export/initiate", { accessToken: g.token }, w.client)));
    assert.ok(isDenied(await imp(w, EXPORT([]), { accessToken: g.token }, w.client)));
    assert.ok(isDenied((await open(w, padded(10), { accessToken: g.token }, w.client)).reply));
  },
  // ---- what an export holds ----
  async exportOmitsDeleted(w) { const id = await created(w); ok(await send(w, "entries/withdraw", { entryId: id, reason: "forget", purpose: "https://purposes.example/travel-booking" }, w.manager, "0.3"), "entries/withdraw", "0.3"); assert.deepEqual((await exportOf(w)).entries.map((e: Doc) => e.record.status), ["deleted"]); },
  async exportExcludeDeletedIgnored(w) { const id = await created(w); ok(await send(w, "entries/withdraw", { entryId: id, reason: "forget", purpose: "https://purposes.example/travel-booking" }, w.manager, "0.3"), "entries/withdraw", "0.3"); assert.equal((await exportOf(w, { excludeDeleted: true })).entries.length, 0); },
  async exportKeepsErased(w) { const id = await created(w); ok(await send(w, "entries/hard-delete", { entryId: id }), "entries/hard-delete"); assert.equal((await exportOf(w, { includeVersions: true })).entries.length, 0); },
  async exportVersionsUnasked(w) { await created(w); assert.equal((await exportOf(w)).versions, undefined); },
  async exportVersionsOmitted(w) {
    const id = await created(w); ok(await send(w, "entries/revise", { entryId: id, expectedVersion: 1, content: { profile: "https://hcp.example/spec/content/text", value: "Prefers an aisle seat" }, reason: "changed", purpose: "https://purposes.example/travel-booking" }, w.manager, "0.3"), "entries/revise", "0.3");
    assert.equal((await exportOf(w, { includeVersions: true })).versions.length, 1);
  },
  async exportAuditUnasked(w) { await created(w); assert.equal((await exportOf(w)).audit, undefined); },
  async exportAuditOmitted(w) { await created(w); assert.ok((await exportOf(w, { includeAudit: true })).audit.length >= 1); },
  async exportOptionsOmitted(w) { assert.deepEqual((await exportOf(w, { includeVersions: true })).options, { excludeDeleted: false, includeVersions: true, includeAudit: false }); },
  async exportOmitsRules(w) { ok(await send(w, "rules/set", { operators: ["ads.example"] }), "rules/set"); assert.equal((await exportOf(w)).rules.length, 1); },
  async exportOmitsDirectives(w) { ok(await send(w, "directives/set", { action: "share", effect: "deny", text: "Never." }), "directives/set"); assert.equal((await exportOf(w)).directives.length, 1); },
  async exportOmitsDelegations(w) { await w.oracle.ctl("hcp/configure", { managementClient: w.manager.did, delegations: [{ delegationId: "urn:uuid:2e4a6c8d-0f1b-4d3e-b5a7-9c1e3a5c7e08" }] }); assert.equal((await exportOf(w)).delegations.length, 1); },
  async exportNoEvent(w) { await exportOf(w); assert.equal((await events(w, "context.exported")).length, 1); },
  async exportEventPerChunk(w) { const { d } = await staged(w); void d; assert.equal((await events(w, "context.exported")).length, 1); },
  // ---- the staged export ----
  async descriptorCountWrong(w) { await big(w); const { d } = await staged(w, { maxChunkSize: SIZE }); assert.equal(d.chunks.chunkCount, Math.ceil(d.expectedSizeBytes / d.chunks.chunkSize)); assert.equal(d.chunks.chunkDigests.length, d.chunks.chunkCount); },
  async descriptorShaWrong(w) { await created(w); const { d, bytes } = await staged(w); assert.equal(d.expectedSha256, sha(bytes)); assert.equal(d.expectedSizeBytes, bytes.length); },
  async chunkDigestWrong(w) { await big(w); const { d, bytes } = await staged(w, { maxChunkSize: SIZE }); assert.deepEqual(d.chunks.chunkDigests, chunks(bytes, SIZE).map(chunkDigestOf)); },
  async maxChunkSizeIgnored(w) { await big(w); const { d } = await staged(w, { maxChunkSize: SIZE }); assert.equal(d.chunks.chunkSize, SIZE); assert.ok(d.chunks.chunkCount >= 2); },
  async exportTooLargeStages(w) { await huge(w); assert.equal(errCode(await send(w, "export/initiate", {})), "hcp/export/initiate:tooLarge"); },
  async exportTooLargeEvent(w) { await huge(w); assert.equal(errCode(await send(w, "export/initiate", {})), "hcp/export/initiate:tooLarge"); assert.equal((await events(w, "context.exported")).length, 0); },
  // ---- retrieval ----
  async getChunkConsumes(w) { const d = ok(await send(w, "export/initiate", {}), "export/initiate").descriptor; const a = await get(w, d.bundleId, 0); const b = await get(w, d.bundleId, 0); assert.deepEqual(ok(a, "transfer/get-chunk").data, ok(b, "transfer/get-chunk").data); },
  async getChunkOutOfRangeServed(w) { const d = ok(await send(w, "export/initiate", {}), "export/initiate").descriptor; assert.equal(errCode(await get(w, d.bundleId, d.chunks.chunkCount)), "hcp/transfer/get-chunk:chunkOutOfRange"); },
  async getChunkDigestWrong(w) { const d = ok(await send(w, "export/initiate", {}), "export/initiate").descriptor; assert.equal(ok(await get(w, d.bundleId, 0), "transfer/get-chunk").digestMultibase, d.chunks.chunkDigests[0]); },
  async bindingNotChecked(w) { const d = ok(await send(w, "export/initiate", {}), "export/initiate").descriptor; assert.equal(errCode(await get(w, d.bundleId, 0, w.client)), "hcp/transfer/get-chunk:notFound"); assert.equal(errCode(await send(w, "transfer/end", { bundleId: d.bundleId }, w.client)), "hcp/transfer/end:notFound"); },
  async unknownBundleDistinct(w) {
    const d = ok(await send(w, "export/initiate", {}), "export/initiate").descriptor;
    const other = await get(w, d.bundleId, 0, w.client), unknown = await get(w, "11111111-1111-4111-8111-111111111111", 0, w.client);
    assert.equal(errCode(unknown), "hcp/transfer/get-chunk:notFound"); assert.equal(unknown!.payload.message, other!.payload.message);
  },
  async wrongKindServed(w) {
    const d = ok(await send(w, "export/initiate", {}), "export/initiate").descriptor; const data = Buffer.from("x");
    assert.equal(errCode(await put(w, d.bundleId, 0, data)), "hcp/transfer/put-chunk:notFound");
    const up = await open(w, padded(10)); assert.equal(errCode(await get(w, up.bundleId, 0)), "hcp/transfer/get-chunk:notFound");
  },
  async laterTaskSchemaSkipped(w) { const d = ok(await send(w, "export/initiate", {}), "export/initiate").descriptor; const g = await w.grant(); assert.equal(code(await send(w, "transfer/get-chunk", { bundleId: d.bundleId, index: 0, accessToken: g.token })), "malformedRequest"); },
  async authorityNotChecked(w) {
    const d = ok(await send(w, "export/initiate", {}), "export/initiate").descriptor;
    await w.oracle.ctl("hcp/configure", { managementClient: w.client.did });
    assert.equal(errCode(await get(w, d.bundleId, 0)), "hcp/transfer/get-chunk:terminalState");
    assert.equal(ok(await send(w, "transfer/end", { bundleId: d.bundleId }), "transfer/end").ended, true);
  },
  async hardDeleteKeepsTransfer(w) {
    const id = await created(w); const d = ok(await send(w, "export/initiate", {}), "export/initiate").descriptor; ok(await get(w, d.bundleId, 0), "transfer/get-chunk");
    ok(await send(w, "entries/hard-delete", { entryId: id }), "entries/hard-delete");
    assert.ok(["hcp/transfer/get-chunk:terminalState", "hcp/transfer/get-chunk:notFound"].includes(errCode(await get(w, d.bundleId, 0))));
  },
  async endKeepsServing(w) { const d = ok(await send(w, "export/initiate", {}), "export/initiate").descriptor; assert.equal(ok(await send(w, "transfer/end", { bundleId: d.bundleId }), "transfer/end").ended, true); assert.equal(errCode(await get(w, d.bundleId, 0)), "hcp/transfer/get-chunk:terminalState"); },
  async endBindingNotChecked(w) { const d = ok(await send(w, "export/initiate", {}), "export/initiate").descriptor; assert.equal(errCode(await send(w, "transfer/end", { bundleId: d.bundleId }, w.client)), "hcp/transfer/end:notFound"); ok(await get(w, d.bundleId, 0), "transfer/get-chunk"); },
  async endRepeatFails(w) { const d = ok(await send(w, "export/initiate", {}), "export/initiate").descriptor; await send(w, "transfer/end", { bundleId: d.bundleId }); assert.equal(ok(await send(w, "transfer/end", { bundleId: d.bundleId }), "transfer/end").ended, true); },
  // ---- the import transfer ----
  async manifestNotChecked(w) {
    const bytes = padded(10), parts = chunks(bytes, SIZE);
    const bad = await send(w, "import/initiate", { expectedSha256: sha(bytes), expectedSizeBytes: bytes.length, chunks: { chunkSize: SIZE, chunkCount: parts.length + 1, chunkDigests: [...parts.map(chunkDigestOf), chunkDigestOf(Buffer.from("y"))] } });
    assert.equal(errCode(bad), "hcp/import/initiate:invalidManifest");
    const few = await send(w, "import/initiate", { expectedSha256: sha(bytes), expectedSizeBytes: bytes.length, chunks: { chunkSize: SIZE, chunkCount: parts.length, chunkDigests: [] } });
    assert.ok(["malformedRequest", "hcp/import/initiate:invalidManifest"].includes(code(few)));
  },
  async putDigestUnchecked(w) { const up = await open(w, padded(10)); const bad = Buffer.from(up.parts[0]!); bad[5] = bad[5]! ^ 1; assert.equal(errCode(await put(w, up.bundleId, 0, bad, up.reply!.payload ? chunkDigestOf(up.parts[0]!) : "")), "hcp/transfer/put-chunk:digestMismatch"); assert.equal(errCode(await finalize(w, up.bundleId)), "hcp/import/finalize:incomplete"); },
  async putLengthUnchecked(w) {
    const bytes = padded(20_000), short = bytes.subarray(0, 100), rest = bytes.subarray(SIZE);
    const up = await open(w, bytes, { chunks: { chunkSize: SIZE, chunkCount: 2, chunkDigests: [chunkDigestOf(short), chunkDigestOf(rest)] } });
    assert.equal(errCode(await put(w, up.bundleId, 0, short)), "hcp/transfer/put-chunk:digestMismatch");
  },
  async putOutOfRangeAccepted(w) { const up = await open(w, padded(10)); assert.equal(errCode(await put(w, up.bundleId, up.parts.length, up.parts[0]!)), "hcp/transfer/put-chunk:chunkOutOfRange"); },
  async putRepeatFails(w) { const up = await open(w, padded(20_000)); assert.equal(ok(await put(w, up.bundleId, 0, up.parts[0]!), "transfer/put-chunk").stored, true); assert.equal(ok(await put(w, up.bundleId, 0, up.parts[0]!), "transfer/put-chunk").stored, false); },
  async putRemainingWrong(w) { const up = await open(w, padded(20_000)); assert.equal(up.parts.length, 2); assert.equal(ok(await put(w, up.bundleId, 1, up.parts[1]!), "transfer/put-chunk").remainingCount, 1); },
  async finalizeIncompleteRuns(w) { const up = await open(w, padded(20_000)); ok(await put(w, up.bundleId, 0, up.parts[0]!), "transfer/put-chunk"); assert.equal(errCode(await finalize(w, up.bundleId)), "hcp/import/finalize:incomplete"); ok(await put(w, up.bundleId, 1, up.parts[1]!), "transfer/put-chunk"); ok(await finalize(w, up.bundleId), "import/finalize"); },
  async finalizeShaUnchecked(w) { const bytes = padded(10); const up = await open(w, bytes, { expectedSha256: sha(Buffer.from("other")) }); ok(await put(w, up.bundleId, 0, up.parts[0]!), "transfer/put-chunk"); assert.equal(errCode(await finalize(w, up.bundleId)), "hcp/import/finalize:digestMismatch"); assert.equal((await exportOf(w)).entries.length, 0); },
  async finalizeDigestBeforeIncomplete(w) { const up = await open(w, padded(20_000), { expectedSha256: sha(Buffer.from("other")) }); ok(await put(w, up.bundleId, 0, up.parts[0]!), "transfer/put-chunk"); assert.equal(errCode(await finalize(w, up.bundleId)), "hcp/import/finalize:incomplete"); },
  async finalizeTwice(w) { const up = await open(w, padded(10)); ok(await put(w, up.bundleId, 0, up.parts[0]!), "transfer/put-chunk"); ok(await finalize(w, up.bundleId), "import/finalize"); assert.equal(errCode(await finalize(w, up.bundleId)), "hcp/import/finalize:terminalState"); assert.equal((await events(w, "context.imported")).length, 1); },
  async finalizeIgnoresOptions(w) {
    const up = await open(w, padded(10), { dryRun: true, categoryMap: {} }); ok(await put(w, up.bundleId, 0, up.parts[0]!), "transfer/put-chunk"); ok(await finalize(w, up.bundleId), "import/finalize");
    assert.equal((await exportOf(w)).entries.length, 0); assert.equal((await events(w, "context.imported")).length, 0);
  },
  async finalizeResultNotStaged(w) {
    const up = await open(w, padded(10)); ok(await put(w, up.bundleId, 0, up.parts[0]!), "transfer/put-chunk"); const r = ok(await finalize(w, up.bundleId), "import/finalize").result;
    const part = Buffer.from(ok(await get(w, r.bundleId, 0), "transfer/get-chunk").data, "base64url"); assert.equal(JSON.parse(part.toString()).outcomes.length, 2);
  },
  async finalizeRefusalKeepsTransfer(w) {
    const bad = Buffer.from(JSON.stringify(EXPORT([EN(E1, "a")], { rules: [{ ruleId: RULE.ruleId, effect: "deny", setBy: "context-subject", createdAt: "2026-09-01T00:00:00Z" }] })));
    const up = await open(w, bad); ok(await put(w, up.bundleId, 0, up.parts[0]!), "transfer/put-chunk"); assert.equal(code(await finalize(w, up.bundleId)), "malformedRequest");
    assert.equal(errCode(await finalize(w, up.bundleId)), "hcp/import/finalize:terminalState");
  },
  // ---- the import ----
  async importOverwrites(w) { ok(await imp(w, EXPORT([EN(E1, "alpha")])), "import", "0.2"); assert.deepEqual(outcomes(await imp(w, EXPORT([EN(E1, "beta")]))), ["rejected"]); const held = (await exportOf(w)).entries[0]; assert.equal(held.content.value, "alpha"); },
  async importRejectionDiscloses(w) { ok(await imp(w, EXPORT([EN(E1, "alpha-secret")])), "import", "0.2"); const r = ok(await imp(w, EXPORT([EN(E1, "beta")])), "import", "0.2"); assert.ok(!JSON.stringify(r.outcomes[0].reason).includes("alpha-secret")); assert.equal(typeof r.outcomes[0].reason, "string"); },
  async importDuplicateNotSkipped(w) { ok(await imp(w, EXPORT([EN(E1, "alpha")])), "import", "0.2"); assert.deepEqual(outcomes(await imp(w, EXPORT([EN(E1, "alpha")]))), ["skipped"]); assert.equal((await exportOf(w)).entries.length, 1); },
  async importReinstatesDeleted(w) { assert.notDeepEqual(outcomes(await imp(w, EXPORT([EN(E1, "gone", { status: "deleted" })]))), ["imported"]); assert.ok((await exportOf(w)).entries.every((e: Doc) => e.record.status === "deleted")); },
  async importRewritesProvenance(w) {
    ok(await imp(w, EXPORT([EN(E1, "alpha", { declarationType: "model-inferred", version: 3 })])), "import", "0.2");
    const e = (await exportOf(w)).entries[0]; assert.equal(e.assertion.declarationType, "model-inferred"); assert.equal(e.record.version, 3); assert.equal(e.record.provenance.recordedByProvider, "https://other.provider.example"); assert.equal(e.record.provenance.assertedBy.id, "did:web:person.example");
  },
  async importDryRunChanges(w) { assert.deepEqual(outcomes(await imp(w, EXPORT([EN(E1, "alpha")]), { dryRun: true })), ["imported"]); assert.equal((await exportOf(w)).entries.length, 0); },
  async importDryRunAudits(w) { await imp(w, EXPORT([EN(E1, "alpha")]), { dryRun: true }); assert.equal((await events(w, "context.imported")).length, 0); },
  async importNoEvent(w) { await imp(w, EXPORT([EN(E1, "alpha")])); assert.equal((await events(w, "context.imported")).length, 1); },
  async importCategoryMapIgnored(w) { assert.deepEqual(outcomes(await imp(w, EXPORT([EN(E1, "alpha", { categories: ["https://categories.example/fitness"] })]), { categoryMap: { "https://categories.example/fitness": "general_preferences" } })), ["imported"]); assert.deepEqual((await exportOf(w)).entries[0].classification.categories, ["general_preferences"]); },
  async importNoRecategorizedEvent(w) { await imp(w, EXPORT([EN(E1, "alpha", { categories: ["https://categories.example/fitness"] })]), { categoryMap: { "https://categories.example/fitness": "general_preferences" } }); assert.equal((await events(w, "context.recategorized")).length, 1); },
  async importPartial(w) { assert.equal(code(await imp(w, EXPORT([EN(E1, "alpha")], { rules: [{ ruleId: RULE.ruleId, effect: "deny", setBy: "context-subject", createdAt: "2026-09-01T00:00:00Z" }] }))), "malformedRequest"); assert.equal((await exportOf(w)).entries.length, 0); },
  async importOutcomeCountWrong(w) { assert.equal(outcomes(await imp(w, EXPORT([EN(E1, "a"), EN(E2, "b"), EN(E3, "c")]))).length, 3); },
  async importRulesNotApplied(w) { ok(await imp(w, EXPORT([], { rules: [RULE] })), "import", "0.2"); assert.equal(ok(await send(w, "rules/list", {}), "rules/list").rules.length, 1); },
  async importDirectivesNotApplied(w) { ok(await imp(w, EXPORT([], { directives: [DIRECTIVE] })), "import", "0.2"); assert.equal(ok(await send(w, "directives/list", {}), "directives/list").directives.length, 1); },
  async importEstablishesDelegations(w) { ok(await imp(w, EXPORT([], { delegations: [DELEGATION] })), "import", "0.2"); assert.equal((await exportOf(w)).delegations.length, 0); },
};

describe("the reference HCP provider: export, import and the chunked transfer (docs/46)", () => {
  it("every tranche 5 mutant has a probe, and each description cites its rule", () => {
    assert.deepEqual(Object.keys(PROBES).sort(), [...HCP_T5_MUTANT_IDS].sort());
    for (const [m, d] of Object.entries(HCP_TRANSFER_MUTANTS)) assert.match(d, /\((?:EXP|EXI|IMP|IMI|FIN|GCH|PCH|END|BTS|HCP)/, m);
  });
  for (const m of HCP_T5_MUTANT_IDS) {
    it(`${m}: the oracle satisfies the probe`, async () => { await PROBES[m]!(await World.make()); });
    it(`${m}: the mutant fails the probe`, async () => { await assert.rejects(async () => PROBES[m]!(await World.make([m as HcpProviderMutant])), m); });
  }
  it("import 0.1 and 0.2 answer the same outcomes, a version the provider does not serve is unsupportedVersion", async () => {
    const w = await World.make();
    const a = ok(await imp(w, EXPORT([EN(E1, "alpha")]), { dryRun: true }, w.manager, "0.1"), "import", "0.1"), b = ok(await imp(w, EXPORT([EN(E1, "alpha")]), { dryRun: true }), "import", "0.2");
    assert.deepEqual(a, b);
    assert.equal(code(await send(w, "export", {}, w.manager, "0.2")), "unsupportedVersion");
  });
  it("every answer validates against the vendored response schema of its task, and the staged bytes are the export a one-document export gives", async () => {
    const w = await World.make(); await created(w); ok(await send(w, "rules/set", { operators: ["ads.example"] }), "rules/set");
    const answers = [await send(w, "export", { includeVersions: true, includeAudit: true }), await send(w, "export/initiate", {}), await imp(w, EXPORT([EN(E1, "alpha")]), { dryRun: true })];
    for (const a of answers) { assert.ok(a !== null && a.type !== U("x").replace(/x$/, "") && !a.type.endsWith("error/0.6"), JSON.stringify(a?.payload)); assert.deepEqual(payloadErrors(hcpTaskFor(String(a.type).replace(/#response$/, ""))!, "response", a.payload), [], String(a.type)); }
    const { bytes } = await staged(w); const whole = await exportOf(w);
    const sameButTime = (x: Doc): Doc => { const { exportedAt, ...rest } = x; void exportedAt; return rest; };
    assert.deepEqual(sameButTime(JSON.parse(bytes.toString())), sameButTime(whole));
    const up = await open(w, padded(10)); ok(await put(w, up.bundleId, 0, up.parts[0]!), "transfer/put-chunk"); const fin = ok(await finalize(w, up.bundleId), "import/finalize");
    assert.deepEqual(payloadErrors(hcpTaskFor(U("import/finalize"))!, "response", { result: fin.result }), []);
    assert.deepEqual(payloadErrors(hcpTaskFor(U("import/initiate"))!, "response", up.reply!.payload), []);
  });
  it("an export carries every field its schema requires and an import takes it back unchanged (a round trip skips every entry as an exact duplicate)", async () => {
    const w = await World.make(); await created(w); await created(w, "Likes the aisle");
    const whole = await exportOf(w);
    assert.deepEqual(payloadErrors(hcpTaskFor(U("export"))!, "response", { export: whole }), []);
    assert.deepEqual(outcomes(await imp(w, whole)), ["skipped", "skipped"]);
  });
});
