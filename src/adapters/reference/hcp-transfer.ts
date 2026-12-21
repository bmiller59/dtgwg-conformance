// SPDX-License-Identifier: Apache-2.0
// The chunked flows of the reference HCP provider (docs/46), composed by hcp-provider.ts: hcp/export 0.1, hcp/export/initiate 0.1, hcp/import 0.1 and 0.2, hcp/import/initiate 0.1, hcp/import/finalize 0.1 and
// hcp/transfer/{get-chunk,put-chunk,end} 0.1. A sibling of hcp-provider.ts, hcp-entries.ts, hcp-audit.ts and hcp-governance.ts only to keep those files readable: like them it imports nothing from
// src/adapters/vti-hcp and nothing of VTI. Every rule is written from the specification text and cited by file and line in the comment of the code that applies it:
//   EXP = vectors/imported/hcp/specs/hcp/export/0.1/spec.md              EXI = .../export/initiate/0.1/spec.md  (it also carries the family's Chunked transfer section: binding, life, audit)
//   IMP = .../import/0.2/spec.md (0.1 is the same but for the completion form)   IMI = .../import/initiate/0.1/spec.md   FIN = .../import/finalize/0.1/spec.md
//   GCH = .../transfer/get-chunk/0.1/spec.md   PCH = .../transfer/put-chunk/0.1/spec.md   END = .../transfer/end/0.1/spec.md   BTS = vectors/imported/hcp/specs/vta/_shared/0.1/backup-transfer.schema.json
// A heading name stands for the section of that spec.md. Where the specification says "pending HCP confirmation" the rule is the reading the specification takes; it is cited with its question number.
// Not modelled (class E, docs/46): the expiry of a transfer and its sliding window, the cap a provider sets and the 14 MiB bound of one document, the rate limit, a delegate as caller (and so a delegate's
// scoped export and import), the completion-only form of import 0.2 (it needs a grant that ended after the commit), a v1 entry's conversion and a credential's verification again, the category list a
// provider holds (the oracle holds the core categories only: a category with a URI scheme is a custom one), an erased entry offered to an import (the import text is silent).
import { createHash, randomBytes } from "node:crypto";
import type { AuditInput } from "./hcp-audit.ts";

