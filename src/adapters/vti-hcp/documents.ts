// SPDX-License-Identifier: Apache-2.0
// The Trust Task documents the harness's two HCP actors send (the Context Client and the Management Client): type URIs, payloads, and the
// signing. The documents are built and signed here, in TypeScript, with the suite's own proof code (src/crypto/proof.ts); the host only carries them.
import { createHash, randomUUID } from "node:crypto";
import { ed25519Signer, ed25519SignerAs, seedOf } from "../../crypto/didkey.ts";
import type { Ed25519Signer } from "../../crypto/didkey.ts";
import { signDocument } from "../../crypto/proof.ts";

const S = "https://trusttasks.org/spec/";
export const T = {
  grantsRequest: `${S}hcp/grants/request/0.1`,
  grantsRevoke: `${S}hcp/grants/revoke/0.1`,
  grantsRevoked: `${S}hcp/grants/revoked/0.1`,
  removalNotice: `${S}hcp/management-client/removal-notice/0.1`,
  fetchRequest: `${S}hcp/grants/fetch-request/0.1`,
  grantsIssued: `${S}hcp/grants/issued/0.1`,
  grantsList: `${S}hcp/grants/list/0.1`,
  entriesCreate: `${S}hcp/entries/create/0.1`,
  entriesQuery: `${S}hcp/entries/query/0.1`,
  grantsRelinquish: `${S}hcp/grants/relinquish/0.1`,
  grantsRenew: `${S}hcp/grants/renew/0.1`,
  grantsElect: `${S}hcp/grants/elect/0.1`,
  grantsReadOwn: `${S}hcp/grants/read-own/0.1`,
  consentRequest: `${S}task-consent/request/0.1`,
  consentDecision: `${S}task-consent/decision/0.2`,
  discovery: `${S}trust-task-discovery/0.4`,
  nextStep: `${S}trust-task-next-step/0.1`,
  error: `${S}trust-task-error/0.6`,
} as const;

/** Fixed seeds of the harness actors (the same values VTI's own end-to-end test uses; keys are Ed25519 `[seed; 32]`, test keys only). */
export const SEEDS = { client: 0xa1, manager: 0x4b } as const;
export const PURPOSE = "https://registry.trustoverip.org/dtg/purpose/task-execution/1";
export const OTHER_PURPOSE = "https://registry.trustoverip.org/dtg/purpose/personalisation/1";

export interface Identity { did: string; verificationMethod: string; signer: Ed25519Signer }

/** The signer for an identity the host registered: a did:key signs as itself, any other DID names its `key-0` method (the host's `did:webvh` test identity). */
export function signerFor(seed: number, did: string, verificationMethod: string): Ed25519Signer {
  const own = ed25519Signer(seedOf(seed));
  if (own.did === did) return own;
  const fragment = verificationMethod.startsWith(`${did}#`) ? verificationMethod.slice(did.length + 1) : "key-0";
  return ed25519SignerAs(seedOf(seed), did, fragment);
}

const nowSeconds = (): string => new Date(Math.floor(Date.now() / 1000) * 1000).toISOString().replace(".000Z", "Z");

export interface BuildOptions { type: string; recipient: string; payload: unknown; threadId?: string; purpose?: "authentication" | "assertionMethod"; parentThreadId?: string }

/** A signed Trust Task document from `signer` (default thread: the document's own id). */
export function buildDocument(signer: Ed25519Signer, o: BuildOptions): Record<string, unknown> & { id: string; threadId: string } {
  const id = `urn:uuid:${randomUUID()}`;
  const threadId = o.threadId ?? id;
  const body = { id, type: o.type, issuer: signer.did, recipient: o.recipient, issuedAt: nowSeconds(), threadId, ...(o.parentThreadId === undefined ? {} : { parentThreadId: o.parentThreadId }), payload: o.payload };
  return signDocument(body, signer, { created: Date.now(), purpose: o.purpose ?? "authentication" }) as Record<string, unknown> & { id: string; threadId: string };
}

/** The grant request of the demo: read access to one category for one purpose. */
export function grantRequestPayload(purpose: string = PURPOSE, grantType?: "temporary" | "persistent", write = false, onwardSharing?: { domains?: string[] }): Record<string, unknown> {
  return { access: [{ type: "https://hcp.example/spec/authorization/context-access", actions: write ? ["read", "write"] : ["read"], categories: ["preferences"], purposes: [{ code: purpose, description: "Book travel the way you like it" }], ...(onwardSharing === undefined ? {} : { onwardSharing }) }], ...(grantType === undefined ? {} : { grantType }) };
}
/** The Type URI of a task of the family at a version (the actors send older and newer versions where a scenario asks, docs/42). */
export const taskUri = (slug: string, version: string): string => `${S}${slug}/${version}`;

