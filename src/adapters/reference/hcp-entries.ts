// SPDX-License-Identifier: Apache-2.0
// The entry store and the entries/* tasks of the reference HCP provider (docs/43), composed by hcp-provider.ts: entries/get 0.1 to 0.3, entries/revise 0.1 to 0.3, entries/withdraw
// 0.1 to 0.3, entries/confirm 0.1, entries/hard-delete 0.1, entries/restrict-purposes 0.1, entries/set-categories 0.1 and the entries/query rules that depend on an entry's state
// (disclosure form, directives, status, narrowing, categories). It is a sibling of hcp-provider.ts only to keep that file readable: like it, this file imports nothing from
// src/adapters/vti-hcp and nothing of VTI. Every rule is written from the specification text, cited by file and line in the comment of the code that applies it:
//   GET = vectors/imported/hcp/specs/hcp/entries/get/0.3/spec.md          REV = .../entries/revise/0.3/spec.md        WDR = .../entries/withdraw/0.3/spec.md
//   CNF = .../entries/confirm/0.1/spec.md       HDL = .../entries/hard-delete/0.1/spec.md       RPU = .../entries/restrict-purposes/0.1/spec.md
//   SCT = .../entries/set-categories/0.1/spec.md    QRY = .../entries/query/0.1/spec.md       CRT = .../entries/create/0.2/spec.md
// A heading name stands for the section of that spec.md (Authorization, Request, Response, Errors, Repeated requests, Rules carried from HCP). Where the specification says
// "pending HCP confirmation" the rule is the reading the specification takes; it is cited with its question number.
// Not modelled (a class-D choice of the suite or of the deployment, or not observable from outside): the audit events, delegations, the duplicate-execution record (so
// idConflict and the original-response replay), `version` on get (a past version), evidence, credential ingest, conflicts between entries, the completion-only result form.
import { randomBytes } from "node:crypto";
import type { AuditInput } from "./hcp-audit.ts";

