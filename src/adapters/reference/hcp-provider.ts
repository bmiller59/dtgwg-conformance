// SPDX-License-Identifier: Apache-2.0
// The reference model of the HCP provider role (docs/40): a pure TypeScript state machine that holds a grant request for the person, takes the person's
// decision, issues the grant and its access token, answers `hcp/entries/create` and `hcp/entries/query`, revokes a grant for the Management Client, refuses a
// query under a revoked grant with `hcp:invalidToken` and delivers `hcp/grants/revoked` when the client was disclosed context. It is the independent oracle of the
// FC-HCP ceremonies: the same scenario that is run against VTI's provider (src/adapters/vti-hcp) runs here, in process.
//
// Independence. This file imports nothing from src/adapters/vti-hcp (no type URI, no document builder, no payload helper, no seed), nor from any adapter of VTI. The
// type URIs, the error messages and every rule are written here from the specification text. The only suite code it uses is the framework-level proof code
// (src/crypto) and the payload-schema check over the vendored HCP schemas (src/hcp/validate.ts), neither of which is on the VTI path.
//
// What is a rule. A rule is implemented only where it is stated by a specification text, cited in the comment of the code that applies it:
//   GR  = vectors/imported/hcp/specs/hcp/grants/request/0.1/spec.md         EQ = .../hcp/entries/query/0.1/spec.md
//   EC  = .../hcp/entries/create/0.1/spec.md                                RV = .../hcp/grants/revoke/0.1/spec.md
//   RN  = .../hcp/grants/revoked/0.1/spec.md                                SPEC = the framework SPEC.md (pinned, framework 0.6.0)
// Where the specification says "pending HCP confirmation" the rule is the reading the specification takes; it is cited with its question number.
// What is NOT a rule (kept out of the model's verdicts, a class-D choice of the suite or of the deployment): how the person decides (here a
// `task-consent/decision` from the configured Management Client, the suite's choreography), how the Management Client is enrolled (`configure`), how relevant an
// entry is to a query (a lexical match; the specifications leave the method to the provider, EQ Response `minimization.method`), the lifetime of a hold
// (provider policy, GR rule 6), and the token's text. Retries of a notice (RN "Retries"), the duplicate-execution record (SPEC 7.2 item 11), the audit events and
// delegations are not modelled.
import { randomBytes } from "node:crypto";
import type { Ed25519Signer } from "../../crypto/didkey.ts";
import { digestMultibase } from "../../crypto/digest.ts";
import { signDocument, verifyDocumentProof } from "../../crypto/proof.ts";
import type { KeyResolver } from "../../crypto/proof.ts";
import { hcpTaskFor } from "../../hcp/catalog.ts";
import { payloadErrors } from "../../hcp/validate.ts";

type Doc = Record<string, any>;
const S = "https://trusttasks.org/spec/";
/** The type URIs the model serves or sends, written from the specifications (not taken from the VTI adapter). */
export const HCP_URI = {
  grantRequest: `${S}hcp/grants/request/0.1`,
  entriesCreate: `${S}hcp/entries/create/0.1`,
  entriesQuery: `${S}hcp/entries/query/0.1`,
  grantRevoke: `${S}hcp/grants/revoke/0.1`,
  grantRevoked: `${S}hcp/grants/revoked/0.1`,
  nextStep: `${S}trust-task-next-step/0.1`,
  error: `${S}trust-task-error/0.6`,
  consentRequest: `${S}task-consent/request/0.1`,
  consentDecision: `${S}task-consent/decision/0.2`,
} as const;

/** The one `message` every `permissionDenied` carries, whatever the reason (EQ/EC/RV Errors tables; GR Errors; SPEC 8.2.1: derived from the code, never from internal state). */
export const FIXED_DENIED_MESSAGE = "The request is not permitted.";
const INVALID_TOKEN_MESSAGE = "The access token is not valid.";
const HOUR_MS = 3_600_000;