export function entryPayload(value: string, o: { token?: string; purpose?: string; category?: string; subject?: string; language?: string; confidence?: string | null; permittedPurposes?: string[] } = {}): Record<string, unknown> {
  return {
    ...(o.token === undefined ? {} : { accessToken: o.token }),
    ...(o.purpose === undefined ? {} : { purpose: o.purpose }),
    schema: "https://hcp.example/spec/entry/2.0",
    subject: { id: o.subject ?? "urn:uuid:5f0e4c1a-8b2d-4e6f-9a3c-7d1b2e4f6a80" },
    content: { profile: "https://hcp.example/spec/content/text", value, ...(o.language === undefined ? {} : { language: o.language }) },
    assertion: { declarationType: "person-declared", ...(o.confidence === undefined ? {} : { confidence: o.confidence }) },
    classification: { categories: [o.category ?? "preferences"], ...(o.permittedPurposes === undefined ? {} : { permittedPurposes: o.permittedPurposes }) },
    record: { provenance: { source: "person-input" } },
  };
}

export const queryPayload = (accessToken: string, purpose: string = PURPOSE, query = "seat", o: { maxEntries?: number; categories?: string[] } = {}): Record<string, unknown> => ({ accessToken, purpose, query, ...(o.maxEntries === undefined ? {} : { maxEntries: o.maxEntries }), ...(o.categories === undefined ? {} : { categories: o.categories }) });

// ---- the entries/* tasks (docs/43): the actors build what the scenario tells them to, wrong or right; they never decide ----
/** What the scenario names for an entries/* document: the member is present only where the scenario gives it (or where the task needs it by default). */
export interface EntryTaskArgs {
  version: string; token?: string; ref?: string; entryId?: string; purpose?: string; omitPurpose?: boolean; otherPurpose?: boolean; reason?: string; value?: string; language?: string;
  expectedVersion?: number; disposition?: string; permittedPurposes?: string[] | null; categories?: string[];
}
/** The `purpose` member of a get, revise or withdraw: named, or the demo purpose where the request carries a token or the version needs it (0.1 and 0.2 of get require it; revise and withdraw take it from 0.3). */
function taskPurpose(kind: "get" | "revise" | "withdraw", a: EntryTaskArgs): string | undefined {
  if (a.omitPurpose === true) return undefined;
  if (a.purpose !== undefined) return a.purpose;
  if (a.otherPurpose === true) return OTHER_PURPOSE;
  if (kind === "get") return a.token !== undefined || a.version !== "0.3" ? PURPOSE : undefined;
  return a.version === "0.3" ? PURPOSE : undefined;
}
const named = (a: EntryTaskArgs): Record<string, unknown> => ({ ...(a.ref === undefined ? {} : { ref: a.ref }), ...(a.entryId === undefined ? {} : { entryId: a.entryId }) });
const tokenOf = (a: EntryTaskArgs): Record<string, unknown> => (a.token === undefined ? {} : { accessToken: a.token });
export function getPayload(a: EntryTaskArgs): Record<string, unknown> {
  const purpose = taskPurpose("get", a);
  return { ...named(a), ...(purpose === undefined ? {} : { purpose }), ...tokenOf(a) };
}
export function revisePayload(a: EntryTaskArgs): Record<string, unknown> {
  const purpose = taskPurpose("revise", a);
  return { ...named(a), expectedVersion: a.expectedVersion ?? 1, content: { profile: "https://hcp.example/spec/content/text", value: a.value ?? "Prefers an aisle seat", ...(a.language === undefined ? {} : { language: a.language }) }, reason: a.reason ?? "The person corrected it.", ...(purpose === undefined ? {} : { purpose }), ...tokenOf(a) };
}
export function withdrawPayload(a: EntryTaskArgs): Record<string, unknown> {
  const purpose = taskPurpose("withdraw", a);
  return { ...named(a), reason: a.reason ?? "The person asked to forget it.", ...(purpose === undefined ? {} : { purpose }), ...tokenOf(a) };
}
export const confirmPayload = (a: EntryTaskArgs): Record<string, unknown> => ({ entryId: a.entryId, disposition: a.disposition ?? "confirmed", expectedVersion: a.expectedVersion ?? 1, ...tokenOf(a) });
export const hardDeletePayload = (a: EntryTaskArgs): Record<string, unknown> => ({ entryId: a.entryId, ...tokenOf(a) });
export const restrictPayload = (a: EntryTaskArgs): Record<string, unknown> => ({ entryId: a.entryId, permittedPurposes: a.permittedPurposes === undefined ? [PURPOSE] : a.permittedPurposes, expectedVersion: a.expectedVersion ?? 1, ...tokenOf(a) });
export const setCategoriesPayload = (a: EntryTaskArgs): Record<string, unknown> => ({ entryId: a.entryId, categories: a.categories ?? ["work_context"], expectedVersion: a.expectedVersion ?? 1, ...tokenOf(a) });

