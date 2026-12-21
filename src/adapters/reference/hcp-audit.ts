// SPDX-License-Identifier: Apache-2.0
// The audit log and the two tasks that read it, of the reference HCP provider (docs/44), composed by hcp-provider.ts: hcp/audit/read 0.1 and hcp/disclosures/summary 0.1 and 0.2. A sibling of
// hcp-provider.ts and hcp-entries.ts only to keep those files readable: like them it imports nothing from src/adapters/vti-hcp and nothing of VTI. Every rule is written from the
// specification text, cited by file and line in the comment of the code that applies it:
//   ARD = vectors/imported/hcp/specs/hcp/audit/read/0.1/spec.md          DSM = .../disclosures/summary/0.2/spec.md (0.1 is the same without `notice`)
//   RVK = .../grants/revoke/0.1/spec.md   RLQ = .../grants/relinquish/0.1/spec.md   RVD = .../grants/revoked/0.1/spec.md   QRY = .../entries/query/0.1/spec.md   CRT = .../entries/create/0.2/spec.md
// A heading name stands for the section of that spec.md. Where the specification says "pending HCP confirmation" the rule is the reading the specification takes; it is cited with its
// question number. The members HCP 8.2 fixes per event type (the `data` of an event) are in HCP's text, which is not vendored: a provider may add members (ARD Definitions), so the model
// writes only the ones its tasks name and the scenarios read none of them.
// Not modelled: delegates and former delegates (the redaction of HCP 17.7), the durability window (HCP 8.4), the legal-retention declaration, the retry schedule of a notice.
import { randomBytes } from "node:crypto";