type Doc = Record<string, any>;
const isObj = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v);
const iso = (ms: number): string => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(".000Z", "Z");
const uuid = (): string => { const h = randomBytes(16).toString("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const b64u = (b: Uint8Array): string => Buffer.from(b).toString("base64url");
/** The digest of one chunk's raw bytes (BTS ChunkManifest: a sha2-256 multihash, base64url multibase). */
export const chunkDigestOf = (bytes: Uint8Array): string => `u${b64u(new Uint8Array([0x12, 0x20, ...createHash("sha256").update(bytes).digest()]))}`;

const MIN_CHUNK = 16384, MAX_CHUNK = 262144, MAX_CHUNKS = 4096;
/** The cap this provider sets for one transfer (EXI Errors, tooLarge: a smaller cap the provider sets; the cap is its own, class E). */
const CAP_BYTES = 1024 * 1024;
const LIFETIME_MS = 30 * 60_000;

/** Deliberate defects of the chunked flows, each breaking one rule (a model probe in test/hcp-transfer.test.ts and a BH-HCP scenario each; docs/46). */
export const HCP_TRANSFER_MUTANTS = {
  // ---- who may call (EXP, EXI, IMP, IMI Authorization) ----
  exportAnyone: "answers hcp/export for a sender that is not the enrolled Management Client and holds no token (EXP Authorization: any other caller is permissionDenied)",
  exportInitiateAnyone: "stages an export for a sender that is not the enrolled Management Client and holds no token (EXI Authorization: any other issuer is permissionDenied)",
  importAnyone: "runs hcp/import for a sender that is not the enrolled Management Client and holds no token (IMP Authorization: any other caller is permissionDenied)",
  importInitiateAnyone: "opens an import transfer for a sender that is not the enrolled Management Client and holds no token (IMI Authorization: any other issuer is permissionDenied)",
  transferTokenAuthorizes: "lets a Context Client's grant token authorize the export, the import and the opening of a transfer (EXP, IMP Authorization: a grant held by a Context Client never authorizes it, HCP 6.1.9)",
  // ---- what an export holds (EXP Rules carried from HCP, Request) ----
  exportOmitsDeleted: "leaves an entry whose status is deleted out of a default export (EXP Rules carried from HCP, Default content: every status, deleted included, so the person can discover it)",
  exportExcludeDeletedIgnored: "keeps the deleted entries although excludeDeleted was asked (EXP Request: excludeDeleted omits the entries whose status is deleted)",
  exportKeepsErased: "keeps exporting an entry after a hard deletion (EXP Rules carried from HCP, Hard-deleted entries: unrecoverable, MUST NOT be returned under any option)",
  exportVersionsUnasked: "puts the superseded versions into an export that did not ask for them (EXP Response: versions is present only where includeVersions was asked)",
  exportVersionsOmitted: "leaves the superseded versions out of an export that asked for them (EXP Request: includeVersions also returns the superseded versions of each entry)",
  exportAuditUnasked: "puts the audit log into an export that did not ask for it (EXP Response: audit is present only where includeAudit was asked)",
  exportAuditOmitted: "leaves the audit log out of an export that asked for it (EXP Request: includeAudit also returns the audit log)",
  exportOptionsOmitted: "leaves options out of the export (EXP Response, question 42: options is REQUIRED and carries includeVersions and includeAudit, true or false)",
  exportOmitsRules: "leaves the standing rules out of an export (EXP Rules carried from HCP, Default content: the export also carries the Context Subject's standing rules)",
  exportOmitsDirectives: "leaves the directives out of an export (EXP Response: rules, directives and delegations are the Context Subject's)",
  exportOmitsDelegations: "leaves the delegations made for the person out of an export (EXP Rules carried from HCP, Delegations: ended ones included, exported as a record)",
  exportNoEvent: "appends no context.exported event for an export (EXP Rules carried from HCP, Audit: for every export; EXI Chunked transfer, Audit)",
  exportEventPerChunk: "appends a context.exported event for every chunk retrieved (EXI Chunked transfer, Audit: retrieving chunks appends nothing)",
  // ---- the staged export (EXI Response, BTS) ----
  descriptorCountWrong: "states a chunkCount that is not ceil(expectedSizeBytes / chunkSize) (BTS ChunkManifest: chunkCount MUST equal ceil(expectedSizeBytes / chunkSize))",
  descriptorShaWrong: "states an expectedSha256 that is not the hash of the staged bytes (BTS ExpectedSha256: lowercase hex SHA-256 of the whole bundle's bytes)",
  chunkDigestWrong: "states a manifest digest for one chunk that is not the digest of that chunk's bytes (BTS ChunkManifest: the digest of each chunk's raw bytes, in index order)",
  maxChunkSizeIgnored: "stages in chunks of 262144 bytes whatever maxChunkSize the request names (EXI Request: OPTIONAL maxChunkSize; Chunked transfer, the algorithm reused)",
  exportTooLargeStages: "stages an export that cannot be divided into 4096 chunks, with a chunkCount over the bound (EXI Errors, tooLarge: nothing is staged and no event is recorded)",
  exportTooLargeEvent: "records a context.exported event for an export it refuses as tooLarge (EXI Errors, tooLarge: nothing is staged and no event is recorded)",
  // ---- retrieval (GCH, EXI Chunked transfer, Binding) ----
  getChunkConsumes: "serves a chunk once: a second request for the same index is refused (GCH Repeated requests: retrieval is non-consuming)",
  getChunkOutOfRangeServed: "answers an index at or past chunkCount with the last chunk instead of chunkOutOfRange (GCH Errors)",
  getChunkDigestWrong: "restates a digestMultibase that is not the manifest's for the index (GCH Response: digestMultibase restated from the manifest)",
  bindingNotChecked: "answers a later task of a transfer to a VID other than the one that opened it (EXI Chunked transfer, Binding: only for that VID, any other with notFound)",
  unknownBundleDistinct: "refuses a bundleId it does not hold with a different message from the one it gives a transfer of another VID (EXI Chunked transfer, Binding: so that a caller cannot learn which transfers exist)",
  wrongKindServed: "serves a get-chunk for an import transfer and a put-chunk for a staged export (EXI Chunked transfer, Binding: a bundleId of the wrong kind for the task is notFound)",
  laterTaskSchemaSkipped: "answers a later task of a transfer that carries an accessToken (EXI Chunked transfer, Binding: no task after the first carries an access token; the payloads are closed, malformedRequest)",
  authorityNotChecked: "keeps serving a transfer after the Management Client that opened it is no longer enrolled (EXI Chunked transfer, Binding: ends it and refuses later tasks with terminalState)",
  hardDeleteKeepsTransfer: "keeps serving a staged export that holds an entry a hard deletion has since erased (EXI Chunked transfer, Life and cleanup: MUST end every live transfer whose bytes include an entry it hard-deletes)",
  endKeepsServing: "answers hcp/transfer/end but goes on serving the transfer's chunks (END Response: once it has discarded the transfer; EXI Chunked transfer, Life and cleanup)",
  endBindingNotChecked: "ends a transfer for a VID other than the one that opened it (END Authorization: any other VID is notFound)",
  endRepeatFails: "answers a second end of a transfer it still remembers with an error instead of ended true (END Repeated requests)",
  // ---- the import transfer (IMI, PCH, FIN) ----
  manifestNotChecked: "opens an import transfer for a manifest whose chunkCount is not ceil(expectedSizeBytes / chunkSize) or whose digests are not chunkCount (IMI Errors, invalidManifest; BTS ChunkManifest)",
  putDigestUnchecked: "stores a chunk whose bytes do not match the manifest's digest for the index (PCH Errors, digestMismatch: the chunk is not stored)",
  putLengthUnchecked: "stores a chunk whose length is wrong for its index (PCH Errors, digestMismatch: or their length is wrong for the index)",
  putOutOfRangeAccepted: "stores a chunk at an index at or past chunkCount (PCH Errors, chunkOutOfRange)",
  putRepeatFails: "answers a chunk sent again for an index already stored with an error instead of stored false (PCH Repeated requests)",
  putRemainingWrong: "reports a remainingCount that is not the number of chunks still missing (PCH Response: remainingCount)",
  finalizeIncompleteRuns: "runs the import although chunks are missing (FIN Rules, Order: every chunk held, incomplete)",
  finalizeShaUnchecked: "runs the import on assembled bytes that do not match expectedSha256 (FIN Rules, Order, digestMismatch: only then parse and validate)",
  finalizeDigestBeforeIncomplete: "checks the assembled digest before it checks that every chunk is held, so missing chunks are reported as digestMismatch (FIN Rules, Order: transfer, then chunks held, then digest)",
  finalizeTwice: "runs the import again for a transfer already finalized instead of terminalState (FIN Repeated requests: a new finalize document for a transfer already finalized is terminalState)",
  finalizeIgnoresOptions: "runs the import without the dryRun and categoryMap fixed at initiation (IMI Definitions: dryRun and categoryMap are fixed at initiation; FIN Rules, The import is hcp/import/0.2's)",
  finalizeResultNotStaged: "answers finalize with a descriptor whose staged result is not the import's response payload (FIN Rules, The result: the hcp/import/0.2 response payload staged as the bytes of a result transfer)",
  finalizeRefusalKeepsTransfer: "keeps an import transfer open after the assembled document is refused as a whole (EXI Chunked transfer, Life and cleanup; FIN Rules, The import: the transfer is ended)",
  // ---- the import (IMP Rules carried from HCP, Outcomes) ----
  importOverwrites: "overwrites an entry held under the id with different content instead of rejecting it (IMP Rules carried from HCP, Nothing is overwritten; Outcomes)",
  importRejectionDiscloses: "puts the content held under the id into the reason of a rejected outcome (IMP Outcomes: a reason MUST NOT disclose anything the condition forbids)",
  importDuplicateNotSkipped: "imports an exact duplicate of an entry held again, or rejects it, instead of skipping it (IMP Outcomes, skipped: an exact duplicate of an entry it holds)",
  importReinstatesDeleted: "loads an entry whose status is deleted as active (IMP Rules carried from HCP, Deleted stays deleted)",
  importRewritesProvenance: "rewrites the provenance and the declarationType of an imported entry as its own record (IMP Rules carried from HCP, Provenance is preserved; HCP 3.11 invariant 15)",
  importDryRunChanges: "loads the entries although the import was a dry run (IMP Request, dryRun: asks for the outcome for each entry and changes nothing)",
  importDryRunAudits: "appends a context.imported event for a dry run (IMP Rules carried from HCP, Audit: a dry run appends none)",
  importNoEvent: "appends no context.imported event for an import (IMP Rules carried from HCP, Audit: one for each import other than a dry run)",
  importCategoryMapIgnored: "loads an entry with its own category although categoryMap replaces it (IMP Request, categoryMap; Rules carried from HCP, No silent re-categorization)",
  importNoRecategorizedEvent: "records no context.recategorized event for a category categoryMap replaced (IMP Rules carried from HCP, No silent re-categorization)",
  importPartial: "loads the entries although the export holds a standing rule with neither operators nor requires, which is malformedRequest (IMP Request: an export holding one with neither is refused; nothing changes)",
  importOutcomeCountWrong: "answers with fewer outcomes than the export has entries (IMP Response: one outcome for each entry in the export)",
  importRulesNotApplied: "leaves the standing rules in the export unapplied (IMP Rules carried from HCP, Standing rules and delegations: applied as the Context Subject's own)",
  importDirectivesNotApplied: "leaves the directives in the export unapplied (IMP Rules carried from HCP, Standing rules and delegations; Request: directives)",
  importEstablishesDelegations: "establishes the delegations an export carries (IMP Rules carried from HCP, Standing rules and delegations: delegations in the export are not established, HCP 17.2)",
} as const;
export type HcpTransferMutant = keyof typeof HCP_TRANSFER_MUTANTS;
export const HCP_TRANSFER_MUTANT_IDS = Object.keys(HCP_TRANSFER_MUTANTS) as HcpTransferMutant[];

/** The versions of each family the engine serves. */
export const HCP_TRANSFER_SERVED: Readonly<Record<string, readonly string[]>> = {
  "hcp/export": ["0.1"], "hcp/export/initiate": ["0.1"], "hcp/import": ["0.1", "0.2"], "hcp/import/initiate": ["0.1"], "hcp/import/finalize": ["0.1"],
  "hcp/transfer/get-chunk": ["0.1"], "hcp/transfer/put-chunk": ["0.1"], "hcp/transfer/end": ["0.1"],
};

/** What the engine needs of the provider that holds it. */
export interface TransferHost {
  has(mutant: string): boolean;
  now(): number;
  providerId(): string;
  uri(slug: string, version: string): string;
  answer(req: Doc, type: string, payload: unknown): Doc;
  error(req: Doc, code: string, message: string, retryable?: boolean, details?: Doc): Doc;
  denied(req: Doc, why: string): Doc;
  malformed(req: Doc): Doc;
  payloadOk(req: Doc, uri: string): boolean;
  /** A Context Client's grant token: "grant" when it evidences a grant (the caller is refused either way), else the refusal. */
  tokenCheck(req: Doc, token: unknown): "grant" | Doc;
  isManagementClient(did: string): boolean;
  /** The person's data an export holds and an import loads. */
  entries: {
    exportEntries(excludeDeleted: boolean, withVersions: boolean): { entries: Doc[]; versions: Doc[] };
    sameAsHeld(id: string, x: Doc): boolean;
    holds(id: string): boolean;
    wholeById(id: string): Doc | undefined;
    loadImported(x: Doc, categories: string[]): void;
    overwrite(id: string, x: Doc): void;
  };
  gov: { exportRules(): Doc[]; exportDirectives(): Doc[]; exportDelegations(): Doc[]; loadRule(r: Doc): boolean; loadDirective(d: Doc): boolean; loadDelegation(d: Doc): void };
  auditEvents(): Doc[];
  audit(e: AuditInput): void;
}

type Kind = "export" | "import" | "result";
interface Transfer {
  id: string; kind: Kind; owner: string; bytes: Buffer; chunkSize: number; digests: string[]; sha: string; size: number; expiresAt: number; ended: boolean; finalized: boolean;
  entryIds: string[]; received: Map<number, Buffer>; dryRun?: boolean; categoryMap?: Doc;
}

export class HcpTransferEngine {
  private readonly h: TransferHost;
  private readonly transfers = new Map<string, Transfer>();
  constructor(host: TransferHost) { this.h = host; }
  reset(): void { this.transfers.clear(); }
  private m(id: HcpTransferMutant): boolean { return this.h.has(id); }
  live(): number { return [...this.transfers.values()].filter((t) => !t.ended).length; }

  // ---- who may call --------------------------------------------------------------------------------------------------------------------------------------
  /**
   * EXP, EXI, IMP, IMI Authorization (question 56): with a token, a Context Client's grant never authorizes the task (HCP 6.1.9: permissionDenied); with none, only the enrolled Management Client's
   * proof. null when allowed.
   */
  private authorize(req: Doc, anyone: HcpTransferMutant): Doc | null {
    if (req.payload.accessToken !== undefined) {
      const t = this.h.tokenCheck(req, req.payload.accessToken);
      if (t !== "grant") return t;
      return this.m("transferTokenAuthorizes") ? null : this.h.denied(req, "a Context Client's grant never authorizes a governance task");
    }
    if (this.h.isManagementClient(String(req.issuer)) || this.m(anyone)) return null;
    return this.h.denied(req, "not the management client");
  }
  private fail(req: Doc, slug: string, local: string, message: string): Doc { return this.h.error(req, `${slug}:${local}`, message, false); }

  // ---- the export document -------------------------------------------------------------------------------------------------------------------------------
  /** The export (EXP Response, Rules carried from HCP): `options` echoes the options as true or false; versions and audit are present only where asked. */
  private exportDocument(o: { excludeDeleted: boolean; includeVersions: boolean; includeAudit: boolean }): Doc {
    const got = this.h.entries.exportEntries(o.excludeDeleted, o.includeVersions || this.m("exportVersionsUnasked"));
    const versions = (o.includeVersions && !this.m("exportVersionsOmitted")) || this.m("exportVersionsUnasked");
    return {
      "@context": ["https://hcp.example/contexts/v2"], type: "ContextExport", schema: "https://hcp.example/spec/export/2.0", subject: { id: "hcp-sub-oracle" }, exportedBy: `https://${this.h.providerId().replace(/^did:[a-z]+:/, "")}`, exportedAt: iso(this.h.now()),
      ...(this.m("exportOptionsOmitted") ? {} : { options: { excludeDeleted: o.excludeDeleted, includeVersions: o.includeVersions, includeAudit: o.includeAudit } }),
      entries: got.entries,
      ...(versions || (o.includeVersions && this.m("exportVersionsOmitted")) ? { versions: this.m("exportVersionsOmitted") ? [] : got.versions } : {}),
      rules: this.m("exportOmitsRules") ? [] : this.h.gov.exportRules(),
      ...(this.m("exportOmitsDirectives") ? {} : { directives: this.h.gov.exportDirectives() }),
      ...(this.m("exportOmitsDelegations") ? {} : { delegations: this.h.gov.exportDelegations() }),
      ...((o.includeAudit && !this.m("exportAuditOmitted")) || this.m("exportAuditUnasked") ? { audit: this.h.auditEvents() } : {}),
    };
  }
  private recordExport(req: Doc, o: Doc): void {
    if (this.m("exportNoEvent")) return;
    this.h.audit({ type: "context.exported", initiator: { role: "management-client", id: String(req.issuer) }, data: { options: { excludeDeleted: o.excludeDeleted, includeVersions: o.includeVersions, includeAudit: o.includeAudit } } });
  }
  private options(p: Doc): { excludeDeleted: boolean; includeVersions: boolean; includeAudit: boolean } { return { excludeDeleted: p.excludeDeleted === true, includeVersions: p.includeVersions === true, includeAudit: p.includeAudit === true }; }

  /** hcp/export 0.1. */
  export(req: Doc): Doc {
    const uri = this.h.uri("hcp/export", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const no = this.authorize(req, "exportAnyone");
    if (no !== null) return no;
    const o = this.options(req.payload);
    const doc = this.exportDocument(o);
    // EXP Export size: the export is carried in one document of at most 14 MiB, otherwise hcp/export:tooLarge and no event
    if (Buffer.byteLength(JSON.stringify(doc)) > 14 * 1024 * 1024) return this.fail(req, "hcp/export", "tooLarge", "The export exceeds the size this task can carry.");
    this.recordExport(req, o);
    return this.h.answer(req, `${uri}#response`, { export: doc });
  }

  /** hcp/export/initiate 0.1 (EXI Request, Response, Errors). */
  exportInitiate(req: Doc): Doc {
    const uri = this.h.uri("hcp/export/initiate", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const no = this.authorize(req, "exportInitiateAnyone");
    if (no !== null) return no;
    const o = this.options(req.payload);
    const doc = this.exportDocument(o);
    const bytes = Buffer.from(JSON.stringify(doc), "utf8");
    // EXI Request, maxChunkSize (OPTIONAL): the chunk size the Management Client can take, within 16384 and 262144 (BTS ChunkSize)
    const chunkSize = this.m("maxChunkSizeIgnored") ? MAX_CHUNK : Math.min(typeof req.payload.maxChunkSize === "number" ? req.payload.maxChunkSize : MAX_CHUNK, MAX_CHUNK);
    // EXI Errors, tooLarge: the export cannot be divided into at most 4096 chunks of that size, or exceeds the provider's cap; nothing is staged and no event is recorded
    if ((bytes.length > chunkSize * MAX_CHUNKS || bytes.length > CAP_BYTES) && !this.m("exportTooLargeStages")) {
      if (this.m("exportTooLargeEvent")) this.recordExport(req, o);
      return this.fail(req, "hcp/export/initiate", "tooLarge", "The export cannot be staged within the chunk bounds.");
    }
    // EXI Response: the provider answers once the export is staged and context.exported is recorded
    this.recordExport(req, o);
    const t = this.stage("export", String(req.issuer), bytes, chunkSize);
    t.entryIds = [...doc.entries, ...(doc.versions ?? [])].map((e: Doc) => String(e.id));
    return this.h.answer(req, `${uri}#response`, { descriptor: this.descriptor(t) });
  }

  private stage(kind: Kind, owner: string, bytes: Buffer, chunkSize: number): Transfer {
    const count = Math.max(1, Math.ceil(bytes.length / chunkSize));
    const digests = Array.from({ length: count }, (_, i) => chunkDigestOf(bytes.subarray(i * chunkSize, (i + 1) * chunkSize)));
    if (this.m("chunkDigestWrong") && kind === "export") digests[0] = chunkDigestOf(Buffer.from("not the chunk"));
    const t: Transfer = { id: uuid(), kind, owner, bytes, chunkSize, digests, sha: createHash("sha256").update(bytes).digest("hex"), size: bytes.length, expiresAt: this.h.now() + LIFETIME_MS, ended: false, finalized: false, entryIds: [], received: new Map() };
    this.transfers.set(t.id, t);
    return t;
  }
  /** The descriptor (EXI Response, BTS ChunkedDescriptor): the manifest and the whole digest commit the provider to the staged bytes. */
  private descriptor(t: Transfer): Doc {
    const sha = this.m("descriptorShaWrong") && t.kind === "export" ? createHash("sha256").update("x").digest("hex") : t.sha;
    return {
      bundleId: t.id, algorithm: "chunkedTrustTask",
      chunks: { chunkSize: t.chunkSize, chunkCount: this.m("descriptorCountWrong") && t.kind === "export" ? t.digests.length + 1 : t.digests.length, chunkDigests: t.digests },
      expectedSha256: sha, expectedSizeBytes: t.size, expiresAt: iso(t.expiresAt),
    };
  }

  // ---- the transfer's later tasks (EXI Chunked transfer, Binding) ----------------------------------------------------------------------------------------------
  /** The later tasks' own payload check: closed payloads, so an accessToken is malformedRequest (EXI Chunked transfer, Binding: no task after the first carries a token). */
  private checked(req: Doc, slug: string): boolean { return this.h.payloadOk(req, this.h.uri(slug, "0.1")) || (this.m("laterTaskSchemaSkipped") && isObj(req.payload) && typeof req.payload.bundleId === "string"); }
  /**
   * The transfer a later task names for `req.issuer`, or the refusal (EXI Chunked transfer, Binding): a bundleId it does not hold, one held for another VID and one of the wrong kind are the task's notFound, with the one
   * message; then a transfer that has ended, or whose opening authority has (the Management Client no longer enrolled), is terminalState.
   */
  private bound(req: Doc, slug: string, kinds: Kind[]): { t: Transfer } | { refusal: Doc } {
    const t = this.transfers.get(String(req.payload.bundleId));
    const notFound = (known: boolean): { refusal: Doc } => ({ refusal: this.fail(req, slug, "notFound", this.m("unknownBundleDistinct") && !known ? "No such transfer." : "No such live transfer for this sender.") });
    if (t === undefined) return notFound(false);
    if (t.owner !== String(req.issuer) && !this.m("bindingNotChecked")) return notFound(true);
    if (!kinds.includes(t.kind) && !this.m("wrongKindServed")) return notFound(true);
    if (t.ended) return { refusal: this.fail(req, slug, "terminalState", "The transfer has ended.") };
    // EXI Chunked transfer, Life and cleanup: a transfer ends at its expiresAt (the first of transfer/end, expiresAt, the end of the authority); the provider discards what it held and refuses the later tasks
    if (this.h.now() >= t.expiresAt && !this.h.has("transferNeverExpires")) { this.discard(t); return { refusal: this.fail(req, slug, "terminalState", "The transfer has ended.") }; }
    // EXI Chunked transfer, Binding: the provider MUST end a transfer, and refuse its later tasks with terminalState, once the authority that opened it has ended (the enrolment withdrawn)
    if (!this.h.isManagementClient(t.owner) && !this.m("authorityNotChecked")) { this.discard(t); return { refusal: this.fail(req, slug, "terminalState", "The transfer has ended.") }; }
    return { t };
  }
  private discard(t: Transfer): void { t.ended = true; t.bytes = Buffer.alloc(0); t.received.clear(); }

  /** hcp/transfer/get-chunk 0.1. */
  getChunk(req: Doc): Doc {
    const slug = "hcp/transfer/get-chunk";
    if (!this.checked(req, slug)) return this.h.malformed(req);
    const b = this.bound(req, slug, ["export", "result"]);
    if ("refusal" in b) return b.refusal;
    const t = b.t;
    const count = t.digests.length;
    let index = Number(req.payload.index);
    // GCH Errors: index is not below chunkCount: chunkOutOfRange
    if (index >= count) { if (!this.m("getChunkOutOfRangeServed")) return this.fail(req, slug, "chunkOutOfRange", "The index is not below the chunk count."); index = count - 1; }
    // GCH Repeated requests: retrieval is non-consuming, the same index is answered with the same bytes while the transfer is live
    const data = t.bytes.subarray(index * t.chunkSize, (index + 1) * t.chunkSize);
    if (this.m("exportEventPerChunk") && t.kind === "export") this.h.audit({ type: "context.exported", initiator: { role: "management-client", id: t.owner }, data: { options: {} } });
    if (this.m("getChunkConsumes") && this.consumed.has(`${t.id}:${index}`)) return this.fail(req, slug, "notFound", "No such live transfer for this sender.");
    this.consumed.add(`${t.id}:${index}`);
    return this.h.answer(req, `${this.h.uri(slug, "0.1")}#response`, { bundleId: t.id, index, digestMultibase: this.m("getChunkDigestWrong") ? chunkDigestOf(Buffer.from("x")) : t.digests[index], data: b64u(data), expiresAt: iso(t.expiresAt) });
  }
  /** The chunks served once (only the defect getChunkConsumes reads it). */
  private readonly consumed = new Set<string>();

  /** hcp/transfer/end 0.1 (END Authorization, Response, Repeated requests). */
  end(req: Doc): Doc {
    const slug = "hcp/transfer/end";
    if (!this.checked(req, slug)) return this.h.malformed(req);
    const t = this.transfers.get(String(req.payload.bundleId));
    // END Authorization: only the VID that opened it, any other with notFound; ending is permitted even after the opening authority has ended
    if (t === undefined || (t.owner !== String(req.issuer) && !this.m("endBindingNotChecked"))) return this.fail(req, slug, "notFound", "No such live transfer for this sender.");
    // END Repeated requests: ending a transfer of this VID that has already ended succeeds with ended true while the provider still remembers it
    if (t.ended && this.m("endRepeatFails")) return this.fail(req, slug, "notFound", "No such live transfer for this sender.");
    if (!this.m("endKeepsServing")) this.discard(t); else t.finalized = true;
    return this.h.answer(req, `${this.h.uri(slug, "0.1")}#response`, { bundleId: t.id, ended: true });
  }

  /** A hard deletion ends every live export or result transfer whose bytes hold the entry (EXI Chunked transfer, Life and cleanup). */
  onHardDelete(entryId: string): void {
    if (this.m("hardDeleteKeepsTransfer")) return;
    for (const t of this.transfers.values()) if (!t.ended && t.kind !== "import" && t.entryIds.includes(entryId)) this.discard(t);
  }

  // ---- hcp/import and the import transfer ----------------------------------------------------------------------------------------------------------------------
  /** hcp/import 0.1 and 0.2. */
  import(req: Doc, ver: string): Doc {
    const uri = this.h.uri("hcp/import", ver);
    const neither = isObj(req.payload?.export) && Array.isArray(req.payload.export.rules) && req.payload.export.rules.some((r: Doc) => isObj(r) && r.operators === undefined && r.requires === undefined);
    if (!this.h.payloadOk(req, uri) && !(neither && this.m("importPartial"))) return this.h.malformed(req);
    const no = this.authorize(req, "importAnyone");
    if (no !== null) return no;
    const r = this.runImport(req, req.payload.export, req.payload.dryRun === true, isObj(req.payload.categoryMap) ? req.payload.categoryMap : {});
    if (r === "malformed") return this.h.malformed(req);
    return this.h.answer(req, `${uri}#response`, r);
  }
  /**
   * The import (IMP Request, Rules carried from HCP, Outcomes): the whole export is read before anything is written; a standing rule with neither operators nor requires is malformedRequest and nothing
   * changes; one outcome per entry; a dry run changes nothing and appends nothing; otherwise one context.imported event and the rest.
   */
  private runImport(req: Doc, exp: Doc, dryRun: boolean, map: Doc): Doc | "malformed" {
    const rules: Doc[] = Array.isArray(exp.rules) ? exp.rules : [];
    const badRule = rules.some((r) => isObj(r) && r.operators === undefined && r.requires === undefined);
    if (badRule && !this.m("importPartial")) return "malformed";
    const outcomes: Doc[] = [];
    const planned: { x: Doc; categories: string[]; changed: boolean }[] = [];
    const seenHere = new Set<string>();
    for (const x of Array.isArray(exp.entries) ? exp.entries : []) {
      const id = String(x.id);
      if (this.m("importOutcomeCountWrong") && outcomes.length >= 1) break;
      if (seenHere.has(id)) { outcomes.push({ id, outcome: "skipped" }); continue; }
      seenHere.add(id);
      // IMP Outcomes, skipped: a deleted entry the provider chose not to carry (the oracle omits it; Rules carried from HCP, Deleted stays deleted: it either preserves the status or omits the entry)
      if (x.record?.status === "deleted" && !this.m("importReinstatesDeleted")) { outcomes.push({ id, outcome: "skipped" }); continue; }
      const held = this.h.entries.holds(id);
      if (held && this.h.entries.sameAsHeld(id, x) && !this.m("importDuplicateNotSkipped")) { outcomes.push({ id, outcome: "skipped" }); continue; }
      if (held && !this.m("importOverwrites")) {
        // IMP Outcomes, rejected: an id held with different content, and the reason never shows what is held under it
        const shown = this.m("importRejectionDiscloses") ? `id held with different content: ${String(this.h.entries.wholeById(id)?.content?.value ?? "")}` : "id held with different content";
        outcomes.push({ id, outcome: "rejected", reason: shown });
        continue;
      }
      // IMP Rules carried from HCP, No silent re-categorization: categoryMap replaces the categories it names; a category the provider does not hold (the oracle holds the core ones: no URI scheme) and the map does not replace is rejected
      const from: string[] = Array.isArray(x.classification?.categories) ? x.classification.categories : [];
      const to = from.map((c) => (this.m("importCategoryMapIgnored") || typeof map[c] !== "string" ? c : String(map[c])));
      const unheld = to.find((c) => /^[a-z][a-z0-9+.-]*:/i.test(c));
      if (unheld !== undefined) { outcomes.push({ id, outcome: "rejected", reason: "a category this provider does not hold" }); continue; }
      outcomes.push({ id, outcome: "imported" });
      planned.push({ x, categories: to, changed: to.some((c, i) => c !== from[i]) });
    }
    const result: Doc = { outcomes, ...(dryRun ? { dryRun: true } : {}) };
    if (dryRun && !this.m("importDryRunChanges")) { if (this.m("importDryRunAudits")) this.logImport(req, outcomes); return result; }
    // IMP Rules carried from HCP, Audit: one context.imported event for each import other than a dry run, listing each entry's id and outcome
    if (!this.m("importNoEvent")) this.logImport(req, outcomes);
    for (const p of planned) {
      if (this.m("importOverwrites") && this.h.entries.holds(String(p.x.id)) && !this.h.entries.sameAsHeld(String(p.x.id), p.x)) this.h.entries.overwrite(String(p.x.id), p.x);
      else this.h.entries.loadImported(p.x, p.categories);
      // IMP Rules carried from HCP, No silent re-categorization: each replacement is recorded as a context.recategorized event
      if (p.changed && !this.m("importNoRecategorizedEvent")) this.h.audit({ type: "context.recategorized", initiator: { role: "management-client", id: String(req.issuer) }, entryId: String(p.x.id), categories: p.categories });
    }
    // IMP Rules carried from HCP, Standing rules and delegations: standing rules and directives are applied as the Context Subject's own, delegations are not established (HCP 17.2)
    if (!this.m("importRulesNotApplied")) for (const r of rules) if (this.h.gov.loadRule(r)) this.h.audit({ type: "rule.set", initiator: { role: "management-client", id: String(req.issuer) }, data: { ruleId: r.ruleId, setBy: "context-subject" } });
    if (!this.m("importDirectivesNotApplied")) for (const d of Array.isArray(exp.directives) ? exp.directives : []) if (this.h.gov.loadDirective(d)) this.h.audit({ type: "directive.set", initiator: { role: "management-client", id: String(req.issuer) }, data: { directiveId: d.directiveId, setBy: "context-subject" } });
    if (this.m("importEstablishesDelegations")) for (const d of Array.isArray(exp.delegations) ? exp.delegations : []) this.h.gov.loadDelegation(d);
    return result;
  }
  private logImport(req: Doc, outcomes: Doc[]): void { this.h.audit({ type: "context.imported", initiator: { role: "management-client", id: String(req.issuer) }, data: { entries: outcomes.map((o) => ({ id: o.id, outcome: o.outcome })) } }); }

  /** hcp/import/initiate 0.1 (IMI Request, Response, Errors). */
  importInitiate(req: Doc): Doc {
    const uri = this.h.uri("hcp/import/initiate", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const no = this.authorize(req, "importInitiateAnyone");
    if (no !== null) return no;
    const p = req.payload, m = p.chunks;
    // IMI Errors, invalidManifest (BTS ChunkManifest): chunkCount MUST equal ceil(expectedSizeBytes / chunkSize) and chunkDigests MUST have exactly chunkCount items
    if ((m.chunkCount !== Math.ceil(p.expectedSizeBytes / m.chunkSize) || m.chunkDigests.length !== m.chunkCount) && !this.m("manifestNotChecked")) return this.fail(req, "hcp/import/initiate", "invalidManifest", "The manifest is inconsistent.");
    if (p.expectedSizeBytes > CAP_BYTES) return this.fail(req, "hcp/import/initiate", "tooLarge", "The upload is larger than this provider accepts for one import.");
    const t: Transfer = { id: uuid(), kind: "import", owner: String(req.issuer), bytes: Buffer.alloc(0), chunkSize: m.chunkSize, digests: [...m.chunkDigests], sha: String(p.expectedSha256), size: p.expectedSizeBytes, expiresAt: this.h.now() + LIFETIME_MS, ended: false, finalized: false, entryIds: [], received: new Map(), dryRun: p.dryRun === true, ...(isObj(p.categoryMap) ? { categoryMap: p.categoryMap } : {}) };
    this.transfers.set(t.id, t);
    return this.h.answer(req, `${uri}#response`, { bundleId: t.id, expiresAt: iso(t.expiresAt) });
  }

  /** hcp/transfer/put-chunk 0.1 (PCH Authorization, Response, Errors, Repeated requests). */
  putChunk(req: Doc): Doc {
    const slug = "hcp/transfer/put-chunk";
    if (!this.checked(req, slug)) return this.h.malformed(req);
    const b = this.bound(req, slug, ["import"]);
    if ("refusal" in b) return b.refusal;
    const t = b.t, p = req.payload, count = t.digests.length;
    // PCH Errors: index is not below chunkCount: chunkOutOfRange
    if (p.index >= count && !this.m("putOutOfRangeAccepted")) return this.fail(req, slug, "chunkOutOfRange", "The index is not below the chunk count.");
    const data = Buffer.from(String(p.data), "base64url");
    // PCH Errors, digestMismatch: the bytes do not match the manifest's digest for this index, or their length is wrong for the index; the chunk is not stored
    const expectLen = p.index < count - 1 ? t.chunkSize : t.size - (count - 1) * t.chunkSize;
    if ((chunkDigestOf(data) !== t.digests[p.index] || p.digestMultibase !== t.digests[p.index]) && !this.m("putDigestUnchecked")) return this.fail(req, slug, "digestMismatch", "The chunk does not match the manifest.");
    if (data.length !== expectLen && !this.m("putLengthUnchecked")) return this.fail(req, slug, "digestMismatch", "The chunk does not match the manifest.");
    // PCH Repeated requests: a chunk sent again for an index already stored succeeds with stored false and changes nothing
    const again = t.received.has(p.index);
    if (again && this.m("putRepeatFails")) return this.fail(req, slug, "digestMismatch", "The chunk is already stored.");
    if (!again) t.received.set(p.index, data);
    return this.h.answer(req, `${this.h.uri(slug, "0.1")}#response`, { bundleId: t.id, index: p.index, stored: !again, remainingCount: this.m("putRemainingWrong") ? count : count - t.received.size, expiresAt: iso(t.expiresAt) });
  }

  /** hcp/import/finalize 0.1 (FIN Rules: Order, The import is hcp/import/0.2's, The result; Repeated requests). */
  finalize(req: Doc): Doc {
    const slug = "hcp/import/finalize";
    if (!this.checked(req, slug)) return this.h.malformed(req);
    const b = this.bound(req, slug, ["import"]);
    if ("refusal" in b) return b.refusal;
    const t = b.t, count = t.digests.length;
    const assembled = (): Buffer => Buffer.concat(Array.from({ length: count }, (_, i) => t.received.get(i) ?? Buffer.alloc(0)));
    const digestBad = (): boolean => { const a = assembled(); return (a.length !== t.size || createHash("sha256").update(a).digest("hex") !== t.sha) && !this.m("finalizeShaUnchecked"); };
    // FIN Rules, Order: the transfer (above), that every chunk is held (incomplete), the assembled bytes against expectedSizeBytes and expectedSha256 (digestMismatch), and only then parse and run the import
    if (this.m("finalizeDigestBeforeIncomplete") && digestBad()) return this.fail(req, slug, "digestMismatch", "The assembled bytes do not match the committed digest or size.");
    if (t.received.size < count && !this.m("finalizeIncompleteRuns")) return this.fail(req, slug, "incomplete", "Chunks are missing.");
    if (digestBad() && !this.m("finalizeDigestBeforeIncomplete")) return this.fail(req, slug, "digestMismatch", "The assembled bytes do not match the committed digest or size.");
    let exp: unknown;
    try { exp = JSON.parse(assembled().toString("utf8")); } catch { exp = undefined; }
    const refuse = (): Doc => { if (!this.m("finalizeRefusalKeepsTransfer")) this.discard(t); return this.h.malformed(req); };
    if (!isObj(exp) || !this.h.payloadOk({ ...req, payload: { export: exp } }, this.h.uri("hcp/import", "0.2"))) return refuse();
    const r = this.runImport(req, exp, this.m("finalizeIgnoresOptions") ? false : t.dryRun === true, this.m("finalizeIgnoresOptions") ? {} : t.categoryMap ?? {});
    if (r === "malformed") return refuse();
    // FIN Repeated requests and END Repeated requests: finalization ends the transfer; a new finalize document for it is terminalState; the upload's bytes are discarded at once (FIN Rules, The result)
    t.finalized = true;
    if (!this.m("finalizeTwice")) this.discard(t);
    const staged = this.stage("result", t.owner, Buffer.from(JSON.stringify(this.m("finalizeResultNotStaged") ? { outcomes: [] } : r), "utf8"), MAX_CHUNK);
    staged.entryIds = r.outcomes.map((o: Doc) => String(o.id));
    return this.h.answer(req, `${this.h.uri(slug, "0.1")}#response`, { result: this.descriptor(staged) });
  }
}