// ---- tranche 3 (docs/44): audit/read, disclosures/summary and discovery ----
/** What the scenario names for an audit/read or disclosures/summary document: the filters, paging members and token only where it gives them. */
export interface AuditTaskArgs { token?: string; client?: string; category?: string; eventType?: string; from?: string; to?: string; cursor?: string; limit?: number }
export const auditPayload = (a: AuditTaskArgs, summary = false): Record<string, unknown> => ({
  ...(a.token === undefined ? {} : { accessToken: a.token }), ...(a.client === undefined ? {} : { client: a.client }), ...(a.category === undefined ? {} : { category: a.category }),
  ...(summary || a.eventType === undefined ? {} : { eventType: a.eventType }), ...(a.from === undefined ? {} : { from: a.from }), ...(a.to === undefined ? {} : { to: a.to }),
  ...(a.cursor === undefined ? {} : { cursor: a.cursor }), ...(a.limit === undefined ? {} : { limit: a.limit }),
});
/** A trust-task-discovery 0.4 request: the slug globs the answer is narrowed to (absent: every task). */
export const discoveryPayload = (patterns?: string[]): Record<string, unknown> => (patterns === undefined ? {} : { patterns });

// ---- tranche 4 (docs/45): the governance tasks. The actor builds the document the scenario describes, member for member; it never decides who may do what ----
/** The step kinds of the governance tasks and the family each builds a document of (every one at version 0.1 unless the scenario names another). */
export const GOVERNANCE_TASKS: Readonly<Record<string, string>> = {
  "directives-set": "hcp/directives/set", "directives-list": "hcp/directives/list", "directives-remove": "hcp/directives/remove",
  "rules-set": "hcp/rules/set", "rules-list": "hcp/rules/list", "rules-remove": "hcp/rules/remove",
  "context-sources-get": "hcp/context-sources/get", "context-sources-set": "hcp/context-sources/set",
  "management-client-get": "hcp/management-client/get", "management-client-set": "hcp/management-client/set",
  "delegations-list": "hcp/delegations/list", "delegations-end": "hcp/delegations/end",
};
/** What the scenario names for a governance document: its payload members, and the access token where it presents one. */
export const governancePayload = (payload: Record<string, unknown> | undefined, token: string | undefined): Record<string, unknown> => ({ ...(payload ?? {}), ...(token === undefined ? {} : { accessToken: token }) });