type Doc = Record<string, any>;
const isObj = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v);
const iso = (ms: number): string => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(".000Z", "Z");
const uuid = (): string => { const h = randomBytes(16).toString("hex"); return `urn:uuid:${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };

/** Deliberate defects of the audit log and its two tasks, each breaking one rule (a model probe in test/hcp-audit.test.ts and a BH-HCP scenario each; docs/44). */
export const HCP_AUDIT_MUTANTS = {
  // ---- who may read (ARD Authorization; DSM Authorization) ----
  auditContextTokenAllowed: "answers audit/read to a Context Client that presents its grant's token (ARD Authorization: Context Clients MUST NOT have read access to the audit log; a grant held by a Context Client never authorizes this task)",
  auditAnyone: "answers audit/read to a sender that is not the enrolled Management Client and presents no token (ARD Authorization, question 56: any other issuer is permissionDenied)",
  summaryContextTokenAllowed: "answers disclosures/summary to a Context Client that presents its grant's token (DSM Authorization: a grant held by a Context Client never authorizes it)",
  summaryAnyone: "answers disclosures/summary to a sender that is not the enrolled Management Client and presents no token (DSM Authorization, question 56)",
  // ---- what the log records (HCP 8.1; ARD Rules carried from HCP) ----
  auditSkipsGrantIssued: "appends no grant.issued event when a grant is issued (grants/request 0.1 Side effects: approval creates a grant and appends a grant.issued audit event)",
  auditSkipsCreated: "appends no context.created event for an entry written (entries/create 0.2 Side effects: the provider appends a context.created audit event)",
  auditSkipsRead: "appends no context.read event for a query (entries/query 0.1 Repeated requests: HCP requires a context.read audit event for every query)",
  auditSkipsRevoked: "appends no grant.revoked event when a grant is revoked (grants/revoke 0.1 Side effects: the provider records a grant.revoked audit event)",
  auditRepeatRevokeAppends: "appends a second grant.revoked event when an already-revoked grant is revoked again (grants/revoke 0.1 Repeated requests: no second audit event)",
  auditRelinquishByManager: "records a client's relinquishment with the Management Client as initiator (grants/relinquish 0.1 Rules carried from HCP, A revocation: grant.revoked naming the client as initiator)",
  auditSkipsNotified: "appends no revocation.notified event when the client acknowledges the revocation notice (grants/revoked 0.1 Delivery rules, Audit: the provider records revocation.notified on the first acknowledgement)",
  auditSkipsRevisedWithdrawn: "appends no context.revised or context.withdrawn event for a revision or a withdrawal (entries/revise 0.3 and entries/withdraw 0.3 Side effects)",
  auditLogsRef: "names the disclosed entry by the grant-scoped ref in the log instead of the entry's stable id (ARD Rules carried from HCP, Entries by id: the log never names an entry by the ref a client received)",
  auditRecordsQueryText: "records the text of a query in the context.read event (ARD Rules carried from HCP, Entries by id: the query text of a read is never recorded; HCP 8.2)",
  auditRetrievalIdMismatch: "records a retrievalId in the context.read event other than the one the query's answer carried (entries/query 0.1 Response: retrievalId identifies the audit row; HCP 8.2)",
  auditReadAppends: "appends an event of its own when the log is read (ARD Rules carried from HCP, No event is appended: HCP 8.1 lists no event for reading the log)",
  // ---- the answer's shape (ARD Response) ----
  auditOmitsNulls: "leaves entryId, relatedEntryId, purpose, purposeDescription and grantId out of an event where they are null (ARD Response and Definitions, question 42: every event carries each of them, a value or null)",
  auditNewestFirst: "returns the page newest first (ARD Response: events oldest first)",
  auditLimitIgnored: "returns more events than limit asks for (ARD Request: limit is the most events to return)",
  auditLastPageCursorNull: "returns nextCursor as null on the last page instead of leaving it out (ARD Response and field mapping, question 3: absent, never null, on the last page)",
  auditCursorAlwaysPresent: "returns a nextCursor on the last page too (ARD Response: present only when more events remain)",
  auditAnyCursor: "takes a cursor it did not issue as a first-page request instead of malformedRequest (ARD Request and Errors: a provider MUST NOT accept a cursor it did not issue)",
  auditCursorRepeatsPage: "answers a cursor with the first page again instead of the next one (ARD Request: cursor is a previous response's nextCursor; HCP 9.5)",
  // ---- filters (ARD Request) ----
  auditEventTypeIgnored: "ignores the eventType filter (ARD Request, question 29: an event matches when it matches every filter given)",
  auditCategoryIgnored: "ignores the category filter (ARD Request, question 29)",
  auditClientIgnored: "ignores the client filter (ARD Request, question 29: client matches an event in which that client took part)",
  auditRangeExclusive: "treats from and to as exclusive bounds (ARD Request, question 30: both inclusive)",
  auditRangeIgnored: "ignores the from and to bounds (ARD Request, question 30)",
  auditFilterEmptyIsError: "answers a filter that matches nothing with an error instead of an empty events list (ARD Errors: a filter that matches nothing is not an error)",
  // ---- the disclosure summary (DSM Response and Notice delivery per grant) ----
  summaryClientsWithoutDisclosure: "lists a client in the summary that received no context (DSM Response: one summary per HCP Client that received context; Rules carried from HCP: discloses nothing the log does not hold)",
  summaryCountsWrong: "counts entries as the retrievals instead of the distinct entries (DSM Response: entries is how many distinct entries were disclosed, retrievals in how many retrievals)",
  summaryNoticeOnActive: "puts a notice member on a grant that is not revoked (DSM Notice delivery per grant: a provider serving 0.2 MUST NOT send it on any other)",
  summaryNoNotice: "leaves the notice member off a revoked grant in a 0.2 summary (DSM Notice delivery per grant: a provider serving 0.2 MUST send it on every revoked grant)",
  summaryNoticeNeverAcknowledged: "keeps the notice of a revoked grant pending after the client acknowledged it (DSM Notice delivery per grant: acknowledged is the client's acknowledgement)",
  summaryNotificationStale: "keeps notification none after the client acknowledged the notice (DSM Response: notification is delivered, abandoned or none for the most recent notice)",
  summaryFilterIgnored: "ignores the client, category and from/to filters of the summary (DSM Request: each summary is computed only from the disclosures that match)",
  summaryAnyCursor: "takes a cursor it did not issue as a first-page request instead of malformedRequest (DSM Request and Errors: a provider MUST NOT accept a cursor it did not issue)",
  summaryVersionNotEchoed: "answers a 0.1 summary request with the 0.2 form and type (DSM Changes from 0.1: version 0.2 only adds, so a 0.1 request is answered as 0.1 and an older document is unchanged)",
  summaryStatusStale: "shows a revoked grant as active in the summary (DSM Response: grants carry each grant's status)",
} as const;
export type HcpAuditMutant = keyof typeof HCP_AUDIT_MUTANTS;
export const HCP_AUDIT_MUTANT_IDS = Object.keys(HCP_AUDIT_MUTANTS) as HcpAuditMutant[];

/** The versions of each audit family the model serves. */
export const HCP_AUDIT_SERVED: Readonly<Record<string, readonly string[]>> = { "hcp/audit/read": ["0.1"], "hcp/disclosures/summary": ["0.1", "0.2"] };

/** What a provider appends to the log (the model of HCP 8.2's event: who, what, which entry, grant, categories and purpose). */
export interface AuditInput {
  type: string; initiator: { role: "management-client" | "context-client" | "authorization-service" | "hcp-provider"; id: string };
  entryId?: string | null; categories?: string[]; purpose?: string | null; grantId?: string | null; client?: string;
  retrievalId?: string; disclosed?: { entryId: string; version: number; useUntil: string; ref?: string }[]; data?: Doc; queryText?: string;
}
interface Stored { seq: number; at: number; event: Doc; client: string | null; read: boolean; ids: string[] }

/** What the audit tasks need of the provider that holds them. */
export interface AuditHost {
  has(mutant: string): boolean;
  now(): number;
  uri(slug: string, version: string): string;
  providerId(): string;
  answer(req: Doc, type: string, payload: unknown): Doc;
  error(req: Doc, code: string, message: string, retryable?: boolean, details?: Doc): Doc;
  denied(req: Doc, reason: string): Doc;
  malformed(req: Doc): Doc;
  payloadOk(req: Doc, uri: string): boolean;
  /** The grant a token evidences (any grant: the caller is refused either way), or the refusal (hcp:invalidToken). */
  tokenCheck(req: Doc, token: unknown): "grant" | Doc;
  isManagementClient(did: string): boolean;
  /** A grant's current standing and client, and the delivery of its revocation notice. */
  grantInfo(grantId: string): { client: string; clientName: string; status: "active" | "revoked" | "expired" } | undefined;
  noticeInfo(grantId: string): { owed: boolean; acknowledged: boolean; sentAt: number } | undefined;
}

const PAGE = 100;

export class HcpAuditEngine {
  private readonly log: Stored[] = [];
  private readonly cursors = new Map<string, { key: string; offset: number; at: number }>();
  private seq = 0;
  private readonly h: AuditHost;
  constructor(host: AuditHost) { this.h = host; }
  reset(): void { this.log.length = 0; this.cursors.clear(); }
  private m(id: HcpAuditMutant): boolean { return this.h.has(id); }
  count(): number { return this.log.length; }
  /** Every event as an export's `audit` carries it (export 0.1 Response, audit: each a shared AuditEvent). */
  exportEvents(): Doc[] { return this.log.map((s) => s.event); }
  countOf(type: string): number { return this.log.filter((s) => s.event.eventType === type).length; }

  /** Append one event (HCP 8.1, 8.2). Each mutant that "appends no X" drops the event here. */
  append(a: AuditInput): void {
    const skip: Record<string, HcpAuditMutant> = { "grant.issued": "auditSkipsGrantIssued", "context.created": "auditSkipsCreated", "context.read": "auditSkipsRead", "grant.revoked": "auditSkipsRevoked", "revocation.notified": "auditSkipsNotified", "context.revised": "auditSkipsRevisedWithdrawn", "context.withdrawn": "auditSkipsRevisedWithdrawn" };
    const s = skip[a.type];
    if (s !== undefined && this.m(s)) return;
    const now = this.h.now();
    const initiator = a.type === "grant.revoked" && a.initiator.role === "context-client" && this.m("auditRelinquishByManager") ? { role: "management-client" as const, id: "management-client" } : a.initiator;
    const disclosed = a.disclosed?.map((d) => ({ entryId: this.m("auditLogsRef") && d.ref !== undefined ? d.ref : d.entryId, version: d.version, useUntil: d.useUntil }));
    const retrievalId = a.retrievalId === undefined ? undefined : this.m("auditRetrievalIdMismatch") ? uuid() : a.retrievalId;
    const event: Doc = {
      eventId: uuid(), eventType: a.type, timestamp: iso(now),
      participants: { initiator, ...(a.client === undefined ? {} : { clientOperator: { id: "operator.example" } }), authorizingPrincipal: { id: "hcp-sub-oracle" }, provider: { id: this.h.providerId() }, ...(retrievalId === undefined ? {} : { retrievalId }) },
      entryId: a.entryId ?? null, relatedEntryId: null, categories: a.categories ?? [], purpose: a.purpose ?? null, purposeDescription: null, grantId: a.grantId ?? null,
      ...(disclosed === undefined ? {} : { disclosed }),
      ...(a.data === undefined && !(this.m("auditRecordsQueryText") && a.queryText !== undefined) ? {} : { data: { ...(a.data ?? {}), ...(this.m("auditRecordsQueryText") && a.queryText !== undefined ? { query: a.queryText } : {}) } }),
    };
    this.log.push({ seq: ++this.seq, at: now, event, client: a.client ?? null, read: a.type === "context.read", ids: (a.disclosed ?? []).map((d) => d.entryId) });
  }

  /** ARD Rules carried from HCP, Cursors: a cursor is valid for at least 300 seconds; this provider keeps it 15 minutes (its own choice). */
  private live<T extends { at: number }>(c: T | undefined): T | undefined { return c !== undefined && this.h.now() - c.at > (this.h.has("auditCursorShortLived") ? 60_000 : 900_000) ? undefined : c; }

  // ---- who may read -----------------------------------------------------------------------------------------------------------------------------------------
  /** ARD and DSM Authorization (question 56): with a token, a Context Client's grant never authorizes the task; with none, only the enrolled Management Client's proof. null when the caller may read. */
  private authorize(req: Doc, tokenMutant: HcpAuditMutant, anyoneMutant: HcpAuditMutant): Doc | null {
    if (req.payload.accessToken !== undefined) {
      const t = this.h.tokenCheck(req, req.payload.accessToken);
      if (t !== "grant") return t;
      return this.m(tokenMutant) ? null : this.h.denied(req, "a Context Client token");
    }
    if (!this.h.isManagementClient(String(req.issuer)) && !this.m(anyoneMutant)) return this.h.denied(req, "not the management client");
    return null;
  }

  // ---- hcp/audit/read (ARD) ------------------------------------------------------------------------------------------------------------------------------------
  read(req: Doc, ver: string): Doc {
    const uri = this.h.uri("hcp/audit/read", ver);
    if (!this.h.payloadOk(req, uri)) return this.h.malformed(req);
    const refused = this.authorize(req, "auditContextTokenAllowed", "auditAnyone");
    if (refused !== null) return refused;
    const p = req.payload;
    const key = JSON.stringify([p.client, p.category, p.eventType, p.from, p.to]);
    // ARD Request, Errors: a cursor the provider did not issue is malformedRequest (a server-side handle, so that nothing of the log's size or a position can be read from it, Rules carried from HCP, Cursors)
    let offset = 0;
    if (p.cursor !== undefined) {
      const c = this.live(this.cursors.get(p.cursor));
      if (c === undefined && !this.m("auditAnyCursor")) return this.h.malformed(req);
      if (c !== undefined && c.key !== key) return this.h.malformed(req);
      if (c !== undefined && !this.m("auditCursorRepeatsPage")) offset = c.offset;
    }
    let rows = this.log.filter((s) => this.matches(s, p));
    if (this.m("auditNewestFirst")) rows = [...rows].reverse();
    // ARD Errors: a filter that matches nothing is not an error, the answer is an empty events
    if (rows.length === 0 && p.eventType !== undefined && this.m("auditFilterEmptyIsError")) return this.h.malformed(req);
    const size = this.m("auditLimitIgnored") ? PAGE : Math.min(typeof p.limit === "number" ? p.limit : PAGE, PAGE);
    const page = rows.slice(offset, offset + size);
    const more = offset + size < rows.length;
    let nextCursor: string | null | undefined;
    if (more || this.m("auditCursorAlwaysPresent")) { nextCursor = `c-${randomBytes(12).toString("hex")}`; this.cursors.set(nextCursor, { key, offset: offset + size, at: this.h.now() }); } else if (this.m("auditLastPageCursorNull")) nextCursor = null;
    // ARD Rules carried from HCP, No event is appended: reading the log records nothing (a re-delivered read is absorbed by SPEC 7.2 item 11 like any other request)
    if (this.m("auditReadAppends")) this.append({ type: "audit.read", initiator: { role: "management-client", id: String(req.issuer) } });
    return this.h.answer(req, `${uri}#response`, { events: page.map((s) => this.shown(s.event)), ...(nextCursor === undefined ? {} : { nextCursor }) });
  }
  /** ARD Request: an event matches when it matches every filter given; client matches an event in which that client took part, as initiator or as the client of the grant (question 29); from and to are inclusive (question 30). */
  private matches(s: Stored, p: Doc): boolean {
    const e = s.event;
    if (p.eventType !== undefined && e.eventType !== p.eventType && !this.m("auditEventTypeIgnored")) return false;
    if (p.category !== undefined && !e.categories.includes(p.category) && !this.m("auditCategoryIgnored")) return false;
    if (p.client !== undefined && e.participants.initiator.id !== p.client && s.client !== p.client && !this.m("auditClientIgnored")) return false;
    if (!this.m("auditRangeIgnored")) {
      if (p.from !== undefined && (this.m("auditRangeExclusive") ? s.at <= Date.parse(p.from) : s.at < Date.parse(p.from))) return false;
      if (p.to !== undefined && (this.m("auditRangeExclusive") ? s.at >= Date.parse(p.to) : s.at > Date.parse(p.to) + 999)) return false;
    }
    return true;
  }
  /** ARD Response, question 42: every event carries entryId, relatedEntryId, purpose, purposeDescription and grantId, each with its value or null. */
  private shown(e: Doc): Doc {
    if (!this.m("auditOmitsNulls")) return e;
    const out: Doc = { ...e };
    for (const k of ["entryId", "relatedEntryId", "purpose", "purposeDescription", "grantId"]) if (out[k] === null) delete out[k];
    return out;
  }

  // ---- hcp/disclosures/summary (DSM) ------------------------------------------------------------------------------------------------------------------------------------
  summary(req: Doc, ver: string): Doc {
    const asked = this.h.uri("hcp/disclosures/summary", ver);
    if (!this.h.payloadOk(req, asked)) return this.h.malformed(req);
    if (ver === "0.1" && this.m("summaryVersionNotEchoed")) ver = "0.2";
    const uri = this.h.uri("hcp/disclosures/summary", ver);
    const refused = this.authorize(req, "summaryContextTokenAllowed", "summaryAnyone");
    if (refused !== null) return refused;
    const p = req.payload;
    const key = JSON.stringify([p.client, p.category, p.from, p.to]);
    let offset = 0;
    if (p.cursor !== undefined) {
      const c = this.live(this.cursors.get(p.cursor));
      if (c === undefined && !this.m("summaryAnyCursor")) return this.h.malformed(req);
      if (c !== undefined) offset = c.offset;
    }
    // DSM Rules carried from HCP, Computed from the log: one summary per client that received context (a context.read of its grant) within the filters
    const filtered = !this.m("summaryFilterIgnored");
    const reads = this.log.filter((s) => s.read && s.client !== null
      && (!filtered || ((p.client === undefined || s.client === p.client) && (p.category === undefined || s.event.categories.includes(p.category))
        && (p.from === undefined || s.at >= Date.parse(p.from)) && (p.to === undefined || s.at <= Date.parse(p.to) + 999))));
    const byClient = new Map<string, Stored[]>();
    for (const r of reads) byClient.set(r.client!, [...(byClient.get(r.client!) ?? []), r]);
    if (this.m("summaryClientsWithoutDisclosure") && p.client !== undefined && !byClient.has(p.client)) byClient.set(p.client, []);
    const clients = [...byClient.entries()].map(([client, rs]) => this.clientSummary(client, rs, ver));
    const size = Math.min(typeof p.limit === "number" ? p.limit : PAGE, PAGE);
    const page = clients.slice(offset, offset + size);
    let nextCursor: string | undefined;
    if (offset + size < clients.length) { nextCursor = `c-${randomBytes(12).toString("hex")}`; this.cursors.set(nextCursor, { key, offset: offset + size, at: this.h.now() }); }
    return this.h.answer(req, `${uri}#response`, { clients: page, ...(nextCursor === undefined ? {} : { nextCursor }) });
  }
  /** DSM Response: the client, its grants (grantId, status and, in 0.2, notice on a revoked one), categories, purposes, entries (distinct) and retrievals, firstAt, lastAt, usableUntil and notification. */
  private clientSummary(client: string, rs: Stored[], ver: string): Doc {
    const grantIds = [...new Set(rs.map((r) => String(r.event.grantId)))];
    const notices = grantIds.map((g) => ({ g, n: this.h.noticeInfo(g) })).filter((x) => x.n !== undefined);
    const lastNotice = notices.map((x) => x.n!).sort((a, b) => a.sentAt - b.sentAt).at(-1);
    const grants = grantIds.map((id) => {
      const info = this.h.grantInfo(id);
      const status = this.m("summaryStatusStale") && info?.status === "revoked" ? "active" : info?.status ?? "active";
      const n = this.h.noticeInfo(id);
      const acked = n?.acknowledged === true && !this.m("summaryNoticeNeverAcknowledged");
      // DSM Notice delivery per grant (0.2): on every revoked grant and on no other; status pending, acknowledged or notOwed; attempts and lastAttemptAt; lastOutcome
      const notice = n === undefined || !n.owed
        ? { status: "notOwed", attempts: 0, lastAttemptAt: null, lastOutcome: "none" }
        : { status: acked ? "acknowledged" : "pending", attempts: 1, lastAttemptAt: iso(n.sentAt), lastOutcome: acked ? "delivered" : "none" };
      const wantsNotice = ver === "0.2" && ((info?.status === "revoked" && !this.m("summaryNoNotice")) || (info?.status !== "revoked" && this.m("summaryNoticeOnActive")));
      return { grantId: id, status, ...(wantsNotice ? { notice } : {}) };
    });
    const ids = rs.flatMap((r) => r.ids);
    const times = rs.map((r) => r.at);
    const delivered = lastNotice?.acknowledged === true && !this.m("summaryNotificationStale");
    const info = this.h.grantInfo(grantIds[0] ?? "");
    return {
      client: { id: client, name: info?.clientName ?? client, operator: { id: "operator.example", name: "Oracle operator" } }, grants,
      categories: [...new Set(rs.flatMap((r) => r.event.categories as string[]))], purposes: [...new Set(rs.map((r) => r.event.purpose).filter((x) => typeof x === "string"))],
      entries: this.m("summaryCountsWrong") ? rs.length : new Set(ids).size, retrievals: rs.length,
      firstAt: iso(times.length === 0 ? 0 : Math.min(...times)), lastAt: iso(times.length === 0 ? 0 : Math.max(...times)),
      usableUntil: delivered ? iso(lastNotice!.sentAt) : rs.flatMap((r) => (r.event.disclosed ?? []).map((d: Doc) => String(d.useUntil))).sort().at(-1) ?? null,
      notification: delivered ? "delivered" : "none",
    };
  }
}
void isObj;