type Doc = Record<string, any>;
const isObj = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v);
const iso = (ms: number): string => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(".000Z", "Z");
const uuid = (): string => { const h = randomBytes(16).toString("hex"); return `urn:uuid:${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const HOUR_MS = 3_600_000;
const canonOf = (v: unknown): unknown => (Array.isArray(v) ? v.map(canonOf) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonOf(v[k])])) : v);

/** Deliberate defects of the entry tasks, each breaking one rule (a model probe in test/hcp-entries.test.ts and a BH-HCP scenario each; docs/43). */
export const HCP_ENTRY_MUTANTS = {
  // ---- entries/create (CRT Request) ----
  createConfidenceUnchecked: "accepts an entries/create whose declarationType is person-declared but whose confidence is not null (CRT Request: confidence is null or absent unless model-inferred; malformedRequest)",
  createPermittedPurposesAccepted: "accepts an entries/create that carries classification.permittedPurposes (CRT Request, question 7: not a create member; malformedRequest)",
  // ---- entries/query (QRY Response) ----
  disclosureLeaksId: "puts the entry's id, subject and record into a disclosure instead of the grant-scoped ref alone (QRY Response: a Disclosure carries a ref instead of the stable id; HCP 7.4)",
  directivesOmitted: "leaves `directives` out of a result to a Context Client (QRY Response, GET Response, question 42: present, empty when none applies)",
  maxEntriesIgnored: "returns more entries than maxEntries (QRY Response: at most the lesser of maxEntries and 20, HCP 7.2)",
  withdrawnStillDisclosed: "keeps disclosing an entry that is withdrawn or rejected (status deleted) (HCP 5.2.5; QRY Response; entries/restrict-purposes Rules: an entry that is not active is not disclosed)",
  restrictIgnored: "ignores the person's permittedPurposes narrowing when it discloses (RPU Rules carried from HCP, Only narrows: an entry may be disclosed for a purpose only where each list present includes it)",
  restrictWidensGrant: "lets a purpose in the person's permittedPurposes list stand in for the grant's approval, so an entries/get for a purpose the grant never approved is served (RPU Rules carried from HCP, Never widens a grant)",
  categoryChangeIgnored: "keeps reaching an entry by the categories it had when it was created, after set-categories changed them (SCT Rules, Scope: applied to every request from the moment of the change)",
  // ---- entries/get ----
  getPurposeOptional: "answers a token-carrying entries/get that names no purpose (GET Request: purpose is REQUIRED with an accessToken; malformedRequest)",
  namingNotExclusive: "accepts a request that names the entry by both ref and entryId, taking the one that fits (GET, REV, WDR Request, question 6: exactly one; malformedRequest)",
  contextClientMayNameById: "lets a Context Client that holds a token name an entry by entryId (GET, REV, WDR Authorization, question 6: permissionDenied)",
  getPurposeNotApproved: "discloses an entry for a purpose the grant does not approve (GET Authorization and Errors: purpose not approved is permissionDenied)",
  getNotActiveDisclosed: "discloses an entry that is not active to a Context Client (GET Errors, not authorized: an entry that is not active is permissionDenied)",
  mcGetActiveOnly: "refuses the Management Client a read of an entry that is not active (GET Authorization: the Management Client reads an entry in any status)",
  mcGetReturnsDisclosure: "answers the Management Client with a Disclosure (a ref, no id) instead of the whole Entry (GET Response: the whole Entry for a Management Client)",
  mcDirectivesNotNull: "answers the Management Client with `directives` as an empty list instead of null (GET Response, question 42: null for a Management Client)",
  getMessageVaries: "puts the reason into the permissionDenied message of a get (GET Errors: one fixed message whatever the reason)",
  // ---- entries/revise ----
  reviseNoVersionCheck: "applies a revision whose expectedVersion is not the current version instead of hcp:versionConflict (REV Errors: version conflict, nothing changed)",
  revisePartialMerge: "merges the revised content into the old content instead of replacing it whole (REV Request: content is the revised content, whole)",
  reviseKeepsVersion: "does not increment the version on a revision (REV Response: the entry, with its version incremented by 1)",
  revisePurposeOptional: "applies a revise 0.3 that names no purpose (REV Request: purpose is REQUIRED; malformedRequest)",
  reviseRejectedAllowed: "lets a Context Client revise an entry whose current version the person rejected (REV Authorization, HCP 3.8, question 9: permissionDenied)",
  reviseNoWriteScope: "lets a Context Client revise an entry under a grant that does not let it write the entry's categories (REV Authorization)",
  // ---- entries/withdraw ----
  withdrawKeepsActive: "answers a withdrawal but leaves the entry's status active (WDR Response: status deleted; HCP 5.2.5)",
  withdrawRepeatFails: "refuses the withdrawal of an entry that is already withdrawn instead of succeeding again (WDR Repeated requests, question 10)",
  withdrawHardDeletes: "removes the entry for good on a withdrawal (WDR Authorization: this task never hard-deletes)",
  withdrawNoWriteScope: "lets a Context Client withdraw an entry under a grant that does not let it write the entry's categories (WDR Authorization)",
  withdrawPurposeOptional: "applies a withdraw 0.3 that names no purpose (WDR Request: purpose is REQUIRED; malformedRequest)",
  withdrawReturnsId: "answers a Context Client's withdrawal with the entry's id instead of the ref it named (WDR Response: a Context Client gets its ref back, never the id)",
  // ---- entries/confirm ----
  confirmAnyone: "confirms or rejects an entry for a sender that is not the enrolled Management Client (CNF Authorization: any other caller is permissionDenied)",
  confirmNoVersionCheck: "records a confirmation although expectedVersion is not the current version (CNF Errors: hcp:versionConflict, nothing changes)",
  rejectKeepsActive: "leaves the entry active when the person rejects it (CNF Rules carried from HCP, Rejecting: appends a rejected record and sets record.status to deleted)",
  confirmAppendsNothing: "answers a confirmation but appends no confirmation record to the version (CNF Rules carried from HCP, The record; Accepting)",
  // ---- entries/hard-delete ----
  hardDeleteAnyone: "hard-deletes an entry for a sender that is not the enrolled Management Client (HDL Authorization: any other caller is permissionDenied)",
  hardDeleteKeepsEntry: "answers a hard deletion but only withdraws the entry, which the Management Client can still read (HDL Rules carried from HCP, Outcome: unrecoverable, never returned again)",
  hardDeleteActiveOnly: "refuses the hard deletion of an entry that is not active, such as a withdrawn one (HDL Rules carried from HCP, Any status: an entry in any status may be hard-deleted)",
  hardDeleteRepeatSucceeds: "answers a second hard deletion of the same entry with a success instead of permissionDenied (HDL Repeated requests: an entry that does not exist is permissionDenied)",
  // ---- entries/restrict-purposes ----
  restrictAnyone: "restricts an entry's purposes for a sender that is not the enrolled Management Client (RPU Authorization)",
  restrictNoVersionCheck: "restricts although expectedVersion is not the current version (RPU Errors: hcp:versionConflict, nothing changes)",
  restrictNullKeepsNarrowing: "treats a null permittedPurposes as no change instead of removing the person's narrowing (RPU Request and Rules, Removing the narrowing)",
  restrictEmptyAsNull: "treats an empty permittedPurposes list as null (no limit) instead of permitting no purpose (RPU Request: an empty list is distinct from null)",
  // ---- entries/set-categories ----
  setCategoriesAnyone: "changes an entry's categories for a sender that is not the enrolled Management Client (SCT Authorization)",
  setCategoriesNoVersionCheck: "changes the categories although expectedVersion is not the current version (SCT Errors: hcp:versionConflict, nothing changes)",
  setCategoriesAppends: "adds the new categories to the old ones instead of replacing the list whole (SCT Request: categories replaces the old list whole)",
} as const;
export type HcpEntryMutant = keyof typeof HCP_ENTRY_MUTANTS;
export const HCP_ENTRY_MUTANT_IDS = Object.keys(HCP_ENTRY_MUTANTS) as HcpEntryMutant[];

/** The versions of each entries/* family the model serves. */
export const HCP_ENTRY_SERVED: Readonly<Record<string, readonly string[]>> = {
  "hcp/entries/get": ["0.1", "0.2", "0.3"], "hcp/entries/revise": ["0.1", "0.2", "0.3"], "hcp/entries/withdraw": ["0.1", "0.2", "0.3"], "hcp/entries/confirm": ["0.1"],
  "hcp/entries/hard-delete": ["0.1"], "hcp/entries/restrict-purposes": ["0.1"], "hcp/entries/set-categories": ["0.1"],
};

/** What the entry tasks need of the provider that holds them (the grant a token evidences, the framework's answers). */
export interface EntryGrant { grantId: string; client: string; access: Doc[]; categories: Set<string>; purposes: Set<string>; expiresAt: number | null }
export interface EntryHost {
  has(mutant: string): boolean;
  now(): number;
  uri(slug: string, version: string): string;
  answer(req: Doc, type: string, payload: unknown): Doc;
  error(req: Doc, code: string, message: string, retryable?: boolean, details?: Doc): Doc;
  denied(req: Doc, reason: string): Doc;
  malformed(req: Doc): Doc;
  payloadOk(req: Doc, uri: string): boolean;
  /** The grant a token evidences, or the refusal (hcp:invalidToken for an unknown or revoked token, permissionDenied for a token issued to another client). */
  grantOfToken(req: Doc, token: unknown): EntryGrant | Doc;
  isManagementClient(did: string): boolean;
  disclosedUnder(grantId: string, n: number): void;
  /** Append an event to the audit log (hcp-audit.ts; HCP 8.1). */
  audit(event: AuditInput): void;
  /** An entry was hard-deleted (the transfer engine ends every live transfer whose bytes hold it: export/initiate, Chunked transfer, Life and cleanup). */
  erased?(entryId: string, entry: unknown): void;
}

interface Entry {
  id: string; seq: number; schema: string; subject: Doc; content: Doc; assertion: Doc; provenance: Doc; categories: string[]; created: string[];
  permittedPurposes: string[] | null; status: "active" | "deleted"; version: number; confirmations: Doc[]; recordedAt: number;
  /** The superseded versions (whole entries as they stood), oldest first: what an export holds under includeVersions (export 0.1 Request, includeVersions). */
  history: Doc[];
}

export class HcpEntryEngine {
  private readonly entries: Entry[] = [];
  /** The ids of the entries a hard deletion erased (HDL: unrecoverable; an import refuses them). */
  private readonly erased = new Set<string>();
  private seq = 0;
  private readonly h: EntryHost;
  constructor(host: EntryHost) { this.h = host; }
  reset(): void { this.entries.length = 0; this.erased.clear(); }
  private m(id: HcpEntryMutant | string): boolean { return this.h.has(id); }
  count(): number { return this.entries.length; }

  /** Store a created entry (entries/create): the provider assigns id, status active and version 1 (CRT Request: the provider assigns them and never takes them from a request). */
  insert(payload: Doc, issuer: string, grantId: string | null, now: number): Entry {
    const cats: string[] = payload.classification?.categories ?? [];
    const e: Entry = {
      id: uuid(), seq: ++this.seq, schema: payload.schema, subject: payload.subject, content: payload.content, assertion: payload.assertion, categories: [...cats], created: [...cats],
      provenance: { ...(payload.record?.provenance ?? {}), assertedBy: payload.record?.provenance?.assertedBy ?? { id: payload.subject?.id ?? "hcp-sub-oracle", assurance: "authenticated" }, assertedAt: iso(now), submittedByClient: { id: issuer, name: issuer, operator: { id: "operator.example", name: "Oracle operator" } }, authorizedUnder: grantId ?? "management-client", recordedByProvider: "oracle", recordedAt: iso(now) },
      permittedPurposes: null, status: "active", version: 1, confirmations: [], recordedAt: now, history: [],
    };
    this.entries.push(e);
    return e;
  }

  // ---- export and import (docs/46, hcp-transfer.ts) -------------------------------------------------------------------------------------------------------------
  /** The entries an export holds (export 0.1 Rules carried from HCP, Default content): the current version of every entry not hard-deleted, whatever its status, oldest first; `excludeDeleted` leaves out those whose status is deleted; the superseded versions where asked. */
  exportEntries(excludeDeleted: boolean, withVersions: boolean): { entries: Doc[]; versions: Doc[] } {
    const held = this.entries.filter((e) => !(excludeDeleted && e.status === "deleted" && !this.m("exportExcludeDeletedIgnored")) && !(e.status === "deleted" && this.m("exportOmitsDeleted")));
    const stale = this.m("exportKeepsErased") ? [...this.kept] : [];
    return { entries: [...held.map((e) => this.exported(e)), ...stale], versions: withVersions ? this.entries.filter((e) => held.includes(e)).flatMap((e) => e.history.map((h) => ({ "@context": ["https://hcp.example/contexts/v2"], ...h }))) : [] };
  }
  private readonly kept: Doc[] = [];
  /** The Entry as an export carries it (HCP 4.2: the whole entry, each with its status). */
  private exported(e: Entry): Doc { return { "@context": ["https://hcp.example/contexts/v2"], ...this.wholeEntry(e) }; }
  /** The ids of the entries an export holds now (for the transfer to end when one is erased). */
  holds(id: string): boolean { return this.entries.some((e) => e.id === id); }
  /** Was the entry erased by a hard deletion. */
  wasErased(id: string): boolean { return this.erased.has(id); }
  /** The entry the provider holds under an id, as the Management Client reads it (undefined when none). */
  wholeById(id: string): Doc | undefined { const e = this.entries.find((x) => x.id === id); return e === undefined ? undefined : this.wholeEntry(e); }
  /** Does the provider hold this entry's content (an exact duplicate: the same content, assertion, categories, version and status, import 0.2 Outcomes, skipped). */
  sameAsHeld(id: string, x: Doc): boolean {
    const e = this.entries.find((y) => y.id === id);
    return e !== undefined && JSON.stringify(canonOf([e.schema, e.content, e.assertion, e.categories, e.version, e.status])) === JSON.stringify(canonOf([x.schema, x.content, x.assertion, x.classification?.categories ?? [], x.record?.version ?? 1, x.record?.status ?? "active"]));
  }
  /** Load an imported entry as exported: id, version, status, assertion and provenance (confirmations included) preserved (import 0.2 Rules carried from HCP, Provenance is preserved), the categories as the import settled them. */
  loadImported(x: Doc, categories: string[]): void {
    const { confirmations, ...provenance } = (x.record?.provenance ?? {}) as Doc;
    const keepsOwn = this.m("importRewritesProvenance");
    const e: Entry = {
      id: x.id, seq: ++this.seq, schema: x.schema, subject: x.subject, content: x.content, assertion: keepsOwn ? { ...x.assertion, declarationType: "person-declared" } : x.assertion, categories: [...categories], created: [...categories],
      provenance: keepsOwn ? { source: "person-input", assertedBy: { id: "importer", assurance: "authenticated" }, assertedAt: iso(this.h.now()) } : provenance, permittedPurposes: x.classification?.permittedPurposes ?? null,
      status: this.m("importReinstatesDeleted") ? "active" : (x.record?.status ?? "active"), version: x.record?.version ?? 1, confirmations: Array.isArray(confirmations) ? confirmations : [], recordedAt: this.h.now(), history: [],
    };
    this.entries.push(e);
  }
  /** Replace the content of a held entry (the defect importOverwrites). */
  overwrite(id: string, x: Doc): void { const e = this.entries.find((y) => y.id === id); if (e !== undefined) { e.content = x.content; e.assertion = x.assertion; e.version = x.record?.version ?? e.version; } }
  /** Keep a copy of an erased entry that an export wrongly still holds (the defect exportKeepsErased). */
  keepCopy(e: unknown): void { this.kept.push({ "@context": ["https://hcp.example/contexts/v2"], ...this.wholeEntry(e as Entry) }); }

  // ---- shapes -----------------------------------------------------------------------------------------------------------------------------------------------
  /** The whole Entry (a Management Client's view; GET Response). */
  wholeEntry(e: Entry): Doc {
    return {
      schema: e.schema, id: e.id, type: ["ContextEntry"], subject: e.subject, content: e.content, assertion: e.assertion,
      classification: { categories: e.categories, ...(e.permittedPurposes === null ? {} : { permittedPurposes: e.permittedPurposes }) },
      record: { status: e.status, version: e.version, provenance: { ...e.provenance, ...(e.confirmations.length === 0 ? {} : { confirmations: e.confirmations }) } },
    };
  }
  /** The grant-scoped ref of an entry (HCP 7.4: it differs under every other grant, so two clients cannot join their copies on it). */
  refOf(e: Entry, g: EntryGrant): string { return `ref-${e.seq}-${g.grantId.slice(-6)}`; }
  /** A Disclosure (QRY Response, GET Response): a grant-scoped ref instead of the id, the version, the standing and a use limit; no subject and no record. */
  disclosure(e: Entry, g: EntryGrant): Doc {
    const t = this.h.now();
    const last = e.confirmations.at(-1);
    const d: Doc = {
      ref: this.refOf(e, g), version: e.version, content: e.content, assertion: e.assertion,
      classification: { categories: e.categories.filter((c) => g.categories.has(c)), ...(e.permittedPurposes === null ? {} : { permittedPurposes: e.permittedPurposes }) },
      standing: { assurance: "authenticated", confirmed: last?.disposition === "confirmed" }, useUntil: iso(g.expiresAt === null ? t + HOUR_MS : Math.min(t + HOUR_MS, g.expiresAt)),
    };
    if (this.m("disclosureLeaksId")) { d.id = e.id; d.subject = e.subject; d.record = { status: e.status, version: e.version }; }
    return d;
  }

  // ---- reach ------------------------------------------------------------------------------------------------------------------------------------------------
  private categoriesOf(e: Entry): string[] { return this.m("categoryChangeIgnored") ? e.created : e.categories; }
  /** A grant covers the entry when it covers any one of the entry's categories (SCT Rules carried from HCP, Scope). */
  private covers(e: Entry, g: EntryGrant): boolean { return this.categoriesOf(e).some((c) => g.categories.has(c)); }
  /** May the entry be disclosed to the grant for `purpose`: active (HCP 5.2.5), the grant approves the purpose, and each list present includes it (RPU Rules, Only narrows). */
  private disclosable(e: Entry, g: EntryGrant, purpose: string): boolean {
    if (e.status !== "active" && !this.m("withdrawnStillDisclosed")) return false;
    if (!g.purposes.has(purpose)) return false;
    if (e.permittedPurposes !== null && !e.permittedPurposes.includes(purpose) && !this.m("restrictIgnored")) return false;
    return this.covers(e, g);
  }

  // ---- entries/query (QRY) ------------------------------------------------------------------------------------------------------------------------------------
  /** The entries a query discloses under a grant: at most the lesser of maxEntries (default 5) and 20, never padded (QRY Response, HCP 7.2); the relevance method is the provider's (a lexical match). */
  query(g: EntryGrant, purpose: string, searched: string[], text: string, maxEntries: unknown, sink?: (disclosed: { entryId: string; version: number; useUntil: string; ref: string }[]) => void): Doc[] {
    const limit = this.m("maxEntriesIgnored") ? 20 : Math.min(typeof maxEntries === "number" ? maxEntries : 5, 20);
    const words = text.toLowerCase().split(/\s+/).filter((w) => w !== "");
    const hits = this.entries.filter((e) => this.disclosable(e, g, purpose) && this.categoriesOf(e).some((c) => searched.includes(c)) && words.some((w) => String(e.content?.value ?? "").toLowerCase().includes(w))).slice(0, limit);
    if (hits.length > 0) this.h.disclosedUnder(g.grantId, hits.length);
    const docs = hits.map((e) => this.disclosure(e, g));
    sink?.(hits.map((e, i) => ({ entryId: e.id, version: e.version, useUntil: String(docs[i]!.useUntil), ref: String(docs[i]!.ref) })));
    return docs;
  }

  // ---- the shared naming and authority rules (GET, REV, WDR Authorization and Request) --------------------------------------------------------------------------
  /**
   * Which entry a get, revise or withdraw names, and for whom: `{ entry, grant }` (grant null for a Management Client), or the refusal. Order: the shape of the request (exactly
   * one of ref and entryId: both or neither is malformedRequest, question 6), then who the caller is (a token's grant, or the enrolled Management Client without one), then the entry
   * (one that does not exist or is outside the caller's scope is permissionDenied, one fixed message).
   */
  private target(req: Doc): { entry: Entry | undefined; grant: EntryGrant | null } | Doc {
    const p = req.payload;
    if ((p.ref !== undefined) === (p.entryId !== undefined) && !(this.m("namingNotExclusive") && p.ref !== undefined && p.entryId !== undefined)) return this.h.malformed(req);
    if (p.accessToken === undefined) {
      // GET, REV, WDR Authorization (question 56): with no token only the enrolled Management Client, by its proof, and it names the entry by entryId; a ref exists only under a grant (HCP 7.4)
      if (!this.h.isManagementClient(String(req.issuer))) return this.denied(req, "not the management client");
      if (p.entryId === undefined) return this.denied(req, "a ref names an entry only under a grant");
      return { entry: this.entries.find((e) => e.id === p.entryId), grant: null };
    }
    const found = this.h.grantOfToken(req, p.accessToken);
    if (!("grantId" in found)) return found;
    const g = found as EntryGrant;
    // a Context Client that names the entry by entryId is refused with permissionDenied (question 6)
    if (p.entryId !== undefined && !(this.m("contextClientMayNameById") && this.entries.some((e) => e.id === p.entryId && this.covers(e, g)))) return this.denied(req, "a Context Client names an entry by ref");
    const e = p.ref === undefined ? this.entries.find((x) => x.id === p.entryId) : this.entries.find((x) => this.refOf(x, g) === p.ref);
    return { entry: e, grant: g };
  }
  private denied(req: Doc, reason: string): Doc { return this.h.denied(req, reason); }
  /** The write categories of a grant: the categories of every access detail that grants `write` (REV, WDR Authorization: the grant MUST let the caller write the entry's categories). */
  private writes(g: EntryGrant): string[] { return g.access.filter((a: Doc) => Array.isArray(a.actions) && a.actions.includes("write")).flatMap((a: Doc) => a.categories ?? []); }
  private tooLate(req: Doc, e: Entry): Doc { void e; return this.h.error(req, "hcp:versionConflict", "The expected version is not the current version.", false); }

  // ---- entries/get (GET) -----------------------------------------------------------------------------------------------------------------------------------
  get(req: Doc, ver: string): Doc {
    const uri = this.h.uri("hcp/entries/get", ver);
    // GET 0.3 Request: purpose is REQUIRED in a request that carries accessToken, which the schema does not check; a token-carrying request without it is malformedRequest
    const checked = ver === "0.3" && req.payload?.accessToken !== undefined && req.payload.purpose === undefined && this.m("getPurposeOptional") ? { ...req, payload: { ...req.payload, purpose: "https://purposes.example/any" } } : req;
    if (!this.h.payloadOk(checked, uri)) return this.h.malformed(req);
    if (ver === "0.3" && req.payload.accessToken !== undefined && req.payload.purpose === undefined && !this.m("getPurposeOptional")) return this.h.malformed(req);
    const t = this.target(req);
    if (!("entry" in t)) return t;
    const { entry: e, grant: g } = t as { entry: Entry | undefined; grant: EntryGrant | null };
    const retrievalId = uuid();
    const out = (entry: Doc, directives: unknown): Doc => this.h.answer(req, `${uri}#response`, { entry, retrievalId, minimization: { method: "none" }, directives, respondedAt: iso(this.h.now()) });
    if (g === null) {
      // GET Authorization: the Management Client reads an entry of the Authorizing Principal in any status, as the whole Entry, with directives null (question 42)
      if (e === undefined || (e.status !== "active" && this.m("mcGetActiveOnly"))) return this.denied(req, "no such entry");
      const whole = this.m("mcGetReturnsDisclosure") ? { ref: `ref-${e.seq}`, version: e.version, content: e.content, assertion: e.assertion, classification: { categories: e.categories }, standing: { assurance: "authenticated", confirmed: false }, useUntil: iso(this.h.now() + HOUR_MS) } : this.wholeEntry(e);
      return out(whole, this.m("mcDirectivesNotNull") ? [] : null);
    }
    // GET Errors, not authorized: an entry that does not exist, is outside the caller's scope, whose ref belongs to another grant, that is not active, or for which purpose is not approved; one fixed message
    const why = e === undefined ? "no such entry" : !this.covers(e, g) ? "outside the grant" : e.status !== "active" && !this.m("getNotActiveDisclosed") ? "not active" : !g.purposes.has(req.payload.purpose) && !this.m("getPurposeNotApproved") && !(this.m("restrictWidensGrant") && (e.permittedPurposes ?? []).includes(req.payload.purpose)) ? "purpose not approved" : e.permittedPurposes !== null && !e.permittedPurposes.includes(req.payload.purpose) && !this.m("restrictIgnored") ? "narrowed" : null;
    if (why !== null || e === undefined) return this.m("getMessageVaries") ? this.h.error(req, "permissionDenied", `The request is not permitted. (${why ?? "none"})`) : this.denied(req, why ?? "no such entry");
    this.h.disclosedUnder(g.grantId, 1);
    const d = this.disclosure(e, g);
    // GET Side effects (0.3:39): the provider appends a context.read audit event for a get under a grant, naming the entry by its id (ARD Rules carried from HCP, Entries by id)
    this.h.audit({ type: "context.read", initiator: { role: "context-client", id: g.client }, client: g.client, grantId: g.grantId, categories: e.categories.filter((c) => g.categories.has(c)), purpose: req.payload.purpose ?? null, retrievalId, disclosed: [{ entryId: e.id, version: e.version, useUntil: String(d.useUntil), ref: String(d.ref) }] });
    return out(d, this.m("directivesOmitted") ? undefined : []);
  }

  // ---- entries/revise (REV) --------------------------------------------------------------------------------------------------------------------------------
  revise(req: Doc, ver: string): Doc {
    const uri = this.h.uri("hcp/entries/revise", ver);
    // REV 0.3 Request: purpose is REQUIRED; a missing or malformed one is malformedRequest
    const checked = ver === "0.3" && req.payload?.purpose === undefined && this.m("revisePurposeOptional") ? { ...req, payload: { ...req.payload, purpose: "https://purposes.example/any" } } : req;
    if (!this.h.payloadOk(checked, uri)) return this.h.malformed(req);
    const t = this.target(req);
    if (!("entry" in t)) return t;
    const { entry: e, grant: g } = t as { entry: Entry | undefined; grant: EntryGrant | null };
    if (e === undefined) return this.denied(req, "no such entry");
    if (g !== null) {
      // REV Authorization: the grant MUST let the caller write the entry's categories, and the entry is one disclosed to it under the same grant
      if (!this.covers(e, g)) return this.denied(req, "outside the grant");
      if (!e.categories.every((c) => this.writes(g).includes(c)) && !this.m("reviseNoWriteScope")) return this.denied(req, "category not writable");
      // REV 0.3 Authorization (HCP 6.1.5.2): the purpose must be one the grant approves
      if (ver === "0.3" && !g.purposes.has(req.payload.purpose)) return this.denied(req, "purpose not approved");
      // REV Authorization, question 9: a Context Client MUST NOT revise an entry whose current version the person rejected
      if (e.confirmations.at(-1)?.disposition === "rejected" && !this.m("reviseRejectedAllowed")) return this.denied(req, "rejected version");
    }
    // REV Errors: expectedVersion is not the current version -> hcp:versionConflict, retryable false, nothing changed; authorization is checked first
    if (req.payload.expectedVersion !== e.version && !this.m("reviseNoVersionCheck")) return this.tooLate(req, e);
    // REV Request: content is the revised content, whole; the new version starts with no confirmations (HCP 3.8); an omitted declarationType means unchanged
    e.history.push(this.wholeEntry(e));
    e.content = this.m("revisePartialMerge") ? { ...e.content, ...req.payload.content } : req.payload.content;
    if (isObj(req.payload.assertion)) e.assertion = { ...e.assertion, ...req.payload.assertion };
    if (!this.m("reviseKeepsVersion")) e.version += 1;
    e.confirmations = [];
    // REV Side effects (0.3:37): a new version is stored and the provider appends a context.revised audit event
    this.h.audit({ type: "context.revised", initiator: g === null ? { role: "management-client", id: String(req.issuer) } : { role: "context-client", id: g.client }, ...(g === null ? {} : { client: g.client, grantId: g.grantId }), entryId: e.id, categories: [...e.categories], purpose: req.payload.purpose ?? null });
    // REV Response: the entry, a Disclosure for a Context Client (its ref unchanged), otherwise the whole Entry
    return this.h.answer(req, `${uri}#response`, { entry: g === null ? this.wholeEntry(e) : this.disclosure(e, g) });
  }

  // ---- entries/withdraw (WDR) ------------------------------------------------------------------------------------------------------------------------------
  withdraw(req: Doc, ver: string): Doc {
    const uri = this.h.uri("hcp/entries/withdraw", ver);
    const checked = ver === "0.3" && req.payload?.purpose === undefined && this.m("withdrawPurposeOptional") ? { ...req, payload: { ...req.payload, purpose: "https://purposes.example/any" } } : req;
    if (!this.h.payloadOk(checked, uri)) return this.h.malformed(req);
    const t = this.target(req);
    if (!("entry" in t)) return t;
    const { entry: e, grant: g } = t as { entry: Entry | undefined; grant: EntryGrant | null };
    if (e === undefined) return this.denied(req, "no such entry");
    if (g !== null) {
      // WDR Authorization: the entry MUST be one the grant lets the caller write; WDR 0.3 Request (HCP 6.1.5.2): the purpose is one the grant approves
      if (!this.covers(e, g) || (!e.categories.every((c) => this.writes(g).includes(c)) && !this.m("withdrawNoWriteScope"))) return this.denied(req, "category not writable");
      if (ver === "0.3" && !g.purposes.has(req.payload.purpose)) return this.denied(req, "purpose not approved");
    }
    // WDR Response and Repeated requests (question 10): status deleted; a new document withdrawing a deleted entry succeeds with the same result. This task never hard-deletes
    if (e.status === "deleted" && this.m("withdrawRepeatFails")) return this.denied(req, "already withdrawn");
    if (!this.m("withdrawKeepsActive")) e.status = "deleted";
    if (this.m("withdrawHardDeletes")) this.entries.splice(this.entries.indexOf(e), 1);
    // WDR Side effects (0.3:37): the entry's status becomes deleted and the provider appends a context.withdrawn audit event
    this.h.audit({ type: "context.withdrawn", initiator: g === null ? { role: "management-client", id: String(req.issuer) } : { role: "context-client", id: g.client }, ...(g === null ? {} : { client: g.client, grantId: g.grantId }), entryId: e.id, categories: [...e.categories], purpose: req.payload.purpose ?? null });
    // WDR Response: the entry as the caller named it (a Context Client gets its ref back, never the id), status deleted, respondedAt; hardDeleted is always false
    const named = g === null ? { entryId: e.id } : this.m("withdrawReturnsId") ? { entryId: e.id } : { ref: this.refOf(e, g) };
    return this.h.answer(req, `${uri}#response`, { ...named, status: "deleted", hardDeleted: false, respondedAt: iso(this.h.now()) });
  }

  // ---- the governance tasks: confirm, hard-delete, restrict-purposes, set-categories (CNF, HDL, RPU, SCT) --------------------------------------------------------------
  /**
   * Authorization shared by the four governance tasks: only a Management Client acting for the Authorizing Principal; without a token its proof (question 56); a Context Client's
   * token is not a Management Client's, so it is refused with permissionDenied (after the token itself is checked: a revoked token is hcp:invalidToken).
   */
  private governance(req: Doc, anyone: HcpEntryMutant): Doc | null {
    if (req.payload.accessToken !== undefined) { const g = this.h.grantOfToken(req, req.payload.accessToken); return "grantId" in g ? this.denied(req, "a Context Client token") : g; }
    if (!this.h.isManagementClient(String(req.issuer)) && !this.m(anyone)) return this.denied(req, "not the management client");
    return null;
  }
  private govEntry(req: Doc): Entry | undefined { return this.entries.find((e) => e.id === req.payload.entryId); }

  confirm(req: Doc): Doc {
    const uri = this.h.uri("hcp/entries/confirm", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const refused = this.governance(req, "confirmAnyone");
    if (refused !== null) return refused;
    const e = this.govEntry(req);
    // CNF Errors: the entry does not exist (including a hard-deleted one) is permissionDenied, one fixed message
    if (e === undefined) return this.denied(req, "no such entry");
    // CNF Errors: expectedVersion is not the entry's current version -> hcp:versionConflict, retryable false, nothing changes
    if (req.payload.expectedVersion !== e.version && !this.m("confirmNoVersionCheck")) return this.tooLate(req, e);
    // CNF Rules carried from HCP: a confirmation appends a record (disposition, confirmedBy, confirmedAt) to the current version and creates no new version; rejecting sets record.status to
    // deleted, accepting sets it active (HCP 4.7.3)
    if (!this.m("confirmAppendsNothing")) e.confirmations.push({ disposition: req.payload.disposition, confirmedBy: { id: String(e.subject?.id ?? "hcp-sub-oracle") }, confirmedAt: iso(this.h.now()) });
    e.status = req.payload.disposition === "rejected" ? (this.m("rejectKeepsActive") ? "active" : "deleted") : "active";
    // CNF (confirm/0.1/spec.md:54) Side effects: the provider appends a context.confirmed audit event naming the entry by its id (HCP 8.1)
    if (!this.h.has("auditSkipsConfirmed")) this.h.audit({ type: "context.confirmed", initiator: { role: "management-client", id: String(req.issuer) }, entryId: e.id, categories: [...e.categories] });
    return this.h.answer(req, `${uri}#response`, { entry: this.wholeEntry(e) });
  }

  hardDelete(req: Doc): Doc {
    const uri = this.h.uri("hcp/entries/hard-delete", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const refused = this.governance(req, "hardDeleteAnyone");
    if (refused !== null) return refused;
    const e = this.govEntry(req);
    // HDL Repeated requests: an entry that does not exist, including one already hard-deleted, is permissionDenied
    if (e !== undefined && e.status !== "active" && this.m("hardDeleteActiveOnly")) return this.denied(req, "not active");
    if (e === undefined) return this.m("hardDeleteRepeatSucceeds") ? this.h.answer(req, `${uri}#response`, { entryId: req.payload.entryId, hardDeleted: true, respondedAt: iso(this.h.now()) }) : this.denied(req, "no such entry");
    // HDL Rules carried from HCP, Outcome and Any status: an entry in any status may be hard-deleted; it is unrecoverable and never returned again by any operation
    if (this.m("hardDeleteKeepsEntry")) e.status = "deleted"; else { this.entries.splice(this.entries.indexOf(e), 1); this.erased.add(e.id); if (this.m("exportKeepsErased")) this.keepCopy(e); this.h.erased?.(e.id, e); }
    // HDL (hard-delete/0.1/spec.md:52) Side effects: the provider appends a context.hardDeleted audit event naming the entry by its id (HCP 8.1)
    if (!this.h.has("auditSkipsHardDeleted")) this.h.audit({ type: "context.hardDeleted", initiator: { role: "management-client", id: String(req.issuer) }, entryId: e.id, categories: [...e.categories] });
    return this.h.answer(req, `${uri}#response`, { entryId: e.id, hardDeleted: true, respondedAt: iso(this.h.now()) });
  }

  restrictPurposes(req: Doc): Doc {
    const uri = this.h.uri("hcp/entries/restrict-purposes", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const refused = this.governance(req, "restrictAnyone");
    if (refused !== null) return refused;
    const e = this.govEntry(req);
    if (e === undefined) return this.denied(req, "no such entry");
    if (req.payload.expectedVersion !== e.version && !this.m("restrictNoVersionCheck")) return this.tooLate(req, e);
    // RPU Request: permittedPurposes replaces the list whole, or null removes the narrowing; an empty list is distinct from null (it permits no purpose). No new version (HCP 4.2.1)
    const given: string[] | null = req.payload.permittedPurposes;
    if (given === null) { if (!this.m("restrictNullKeepsNarrowing")) e.permittedPurposes = null; }
    else e.permittedPurposes = given.length === 0 && this.m("restrictEmptyAsNull") ? null : [...given];
    // RPU (restrict-purposes/0.1/spec.md:53) Side effects: the provider appends a context.restricted audit event naming the entry by its id (HCP 8.1)
    if (!this.h.has("auditSkipsRestricted")) this.h.audit({ type: "context.restricted", initiator: { role: "management-client", id: String(req.issuer) }, entryId: e.id, categories: [...e.categories] });
    return this.h.answer(req, `${uri}#response`, { entry: this.wholeEntry(e) });
  }

  setCategories(req: Doc): Doc {
    const uri = this.h.uri("hcp/entries/set-categories", "0.1");
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const refused = this.governance(req, "setCategoriesAnyone");
    if (refused !== null) return refused;
    const e = this.govEntry(req);
    if (e === undefined) return this.denied(req, "no such entry");
    if (req.payload.expectedVersion !== e.version && !this.m("setCategoriesNoVersionCheck")) return this.tooLate(req, e);
    // SCT Request: categories replaces the old list whole; SCT Rules, Scope: the grants that reach the entry follow from the moment of the change; no new version
    e.categories = this.m("setCategoriesAppends") ? [...new Set([...e.categories, ...req.payload.categories])] : [...req.payload.categories];
    // SCT (set-categories/0.1/spec.md:110) Side effects: the provider appends a context.recategorized audit event naming the entry by its id (HCP 8.1)
    if (!this.h.has("auditSkipsRecategorized")) this.h.audit({ type: "context.recategorized", initiator: { role: "management-client", id: String(req.issuer) }, entryId: e.id, categories: [...e.categories] });
    return this.h.answer(req, `${uri}#response`, { entry: this.wholeEntry(e) });
  }
}