// ---- tranche 5 (docs/46): export, import and the chunked transfer. The actor builds the document and the bytes the scenario describes, wrong or right; it never decides ----
/** The step kinds of the export, import and transfer tasks, the family each builds a document of and the version it uses unless the scenario names another. */
export const TRANSFER_TASKS: Readonly<Record<string, { slug: string; version: string }>> = {
  "export": { slug: "hcp/export", version: "0.1" }, "export-initiate": { slug: "hcp/export/initiate", version: "0.1" }, "import": { slug: "hcp/import", version: "0.2" },
  "import-initiate": { slug: "hcp/import/initiate", version: "0.1" }, "import-finalize": { slug: "hcp/import/finalize", version: "0.1" },
  "transfer-get-chunk": { slug: "hcp/transfer/get-chunk", version: "0.1" }, "transfer-put-chunk": { slug: "hcp/transfer/put-chunk", version: "0.1" }, "transfer-end": { slug: "hcp/transfer/end", version: "0.1" },
};
/** One entry of an export the scenario spells (the id, the value and what the scenario wants the import to meet). `pad` adds that many characters to the value. */
export interface FixtureEntry { id: string; value?: string; pad?: number; categories?: string[]; status?: string; version?: number; declarationType?: string; confidence?: string }
/** An HCP export document built from a spec (what an exporting provider would have written), for a scenario to upload or import. */
export interface ExportFixture { entries?: FixtureEntry[]; rules?: Record<string, unknown>[]; directives?: Record<string, unknown>[]; delegations?: Record<string, unknown>[] }
const CTX = "https://hcp.example/contexts/v2";
export function fixtureEntry(e: FixtureEntry): Record<string, unknown> {
  return {
    "@context": [CTX], schema: "https://hcp.example/spec/entry/2.0", id: e.id, type: ["ContextEntry"], subject: { id: "did:web:person.example" },
    content: { profile: "https://hcp.example/spec/content/text", value: `${e.value ?? "Prefers a window seat"}${e.pad === undefined ? "" : ` ${"y".repeat(e.pad)}`}` }, assertion: { declarationType: e.declarationType ?? "person-declared", ...(e.confidence === undefined ? {} : { confidence: e.confidence }) },
    classification: { categories: e.categories ?? ["preferences"] },
    record: { status: e.status ?? "active", version: e.version ?? 1, provenance: { assertedBy: { id: "did:web:person.example", assurance: "authenticated" }, assertedAt: "2026-08-03T07:15:00Z", source: "person-input", submittedByClient: { id: "did:web:client.example", name: "Other Management Client", operator: { id: "did:web:person.example", name: "The person" } }, authorizedUnder: "did:web:client.example", recordedByProvider: "https://other.provider.example", recordedAt: "2026-08-03T07:15:01Z" } },
  };
}
export const exportFixture = (f: ExportFixture): Record<string, unknown> => ({
  "@context": [CTX], type: "ContextExport", schema: "https://hcp.example/spec/export/2.0", subject: { id: "did:web:person.example" }, exportedBy: "https://other.provider.example", exportedAt: "2026-11-25T09:00:02Z",
  entries: (f.entries ?? []).map(fixtureEntry), rules: f.rules ?? [], ...(f.directives === undefined ? {} : { directives: f.directives }), ...(f.delegations === undefined ? {} : { delegations: f.delegations }),
});
/** The digest of one chunk's raw bytes: base64url multibase of the sha2-256 multihash (the backup family's chunk digest). */
export const chunkDigestMultibase = (bytes: Uint8Array): string => `u${Buffer.from([0x12, 0x20, ...createHash("sha256").update(bytes).digest()]).toString("base64url")}`;
export const chunkParts = (bytes: Buffer, size: number): Buffer[] => Array.from({ length: Math.max(1, Math.ceil(bytes.length / size)) }, (_, i) => bytes.subarray(i * size, (i + 1) * size));
/** The import/initiate payload for `bytes`: the manifest the bytes make, with the member the scenario asks to get wrong. */
export function importInitiatePayload(bytes: Buffer, chunkSize: number, o: { badSha?: boolean; badCount?: boolean; fewDigests?: boolean }, extra: Record<string, unknown>): Record<string, unknown> {
  const parts = chunkParts(bytes, chunkSize), digests = parts.map(chunkDigestMultibase);
  return {
    expectedSha256: o.badSha === true ? createHash("sha256").update("not the upload").digest("hex") : createHash("sha256").update(bytes).digest("hex"), expectedSizeBytes: bytes.length,
    chunks: { chunkSize, chunkCount: o.badCount === true ? parts.length + 1 : parts.length, chunkDigests: o.fewDigests === true ? digests.slice(0, -1) : o.badCount === true ? [...digests, chunkDigestMultibase(Buffer.from("extra"))] : digests },
    ...extra,
  };
}

// ---- tranche 7 (docs/48): the onward-sharing report ----
/** What the scenario names for an hcp/shares/report document: the recipient organization, the entry refs (the ones a query returned, or the ones the scenario writes), the purpose and the token. */
export interface ShareReportArgs { token: string; refs: string[]; purpose?: string; domain?: string; name?: string; sharedAt?: string }
export const shareReportPayload = (a: ShareReportArgs): Record<string, unknown> => ({
  recipient: { domain: a.domain ?? "restaurants.example", name: a.name ?? "Example Bistro" }, refs: a.refs, purpose: a.purpose ?? PURPOSE, sharedAt: a.sharedAt ?? nowSeconds(), accessToken: a.token,
});

/** The requestId a site's code carries in the scenarios (22 or more base64url characters, the fetch-request schema's bound; a fixed value because a scenario scans one code). */
export const FETCH_REQUEST_ID = "Zk3p9Qx1Vb7LmN4aRt8UyAeW5cH2";