/** Deliberate defects of the model, each breaking one rule; a ceremony scenario or a model test must end `failed` / red for each (docs/40 section 3). */
export const HCP_PROVIDER_MUTANTS = {
  grantWithoutHold: "answers a new grant request with the grant at once, without asking the person (GR rule 1, SPEC 8.6 a hold is a next step)",
  holdAsError: "answers a held request with an error instead of a next step (GR rule 1: MUST NOT answer it with an error response)",
  reAskPerson: "puts a second request to the person when a held thread is resubmitted (GR rule 4)",
  resubmitDifferentAccepted: "accepts a resubmission whose payload differs from the held request instead of malformedRequest (GR rule 4, Errors)",
  anyIssuerCollects: "answers a document on a held thread from an issuer other than the held request's (GR rule 3)",
  decisionFromAnyone: "accepts the person's decision from a sender that is not the Management Client (SPEC 4.13.3 rule 2)",
  declinedStillGrants: "issues the grant although the person declined (GR rule 6, Errors; SPEC 4.13.3 rule 2)",
  declineAsNextStep: "answers the resubmission after a decline with a further next step instead of permissionDenied (GR Errors; SPEC 8.6)",
  holdNeverExpires: "never ends a hold when its lifetime passes (GR rule 6; SPEC 4.13.3 rule 5)",
  secondGrantOnResubmit: "issues a second grant to a resubmission after approval, within the hour (GR After approval)",
  resubmitAfterRevokeIssuesToken: "issues a token to a resubmission after the grant was revoked (GR After approval: refused, no token)",
  noPostApprovalWindow: "answers a resubmission with a response however long after the first response (GR After approval, after that hour: permissionDenied)",
  unknownTokenAccepted: "answers a query that presents a token it never issued (EQ Authorization: the token must be valid)",
  revokedTokenStillWorks: "keeps honouring the token of a revoked grant (RV Revocation rules, Immediate; EQ question 2)",
  tokenNotBound: "accepts a token presented by a client other than the one it was issued to (EQ The access token, token binding; question 22)",
  scopeNotEnforced: "answers a query whose purpose or categories the grant does not cover (EQ Authorization; HCP 5.2.1)",
  noProofRequired: "answers a request that carries no proof (SPEC 4.7, 7.2 item 10; EQ question 53)",
  anyoneMayCreate: "accepts an entry written by a sender that is not the enrolled Management Client and holds no token (EC Authorization, question 56)",
  anyoneMayRevoke: "revokes a grant for a sender that is not the enrolled Management Client (RV Authorization; HCP 6.1.9)",
  revokeUnknownSucceeds: "answers the revocation of a grant it does not know with the empty response instead of permissionDenied (RV Repeated requests, question 15)",
  noNotice: "sends no hcp/grants/revoked notice although the client was disclosed context (RV Revocation rules; RN Delivery rules, When a notice is sent)",
  noticeWithoutDisclosure: "sends the notice although the client was never disclosed any entry (RN Delivery rules, When a notice is sent: only if the client holds entries)",
  noticeOnRepeat: "sends a second notice when an already-revoked grant is revoked again (RV Repeated requests: no second notice)",
  permissionMessageVaries: "puts the reason into the permissionDenied message (SPEC 8.2.1; Errors tables: one fixed message whatever the reason)",
} as const;
export type HcpProviderMutant = keyof typeof HCP_PROVIDER_MUTANTS;
export const HCP_PROVIDER_MUTANT_IDS = Object.keys(HCP_PROVIDER_MUTANTS) as HcpProviderMutant[];

/**
 * The mutants each FC-HCP scenario ends `failed` for (docs/40 section 3). The generator writes this into the scenario's citations and test/hcp-oracle.test.ts
 * runs every pair, so the table is checked and cannot drift. Mutants not listed here are caught by the model tests (test/hcp-oracle.test.ts), because no ceremony
 * step probes their rule (for example a wrong sender or an out-of-scope purpose).
 */
export const HCP_CEREMONY_WATCH: Readonly<Record<string, readonly HcpProviderMutant[]>> = {
  // every scenario starts with the held request, so a provider that does not hold fails all six
  "FC-HCP-001": ["grantWithoutHold", "holdAsError"],
  "FC-HCP-002": ["grantWithoutHold", "holdAsError"],
  "FC-HCP-003": ["grantWithoutHold", "holdAsError"],
  "FC-HCP-004": ["grantWithoutHold", "holdAsError", "revokedTokenStillWorks"],
  "FC-HCP-005": ["grantWithoutHold", "holdAsError", "noNotice"],
  "FC-HCP-006": ["grantWithoutHold", "holdAsError", "declinedStillGrants", "declineAsNextStep"],
};

/** What the provider has to put on an actor's carrier on its own (a consent request to the Management Client, a revocation notice to the client). */
export interface Push { to: string; doc: Doc }
export interface Handled { reply: Doc | null; push: Push[] }
export interface ModelOptions {
  did: string;
  signer: Ed25519Signer;
  /** Public keys of the actors' verification methods (the registry the provider verifies proofs against). */
  resolve: KeyResolver;
  mutants?: readonly string[];
  now?: () => number;
  /** How long a hold lasts before the policy denies (provider policy, GR rule 6). Default ten minutes. */
  holdLifetimeMs?: number;
}

interface Hold {
  thread: string; issuer: string; payload: Doc; createdAt: number;
  state: "pending" | "approved" | "declined" | "granted" | "expired";
  consent: { challenge: string; digest: string; thread: string };
  grantId?: string; respondedAt?: number;
}
interface Grant { grantId: string; client: string; access: Doc[]; categories: Set<string>; purposes: Set<string>; expiresAt: number; status: "active" | "revoked"; tokens: Set<string>; thread: string }
interface StoredEntry { id: string; ref: string; categories: string[]; value: string; assertion: Doc; createdAt: number }

const isObj = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon);
  if (isObj(v)) return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])]));
  return v;
}
const iso = (ms: number): string => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace(".000Z", "Z");
const uuid = (): string => { const h = randomBytes(16).toString("hex"); return `urn:uuid:${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };

export class HcpProviderModel {
  readonly did: string;
  private readonly signer: Ed25519Signer;
  private readonly resolve: KeyResolver;
  private readonly mutants: ReadonlySet<string>;
  private readonly now: () => number;
  private readonly holdLifetimeMs: number;
  private readonly clients = new Set<string>();
  private managementClient: string | null = null;
  private readonly holds = new Map<string, Hold>();
  private readonly grants = new Map<string, Grant>();
  private readonly tokens = new Map<string, string>();
  private readonly entries: StoredEntry[] = [];
  /** Grants a context entry was disclosed under (the notice is owed for these), with the client it went to. */
  private readonly disclosed = new Map<string, number>();
  private readonly notices = new Map<string, { grantId: string; client: string; acknowledged: boolean }>();
  private seq = 0;
  /** Everything the model received and sent, for tests and for the oracle's transcript. */
  readonly log: { in: Doc[]; out: Doc[] } = { in: [], out: [] };

  constructor(o: ModelOptions) {
    this.did = o.did; this.signer = o.signer; this.resolve = o.resolve;
    this.mutants = new Set(o.mutants ?? []);
    this.now = o.now ?? Date.now;
    this.holdLifetimeMs = o.holdLifetimeMs ?? 600_000;
  }
  private m(id: HcpProviderMutant): boolean { return this.mutants.has(id); }

  /** The client the provider has registered (GR Errors: an issuer that is not a registered client gets permissionDenied). */
  registerClient(did: string): void { this.clients.add(did); }
  /** Enrol the Management Client (not spec text: how the person's app is enrolled is the deployment's, EC/RV question 56 only says an enrolled one is authenticated by its proof). */
  configure(managementClient: string | null): void { this.managementClient = managementClient; }
  reset(): void { this.clients.clear(); this.managementClient = null; this.holds.clear(); this.grants.clear(); this.tokens.clear(); this.entries.length = 0; this.disclosed.clear(); this.notices.clear(); this.log.in.length = 0; this.log.out.length = 0; }
  /** Test hooks: the state the model keeps, read without a wire. */
  grantsHeld(): number { return this.grants.size; }
  consentRequestsSent(thread: string): number { return this.log.out.filter((d) => d.type === HCP_URI.consentRequest && d.parentThreadId === thread).length; }
  noticeAcknowledged(noticeId: string): boolean | undefined { return this.notices.get(noticeId)?.acknowledged; }

  private sign(body: Doc): Doc {
    const doc = signDocument(body, this.signer, { created: this.now(), purpose: "authentication" }) as Doc;
    this.log.out.push(doc);
    return doc;
  }
  private envelope(to: string, type: string, threadId: string, payload: unknown, extra: Doc = {}): Doc {
    return this.sign({ id: uuid(), type, issuer: this.did, recipient: to, issuedAt: iso(this.now()), threadId, ...extra, payload });
  }
  private answer(req: Doc, type: string, payload: unknown): Doc { return this.envelope(String(req.issuer), type, String(req.threadId ?? req.id), payload); }
  private error(req: Doc, code: string, message: string, retryable = false): Doc { return this.answer(req, HCP_URI.error, { code, message, retryable }); }
  /** permissionDenied: one fixed message whatever the reason (the reason is only for the mutant and for tests reading the cause). */
  private denied(req: Doc, reason: string): Doc {
    return this.error(req, "permissionDenied", this.m("permissionMessageVaries") ? `${FIXED_DENIED_MESSAGE} (${reason})` : FIXED_DENIED_MESSAGE);
  }
  private invalidToken(req: Doc): Doc { return this.error(req, "hcp:invalidToken", INVALID_TOKEN_MESSAGE); }
  private malformed(req: Doc): Doc { return this.error(req, "malformedRequest", "The request is malformed."); }

  /** Handle one document an actor sent to the provider; the answer (or none) and what the provider must itself send to actors. */
  handle(doc: Doc): Handled {
    this.log.in.push(doc);
    const push: Push[] = [];
    const done = (reply: Doc | null): Handled => ({ reply, push });
    if (!isObj(doc) || typeof doc.type !== "string" || typeof doc.issuer !== "string") return done(this.error(isObj(doc) ? doc : {}, "malformedRequest", "The request is malformed."));
    // SPEC 7.2 item 5: a document not addressed to this provider is refused wrongRecipient
    if (doc.recipient !== this.did) return done(this.error(doc, "wrongRecipient", "The document is not addressed to this recipient."));
    // SPEC 4.7 / 7.2 item 10: every hcp/* request here has a REQUIRED proof (GR, EQ, EC, RV proofRequirement; EQ question 53); a missing one is proofRequired, a failing one proofInvalid
    if (!this.m("noProofRequired") || isObj(doc.proof)) {
      if (!isObj(doc.proof)) return done(this.error(doc, "proofRequired", "A proof is required."));
      const verdict = verifyDocumentProof(doc, { nowMs: this.now(), resolve: this.resolve });
      if (!verdict.valid) return done(this.error(doc, "proofInvalid", "The proof does not verify."));
    }
    switch (doc.type) {
      case HCP_URI.grantRequest: return this.grantRequest(doc, push);
      case HCP_URI.consentDecision: return this.consentDecision(doc, push);
      case HCP_URI.entriesCreate: return done(this.entriesCreate(doc));
      case HCP_URI.entriesQuery: return done(this.entriesQuery(doc));
      case HCP_URI.grantRevoke: return this.grantRevoke(doc, push);
      case `${HCP_URI.grantRevoked}#response`: this.acknowledge(doc); return done(null);
      default: return done(String(doc.type).endsWith("#response") ? null : this.error(doc, "unsupportedType", "The task is not supported."));
    }
  }

  private payloadOk(doc: Doc, uri: string): boolean {
    const task = hcpTaskFor(uri);
    return task !== undefined && isObj(doc.payload) && payloadErrors(task, "request", doc.payload).length === 0;
  }

  // ---- hcp/grants/request -------------------------------------------------------------------------------------------------------------------------------
  private grantRequest(req: Doc, push: Push[]): Handled {
    const out = (reply: Doc): Handled => ({ reply, push });
    // GR Errors: the payload fails the schema -> malformedRequest; an issuer that is not a registered client -> permissionDenied
    if (!this.payloadOk(req, HCP_URI.grantRequest)) return out(this.malformed(req));
    if (!this.clients.has(req.issuer)) return out(this.denied(req, "unregistered client"));
    const thread = String(req.threadId);
    const hold = this.holds.get(thread);
    if (hold === undefined) {
      // GR rule 1, SPEC 8.6 "a hold is a next step": a request awaiting the person is held and answered with trust-task-next-step, continuation resubmit, expects naming the request's Type URI
      const h = this.newHold(req, thread);
      this.holds.set(thread, h);
      if (this.m("grantWithoutHold")) { h.state = "approved"; return out(this.grantResponse(req, h)); }
      this.askPerson(h, push);
      return out(this.m("holdAsError") ? this.error(req, "taskFailed", "The request is held.") : this.holdReply(req));
    }
    // GR rule 3: matched by threadId and issuer; another issuer on a held or approved thread is permissionDenied, held request unaffected
    if (hold.issuer !== req.issuer && !this.m("anyIssuerCollects")) return out(this.denied(req, "other issuer"));
    // GR rule 6: a hold has a lifetime; when it passes the policy denies (SPEC 4.13.3 rule 5)
    if (hold.state === "pending" && this.now() - hold.createdAt > this.holdLifetimeMs && !this.m("holdNeverExpires")) hold.state = "expired";
    // GR rule 6 and Errors: a decline, an expired hold, any later resubmission on an ended thread: permissionDenied, never a next step
    if (hold.state === "declined" || hold.state === "expired") return out(this.m("declineAsNextStep") && hold.state === "declined" ? this.holdReply(req) : this.denied(req, hold.state));
    // GR rule 4 and Errors: a resubmission whose payload differs from the held request is malformedRequest; the held request is unaffected
    if (!same(req.payload, hold.payload) && !this.m("resubmitDifferentAccepted")) return out(this.malformed(req));
    if (hold.state === "pending") {
      if (this.m("reAskPerson")) this.askPerson(hold, push);
      return out(this.m("holdAsError") ? this.error(req, "taskFailed", "The request is held.") : this.holdReply(req)); // GR rule 2: a further next step while the person has not decided
    }
    if (hold.state === "approved") return out(this.grantResponse(req, hold)); // GR Response: the next resubmission after approval gets the response
    // state granted: GR "After approval"
    if (this.now() - (hold.respondedAt ?? 0) > HOUR_MS && !this.m("noPostApprovalWindow")) return out(this.denied(req, "after the hour"));
    const grant = this.grants.get(hold.grantId ?? "");
    if ((grant === undefined || grant.status !== "active") && !this.m("resubmitAfterRevokeIssuesToken")) return out(this.denied(req, "grant not active"));
    return out(this.grantResponse(req, hold));
  }
  private newHold(req: Doc, thread: string): Hold {
    const challenge = randomBytes(16).toString("hex");
    return { thread, issuer: req.issuer, payload: req.payload, createdAt: this.now(), state: "pending", consent: { challenge, digest: digestMultibase({ taskType: HCP_URI.grantRequest, payload: req.payload, challenge }), thread: uuid() } };
  }
  private holdReply(req: Doc): Doc {
    return this.answer(req, HCP_URI.nextStep, { expects: [{ typeUri: `${HCP_URI.grantRequest}#request`, reason: "The request is with the person, who has not decided yet.", hint: { retryAfter: 1 } }], continuation: "resubmit", inResponseTo: { typeUri: `${HCP_URI.grantRequest}#request`, id: req.id } });
  }
  /** The person is asked through the Management Client's task-consent exchange nested in the held thread (GR "The provider asks the person through its own modality": parentThreadId = the held threadId). */
  private askPerson(h: Hold, push: Push[]): void {
    if (this.managementClient === null) return;
    const doc = this.envelope(this.managementClient, HCP_URI.consentRequest, h.consent.thread, { challenge: h.consent.challenge, taskType: HCP_URI.grantRequest, payloadDigest: h.consent.digest }, { parentThreadId: h.thread });
    push.push({ to: this.managementClient, doc });
  }
  /** The response: the grant as approved and a freshly issued token (GR Response; After approval: the same grant, a new token, never a second grant). */
  private grantResponse(req: Doc, h: Hold): Doc {
    const t = this.now();
    let grant = h.grantId === undefined ? undefined : this.grants.get(h.grantId);
    if (grant === undefined || this.m("secondGrantOnResubmit")) {
      const access: Doc[] = Array.isArray(h.payload.access) ? h.payload.access : [];
      const expiresIn = typeof h.payload.expiresIn === "number" ? h.payload.expiresIn : 14_400;
      grant = {
        grantId: uuid(), client: h.issuer, access, thread: h.thread, status: "active", expiresAt: t + expiresIn * 1000, tokens: new Set(),
        categories: new Set(access.flatMap((a) => (Array.isArray(a.categories) ? a.categories : []))),
        purposes: new Set(access.flatMap((a) => (Array.isArray(a.purposes) ? a.purposes.map((p: Doc) => p.code) : []))),
      };
      this.grants.set(grant.grantId, grant);
      h.grantId = grant.grantId;
    }
    const token = `hcp_at_${randomBytes(8).toString("hex")}_${++this.seq}`;
    grant.tokens.add(token);
    this.tokens.set(token, grant.grantId);
    if (h.state !== "granted") { h.state = "granted"; h.respondedAt = t; }
    return this.answer(req, `${HCP_URI.grantRequest}#response`, {
      accessToken: token, tokenExpiresAt: iso(grant.expiresAt),
      grant: {
        grantId: grant.grantId, subject: { id: "hcp-sub-oracle" }, authorizingPrincipal: { id: "hcp-sub-oracle" }, client: { id: grant.client, name: grant.client, operator: { id: "operator.example", name: "Oracle operator" } },
        access: grant.access, scopes: [...grant.categories].map((c) => `hcp:${c}:read`), grantType: "temporary", issuedAt: iso(t), expiresAt: iso(grant.expiresAt), status: "active",
      },
    });
  }

  // ---- the person's decision (not spec text: the suite's choreography; the binding rule is SPEC 4.13.3 rule 2) --------------------------------------------
  private consentDecision(req: Doc, push: Push[]): Handled {
    const out = (reply: Doc): Handled => ({ reply, push });
    // SPEC 4.13.3 rule 2: a decision is accepted only if it identifies the held exchange and its verified issuer is a party the referral named (the Management Client)
    if (req.issuer !== this.managementClient && !this.m("decisionFromAnyone")) return out(this.denied(req, "not the management client"));
    const p = isObj(req.payload) ? req.payload : {};
    const hold = [...this.holds.values()].find((h) => h.consent.challenge === p.challenge && h.consent.digest === p.payloadDigest);
    if (hold === undefined || hold.state !== "pending") return out(this.denied(req, "no such referral"));
    // SPEC 4.13.3 rule 2 / 8.6: a decline is evidence the policy evaluates again; the policy denies, so nothing is granted
    hold.state = p.decision === "approve" || this.m("declinedStillGrants") ? "approved" : "declined";
    return out(this.answer(req, `${HCP_URI.consentDecision}#response`, { status: p.decision === "approve" ? "granted" : "denied", payloadDigest: hold.consent.digest }));
  }

  // ---- tokens -----------------------------------------------------------------------------------------------------------------------------------------------
  /** The grant a presented token evidences, or the refusal: EQ Authorization (valid token, checked on every request, HCP 6.2.2), RV Immediate (revoked -> hcp:invalidToken, question 2), EQ token binding (question 22). */
  private grantOfToken(req: Doc, token: unknown): Grant | Doc {
    const id = typeof token === "string" ? this.tokens.get(token) : undefined;
    const grant = id === undefined ? undefined : this.grants.get(id);
    if (grant === undefined) return this.m("unknownTokenAccepted") ? this.anyGrant(req) ?? this.invalidToken(req) : this.invalidToken(req);
    if (grant.status !== "active" && !this.m("revokedTokenStillWorks")) return this.invalidToken(req);
    if (this.now() >= grant.expiresAt) return this.invalidToken(req);
    if (grant.client !== req.issuer && !this.m("tokenNotBound")) return this.denied(req, "token issued to another client");
    return grant;
  }
  private anyGrant(req: Doc): Grant | undefined { void req; return [...this.grants.values()][0]; }

  // ---- hcp/entries/create -----------------------------------------------------------------------------------------------------------------------------------
  private entriesCreate(req: Doc): Doc {
    // EC Request: the schema is exact and the payload is schema-valid; anything else is malformedRequest
    if (!this.payloadOk(req, HCP_URI.entriesCreate) || req.payload.schema !== "https://hcp.example/spec/entry/2.0") return this.malformed(req);
    const cats: string[] = req.payload.classification?.categories ?? [];
    if (req.payload.accessToken === undefined) {
      // EC Authorization (question 56): with no token the sender is authenticated by its proof as an enrolled Management Client; any other issuer is permissionDenied
      if (req.issuer !== this.managementClient && !this.m("anyoneMayCreate")) return this.denied(req, "not the management client");
    } else {
      const g = this.grantOfToken(req, req.payload.accessToken);
      if (!("grantId" in g)) return g;
      // EC Authorization: each category must be one the grant authorizes the caller to write; the grants here authorize read only
      const writes = g.access.filter((a: Doc) => Array.isArray(a.actions) && a.actions.includes("write")).flatMap((a: Doc) => a.categories ?? []);
      if (!cats.every((c) => writes.includes(c))) return this.denied(req, "category not writable");
    }
    const e: StoredEntry = { id: uuid(), ref: `ref-${++this.seq}`, categories: cats, value: String(req.payload.content?.value ?? ""), assertion: req.payload.assertion, createdAt: this.now() };
    this.entries.push(e);
    return this.answer(req, `${HCP_URI.entriesCreate}#response`, { entry: { id: e.id, schema: req.payload.schema, subject: req.payload.subject, content: req.payload.content, assertion: req.payload.assertion, classification: req.payload.classification, record: { status: "active", version: 1, provenance: req.payload.record?.provenance } } });
  }

  // ---- hcp/entries/query -----------------------------------------------------------------------------------------------------------------------------------
  private entriesQuery(req: Doc): Doc {
    if (!this.payloadOk(req, HCP_URI.entriesQuery)) return this.malformed(req);
    const g = this.grantOfToken(req, req.payload.accessToken);
    if (!("grantId" in g)) return g;
    // EQ Authorization / HCP 5.2.1: the requested categories and purpose must be within the grant; outside it (or an entry that does not exist) is permissionDenied, one fixed message
    const asked: string[] | undefined = req.payload.categories;
    if (!this.m("scopeNotEnforced")) {
      if (!g.purposes.has(req.payload.purpose)) return this.denied(req, "purpose outside the grant");
      if (asked !== undefined && !asked.every((c) => g.categories.has(c))) return this.denied(req, "category outside the grant");
    }
    const searched = asked ?? [...g.categories];
    // EQ Response: at most the lesser of maxEntries (default 5) and 20, each a Disclosure that withholds id, subject and record; relevance method is the provider's (a lexical match here, declared in minimization.method)
    const limit = Math.min(typeof req.payload.maxEntries === "number" ? req.payload.maxEntries : 5, 20);
    const words = String(req.payload.query).toLowerCase().split(/\s+/).filter((w) => w !== "");
    const hits = this.entries.filter((e) => e.categories.some((c) => searched.includes(c)) && words.some((w) => e.value.toLowerCase().includes(w))).slice(0, limit);
    const t = this.now();
    if (hits.length > 0) this.disclosed.set(g.grantId, (this.disclosed.get(g.grantId) ?? 0) + hits.length);
    return this.answer(req, `${HCP_URI.entriesQuery}#response`, {
      entries: hits.map((e) => ({ ref: `${e.ref}-${g.grantId.slice(-6)}`, version: 1, standing: { assurance: "authenticated", confirmed: false }, useUntil: iso(Math.min(t + HOUR_MS, g.expiresAt)), assertion: e.assertion, content: { profile: "https://hcp.example/spec/content/text", value: e.value }, classification: { categories: e.categories } })),
      retrievalId: uuid(), minimization: { method: "lexical" }, categoriesSearched: searched, directives: [], respondedAt: iso(t),
    });
  }

  // ---- hcp/grants/revoke and hcp/grants/revoked ------------------------------------------------------------------------------------------------------------
  private grantRevoke(req: Doc, push: Push[]): Handled {
    const out = (reply: Doc): Handled => ({ reply, push });
    if (!this.payloadOk(req, HCP_URI.grantRevoke)) return out(this.malformed(req));
    if (req.payload.accessToken !== undefined) {
      // RV Authorization: this task carries revocation by a Management Client only; a Context Client token is refused with permissionDenied whichever grant it names
      const g = this.grantOfToken(req, req.payload.accessToken);
      return out("grantId" in g ? this.denied(req, "context client token") : g);
    }
    // RV Authorization (HCP 6.1.9, question 56): only the enrolled Management Client may revoke; any other caller is permissionDenied
    if (req.issuer !== this.managementClient && !this.m("anyoneMayRevoke")) return out(this.denied(req, "not the management client"));
    const grant = this.grants.get(req.payload.grantId);
    // RV Repeated requests (question 15): an unknown grantId is permissionDenied
    if (grant === undefined) return out(this.m("revokeUnknownSucceeds") ? this.answer(req, `${HCP_URI.grantRevoke}#response`, {}) : this.denied(req, "unknown grant"));
    if (grant.status === "revoked") {
      // RV Repeated requests: an already-revoked grant succeeds idempotently, with no second notice
      if (this.m("noticeOnRepeat")) this.notify(grant, push);
      return out(this.answer(req, `${HCP_URI.grantRevoke}#response`, {}));
    }
    grant.status = "revoked"; // RV Immediate: from here no request under the grant succeeds (checked in grantOfToken on every request)
    // RV Revocation rules, "Notice where a client holds context"; RN Delivery rules, "When a notice is sent": only if the client was disclosed entries under the grant
    if (this.m("noticeWithoutDisclosure") || ((this.disclosed.get(grant.grantId) ?? 0) > 0 && !this.m("noNotice"))) this.notify(grant, push);
    return out(this.answer(req, `${HCP_URI.grantRevoke}#response`, {})); // RV Response: the empty object; the notice is independent of it
  }
  /** RN Request: noticeId, grantId, revokedAt, addressed to the client (the provider's own carrier push). */
  private notify(grant: Grant, push: Push[]): void {
    const noticeId = uuid();
    this.notices.set(noticeId, { grantId: grant.grantId, client: grant.client, acknowledged: false });
    push.push({ to: grant.client, doc: this.envelope(grant.client, HCP_URI.grantRevoked, noticeId, { noticeId, grantId: grant.grantId, revokedAt: iso(this.now()) }) });
  }
  /** RN Response: the client's acknowledgement is the empty response and is not answered. Only the notified client's acknowledgement counts (RN: the client acknowledges). */
  private acknowledge(doc: Doc): void {
    const n = this.notices.get(String(doc.threadId));
    if (n !== undefined && n.client === doc.issuer) n.acknowledged = true;
  }
}
