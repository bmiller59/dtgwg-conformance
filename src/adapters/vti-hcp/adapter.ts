// SPDX-License-Identifier: Apache-2.0
// The HCP row of VTI: "framework behaviour, in-process VTA over TSP/DIDComm". Never "VTI conforms".
//
// What runs. VTI's own VTA (its router, dispatcher, stores, the `vta-hcp` provider and its audit index) inside the Rust host of
// src/adapters/vti-inprocess/rust, built with `--features hcp` and started with VTI_INPROCESS_TRANSPORTS=1: an embedded test mediator, a did:peer:2
// VTA identity and the production inbound loop. Two harness actors play the parties VTI's HCP provider expects: a Context Client (an agent, a
// did:webvh test identity over TSP, role `client`, slot C) and a Management Client (the person's app, a did:key over DIDComm, role `manager`, slot K).
// The VTA is the provider (role `provider`, slot P). Every document is built and signed here, in TypeScript, with the suite's own proof code; the host
// carries bytes and never signs or decides. The scenario runner relays each document an actor built to the provider (`send`), which hands it to the host to
// carry over the actor's own carrier, and relays the answer back. What reaches an actor on the wire (the VTA's pushed consent request and revocation notice,
// the consent nudge) is read from the actor's own mediator inbox, not from the VTA's push records.
//
// What it does not show: the mediator and the deployment (an in-process test mediator), the real identity layer (the agent is a test `did:webvh`
// served from the VTA's and the mediator's resolver caches), Keyring or any wallet, and the HCP specifications themselves (every `hcp/*` task is draft).
// The REST refusal of `hcp/*` is a plain vector against the VTA's HTTPS door (the same host, role P through `send` without a registered actor).
//
// Environment: VTI_INPROCESS_BIN (the built host binary; or VTI_HCP_CONTROL_URL for a host already running), VTI_ROOT (read only; only for the version
// text: its git commit and the vta-service crate version), VTI_HCP_VERSION (overrides the version text), VTI_HOST_TIMEOUT_MS (start-up bound).
// Adapter spec options (after `?`, joined with `&`): `role=P|C|K` (default P) and `ceremony=1` (P only: a fresh VTA per scenario, the ceremony roles, the
// tsp and didcomm-v2 bindings).
import { VtiInprocessAdapter, retryAfterMs } from "../vti-inprocess/adapter.ts";
import type { InprocessConfig } from "../vti-inprocess/adapter.ts";
import type { Adapter, Capabilities, ConnectParams, ConnectResult, InitiateParams, InitiateResult, ObserveQuery, ObserveResult, ProvisionedRole, SendParams, SendResult, ValidatePayloadParams, ValidatePayloadResult } from "../../adapter/contract.ts";
import { cited } from "../../adapter/contract.ts";
import { loadHcpTasks, TYPE_GATED_SLUGS } from "../../hcp/catalog.ts";
import { isObject } from "../../util/json.ts";
import type { Ctl } from "./host.ts";
import { FETCH_REQUEST_ID, GOVERNANCE_TASKS, TRANSFER_TASKS, chunkDigestMultibase, chunkParts, exportFixture, importInitiatePayload, OTHER_PURPOSE, PURPOSE, SEEDS, T, auditPayload, buildDocument, discoveryPayload, governancePayload, confirmPayload, entryPayload, getPayload, grantRequestPayload, shareReportPayload, hardDeletePayload, queryPayload, restrictPayload, revisePayload, setCategoriesPayload, signerFor, taskUri, withdrawPayload } from "./documents.ts";
import type { AuditTaskArgs, EntryTaskArgs } from "./documents.ts";
import type { Identity } from "./documents.ts";

export const HCP_NAME = "verifiable-trust-infrastructure-hcp";
export const HCP_PLATFORM = "verifiable-trust-infrastructure";
export const HCP_ROW_LABEL = "framework behaviour, in-process VTA over TSP/DIDComm (HCP provider, harness Context Client and Management Client)";
export const HCP_CEREMONY = "FC-HCP";
/** The VTI ref the HCP source facts of this adapter were checked at (the host binary's ref). */
export const HCP_EVIDENCE_REF = "08dcb6d7";
/** HCP task types VTI's specification crates hold no task for (no directory under vti-specs-hcp/trust-tasks/hcp, no handler): a cited `notOffered` entry, so their vectors are SKIP (reach). */
export function hcpNotOffered(): Record<string, import("../../adapter/contract.ts").NotOfferedEntry> {
  const reasons = Object.fromEntries(loadHcpTasks().filter((t) => TYPE_GATED_SLUGS.includes(t.slug)).map((t) => [t.typeUri, `VTI holds no task for ${t.slug} ${t.version}: its specification crates have no such task and its dispatch table no handler (the VTA answers delegations as an empty list inside the export bundle only)`]));
  return cited(reasons, `VTI ${HCP_EVIDENCE_REF}: git ls-tree vti-specs-hcp/trust-tasks/hcp (audit, context-sources, directives, disclosures, entries, export, grants, import, management-client, rules, shares, transfer; no delegations) and a search of vta-hcp and vta-service/src for the task names`);
}
/** The step kinds of the two actors (`Capabilities.initiates`). */
export const CLIENT_KINDS = ["grants-request", "entries-query", "revoked-ack"] as const;
export const MANAGER_KINDS = ["consent-decision", "entries-create", "grants-revoke"] as const;
/** The step kinds both actors can build for the behavioural group BH-HCP (docs/42): the scenario chooses which actor sends which document, including the wrong one. */
export const BEHAVIOURAL_KINDS = ["grants-request", "entries-query", "entries-create", "grants-revoke", "grants-relinquish", "grants-renew", "grants-elect", "grants-list", "grants-read-own",
  // tranche 2 (docs/43): the entries/* tasks
  "entries-get", "entries-revise", "entries-withdraw", "entries-confirm", "entries-hard-delete", "entries-restrict-purposes", "entries-set-categories",
  // tranche 3 (docs/44): the audit log, the disclosure summary and discovery
  "audit-read", "disclosures-summary", "discovery",
  // tranche 4 (docs/45): the governance tasks (the document is built member for member as the scenario names it)
  ...Object.keys(GOVERNANCE_TASKS),
  // tranche 5 (docs/46): export, import and the chunked transfer (the document and the bytes are built as the scenario names them)
  ...Object.keys(TRANSFER_TASKS),
  // tranche 7 (docs/48): the onward-sharing report, the removal notice's acknowledgement, the two legs of a fetch, the site's offer and the acknowledgement of a pushed grant
  "shares-report", "removal-ack", "fetch-request", "site-offer", "issued-ack"] as const;
export const BEHAVIOURAL_GROUP = "BH-HCP";

export interface HcpConfig extends InprocessConfig {
  /** The ceremony track: a fresh VTA per `reset`, the FC-HCP roles and the tsp and didcomm-v2 bindings. */
  hcpCeremony?: boolean;
  ctl?: Ctl;
}

/** A response to `hcp/grants/request` of any version. */
const isGrantResponse = (type: unknown): boolean => typeof type === "string" && /\/hcp\/grants\/request\/\d+\.\d+#response$/.test(type);
const parse = (s: string): Record<string, unknown> | undefined => { try { const v: unknown = JSON.parse(s); return isObject(v) ? v : undefined; } catch { return undefined; } };

/**
 * What the host's `/ctl/hcp/validate-payload` is asked for a document (pure): the schema key VTI's schema index uses (the bare Type URI for a request, the
 * URI with `#response` for a response; a bare type is a request) and the payload. The envelope is not sent: the check is on the payload only.
 */
export function payloadCheckRequest(document: Record<string, unknown>): { type: string; payload: unknown } {
  const type = document["type"];
  if (typeof type !== "string") throw new Error("validatePayload: the document has no `type`");
  return { type: type.endsWith("#request") ? type.slice(0, -"#request".length) : type, payload: document["payload"] };
}

/** The provider: VTI's VTA. Behaves as the in-process row for everything but the HCP carriers (`send` for a registered actor) and `hcp.configure`. */
export class VtiHcpProvider extends VtiInprocessAdapter {
  private readonly hcp: HcpConfig;
  private readonly hctl: Ctl;
  /** The VIDs the runner connected to this provider: the harness's HCP actors, whose documents travel on their own carrier. */
  private readonly peers = new Set<string>();

  constructor(cfg: HcpConfig, hctl: Ctl) {
    super({ ...cfg, transports: true, ...(cfg.hcpCeremony === true ? { ceremony: true } : {}) });
    this.hcp = cfg;
    this.hctl = hctl;
  }

  override async capabilities(): Promise<Capabilities> {
    const c = await super.capabilities();
    const ceremony = this.hcp.hcpCeremony === true;
    return {
      ...c,
      name: HCP_NAME,
      implementation: HCP_NAME,
      platform: HCP_PLATFORM,
      version: `${c.version}; ${HCP_ROW_LABEL}`,
      bindings: [...c.bindings, ...(ceremony ? ["tsp", "didcomm-v2", "didcomm"] : [])],
      // `payloadValidate`: the payload check is VTI's own (its schema index and the checker its dispatch gate uses, called through the host).
      notOffered: { ...(c.notOffered ?? {}), ...hcpNotOffered() },
      // `hcpHeldContext`: the host holds a VTA context for every context a setting names (`/ctl/hcp/context`, and `hcp/configure`), so `context-sources/set` passes VTI's own unknownContext check for it. `hcpTestClock` is not offered: VTI reads the wall clock directly (docs/47).
      optional: [...c.optional, "payloadValidate", ...(ceremony ? ["trigger.hcpSetup", "hcpHeldContext"] : [])],
      ceremonyRoles: [...(c.ceremonyRoles ?? []), ...(ceremony ? [{ ceremony: HCP_CEREMONY, roles: ["provider"] }, { ceremony: BEHAVIOURAL_GROUP, roles: ["provider"] }] : [])],
    };
  }

  override async connect(params: ConnectParams): Promise<ConnectResult> {
    this.peers.add(params.peer.vid);
    return super.connect(params);
  }

  /** The HCP host's operation budget runs on a manual clock (one operation a second per subject) that never moves on its own: move it by the wait the refusal states. */
  protected override async waitRateLimit(body: string): Promise<void> {
    await this.hctl("hcp/clock", { advanceSecs: Math.ceil(retryAfterMs(body) / 1000) });
  }

  override async reset(): Promise<void> {
    this.peers.clear();
    await super.reset();
  }

  override async trigger(action: string, args: Record<string, unknown> = {}): Promise<{ documents: string[] }> {
    if (action !== "hcp.configure") return super.trigger(action, args);
    await this.hctl("hcp/configure", { managementClient: args.managementClient ?? null, contextSources: args.contextSources ?? true });
    return { documents: [] };
  }

  /** Helper layer: the verdict of VTI's own payload check (`vti_specs::schema_index` + `vta_sdk::schema_cache::check`, run in the host). A type VTI holds no schema for is an error, never a verdict. */
  async validatePayload(params: ValidatePayloadParams): Promise<ValidatePayloadResult> {
    const req = payloadCheckRequest(params.document);
    const r = await this.hctl("hcp/validate-payload", req);
    if (r.known !== true) throw new Error(`VTI's schema index holds no payload schema for ${req.type}`);
    return { valid: r.valid === true, ...(typeof r.reason === "string" ? { reason: r.reason } : {}) };
  }

  override async send(params: SendParams): Promise<SendResult> {
    if (params.from.kind !== "actor" || !this.peers.has(params.from.vid)) return super.send(params);
    const doc = parse(params.bytes);
    if (doc === undefined) throw new Error("hcp carrier: the document is not JSON");
    const r = await this.hctl("hcp/send", { as: params.from.vid, doc }, 90_000);
    const replies = isObject(r.reply) ? [JSON.stringify(r.reply)] : [];
    return { replies, transport: { kind: "document" }, quiescentAfterMs: 0 };
  }
}

/** One document the actor holds: what it sent, or what reached it (relayed answer or wire push). */
interface Held { dir: "in" | "out"; doc: Record<string, unknown> }

/** A harness actor of the HCP row: the Context Client (role `client`) or the Management Client (role `manager`). */
export class HcpActor implements Adapter {
  protected identity: Identity | undefined;
  protected held: Held[] = [];
  /** The bytes of each upload this actor opened with import/initiate, by the thread of the transfer (docs/46): put-chunk takes its chunks from them. */
  protected uploads = new Map<string, { bytes: Buffer; chunkSize: number }>();
  protected providerDid = "";
  protected readonly role: "client" | "manager";
  protected readonly ctl: Ctl;
  protected readonly version: string;
  private readonly pollSecs: number;
  /** How long a step waits for a document to reach this actor's inbox before it fails. */
  protected readonly awaitSecs: number;
  constructor(role: "client" | "manager", ctl: Ctl, version: string, pollSecs = 2, awaitSecs = 30) {
    this.role = role; this.ctl = ctl; this.version = version; this.pollSecs = pollSecs; this.awaitSecs = awaitSecs;
  }

  private get kind(): "agent" | "keyring" { return this.role === "client" ? "agent" : "keyring"; }
  private get seed(): number { return this.role === "client" ? SEEDS.client : SEEDS.manager; }

  /** Register (idempotent) with the host: mediator account, resolver entries and the carrier session. */
  protected async ensure(): Promise<Identity> {
    const r = await this.ctl("hcp/actor", { name: this.role, kind: this.kind, seed: this.seed });
    const did = String(r.did), vm = String(r.verificationMethod);
    if (this.identity === undefined || this.identity.did !== did) this.identity = { did, verificationMethod: vm, signer: signerFor(this.seed, did, vm) };
    return this.identity;
  }

  async capabilities(): Promise<Capabilities> {
    return {
      name: `${HCP_NAME}-${this.role === "client" ? "context-client" : "management-client"}`,
      implementation: `${HCP_NAME}-harness`,
      platform: HCP_PLATFORM,
      version: `harness actor (class D), ${this.role === "client" ? "TSP" : "DIDComm"} through the host; ${this.version}`,
      tierMax: 1,
      bindings: this.role === "client" ? ["tsp"] : ["didcomm-v2", "didcomm"],
      supportedTypes: [],
      initiates: [...new Set([...(this.role === "client" ? CLIENT_KINDS : MANAGER_KINDS), ...BEHAVIOURAL_KINDS])],
      ceremonyRoles: [{ ceremony: HCP_CEREMONY, roles: [this.role] }, { ceremony: BEHAVIOURAL_GROUP, roles: [this.role] }],
      optional: ["clockFree", "initiate", "peer.connect", "observe.received", "observe.ceremony", "transportIdentity"],
      notOffered: {},
      carriers: [],
      cryptosuites: ["eddsa-jcs-2022"],
      window: { maxAgeSeconds: 600, clockSkewSeconds: 60, expiryHorizonSeconds: 2_592_000 },
      pins: { framework: "0.6.0", error: "0.6", binding: "tsp/0.3" },
    };
  }

  async provision(): Promise<Record<string, ProvisionedRole>> {
    const id = await this.ensure();
    return { peer: { vid: id.did, transportAddress: this.kind === "agent" ? "tsp" : "didcomm", keyCustody: "harness" } };
  }
  async trust(): Promise<void> { /* the host's resolver caches hold the identities */ }
  async setClock(): Promise<void> { /* real clock */ }
  async advance(): Promise<void> { /* real clock */ }
  async snapshot(): Promise<string> { return String(this.held.length); }
  async diff(): Promise<{ changed: boolean }> { return { changed: false }; }
  async restart(): Promise<void> { /* nothing to restart */ }
  async verifyProof(): Promise<{ valid: boolean }> { throw new Error("verifyProof: not offered by the HCP harness actor"); }
  async trigger(): Promise<{ documents: string[] }> { return { documents: [] }; }
  async reset(): Promise<void> { this.held = []; this.uploads.clear(); this.providerDid = ""; }
  async connect(params: ConnectParams): Promise<ConnectResult> {
    if (params.role === "provider") this.providerDid = params.peer.vid;
    return { connected: true };
  }

  protected remember(dir: "in" | "out", doc: Record<string, unknown>): void {
    if (typeof doc.id === "string" && this.held.some((h) => h.dir === dir && h.doc.id === doc.id)) return;
    this.held.push({ dir, doc });
  }

  /** Read the actor's mediator inbox (the real wire) into the held documents. */
  protected async pollWire(waitSecs: number): Promise<void> {
    await this.ensure();
    const r = await this.ctl("hcp/inbox", { as: this.role, waitSecs }, (waitSecs + 30) * 1000);
    for (const d of Array.isArray(r.documents) ? r.documents : []) if (isObject(d)) this.remember("in", d);
  }

  /** Wait (bounded) until a held incoming document satisfies `pred`; the wire is polled while it does not. */
  protected async await(pred: (d: Record<string, unknown>) => boolean, totalSecs: number): Promise<Record<string, unknown> | undefined> {
    const end = Date.now() + totalSecs * 1000;
    for (;;) {
      const hit = [...this.held].reverse().find((h) => h.dir === "in" && pred(h.doc));
      if (hit !== undefined) return hit.doc;
      if (Date.now() >= end) return undefined;
      await this.pollWire(this.pollSecs);
    }
  }

  protected latestToken(): string | undefined {
    for (const h of [...this.held].reverse()) if (h.dir === "in" && isGrantResponse(h.doc.type) && isObject(h.doc.payload) && typeof h.doc.payload.accessToken === "string") return h.doc.payload.accessToken;
    return undefined;
  }
  /** The Context Subject the latest grant names (an entry written under a token must name the grant's subject, entries/create Authorization). */
  protected latestGrantSubject(): string | undefined {
    for (const h of [...this.held].reverse()) if (h.dir === "in" && isGrantResponse(h.doc.type) && isObject(h.doc.payload) && isObject(h.doc.payload.grant) && isObject(h.doc.payload.grant.subject) && typeof h.doc.payload.grant.subject.id === "string") return h.doc.payload.grant.subject.id;
    return undefined;
  }
  /** The refs of the entries the latest entries/query answer this actor holds disclosed (what a share report names). */
  protected latestRefs(): string[] {
    for (const h of [...this.held].reverse()) if (h.dir === "in" && h.doc.type === `${T.entriesQuery}#response` && isObject(h.doc.payload) && Array.isArray(h.doc.payload.entries)) return (h.doc.payload.entries as Record<string, unknown>[]).map((e) => String(e.ref));
    throw new Error("shares-report: this client holds no query answer to name entries from");
  }
  protected latestGrantId(): string | undefined {
    for (const h of [...this.held].reverse()) if (h.dir === "in" && isGrantResponse(h.doc.type) && isObject(h.doc.payload) && isObject(h.doc.payload.grant) && typeof h.doc.payload.grant.grantId === "string") return h.doc.payload.grant.grantId;
    return undefined;
  }

  /** The bytes of an export (or an import's result) this actor retrieved with get-chunk on `thread`, in index order (the descriptor is the newest export/initiate or import/finalize answer on it). */
  protected reassemble(thread: string): Buffer {
    const answer = [...this.held].reverse().find((h) => h.dir === "in" && h.doc.threadId === thread && /\/hcp\/(export\/initiate|import\/finalize)\/0\.1#response$/.test(String(h.doc.type)));
    const pl = answer !== undefined && isObject(answer.doc.payload) ? answer.doc.payload : {};
    const d = (isObject(pl.descriptor) ? pl.descriptor : isObject(pl.result) ? pl.result : undefined) as Record<string, any> | undefined;
    if (d === undefined) throw new Error(`reassemble: no descriptor was received on thread ${thread}`);
    const parts: Buffer[] = [];
    for (let i = 0; i < d.chunks.chunkCount; i++) {
      const c = [...this.held].reverse().find((h) => h.dir === "in" && String(h.doc.type).endsWith("/hcp/transfer/get-chunk/0.1#response") && isObject(h.doc.payload) && h.doc.payload.bundleId === d.bundleId && h.doc.payload.index === i);
      if (c === undefined || !isObject(c.doc.payload)) throw new Error(`reassemble: chunk ${i} of ${d.bundleId} was not retrieved`);
      parts.push(Buffer.from(String(c.doc.payload.data), "base64url"));
    }
    return Buffer.concat(parts);
  }

  async initiate(p: InitiateParams): Promise<InitiateResult> {
    const id = await this.ensure();
    const a = p.args ?? {};
    const str = (k: string): string | undefined => (typeof a[k] === "string" ? (a[k] as string) : undefined);
    const mk = (o: Parameters<typeof buildDocument>[1]): InitiateResult => {
      const doc = buildDocument(id.signer, o);
      this.remember("out", doc);
      return { threadId: doc.threadId, documents: [JSON.stringify(doc)], sent: false };
    };
    const t = p.thread === undefined ? {} : { threadId: p.thread };
    const t0 = t;
    const ver = str("version");
    const bool = (k: string): boolean => a[k] === true;
    switch (p.kind) {
      case "grants-request":
        return mk({ type: taskUri("hcp/grants/request", ver ?? "0.1"), recipient: p.to, payload: grantRequestPayload(str("purpose") ?? PURPOSE, str("grantType") as "temporary" | "persistent" | undefined, bool("write"), isObject(a.onwardSharing) ? (a.onwardSharing as { domains?: string[] }) : undefined), ...t });
      case "entries-query": {
        const token = str("token") ?? this.latestToken();
        if (token === undefined) throw new Error("entries-query: this client holds no access token");
        return mk({ type: T.entriesQuery, recipient: p.to, payload: queryPayload(token, str("purpose") ?? (a.otherPurpose === true ? OTHER_PURPOSE : PURPOSE), str("query") ?? "seat", { ...(typeof a.maxEntries === "number" ? { maxEntries: a.maxEntries } : {}), ...(Array.isArray(a.categories) ? { categories: a.categories as string[] } : {}) }), ...t });
      }
      case "removal-ack": {
        // docs/48: the notice of a removal (the event the scenario names, when it names one) reached this key's inbox; the acknowledgement is the empty response on the notice's own thread
        const notice = await this.await((d) => d.type === `${T.removalNotice}#request` && (str("event") === undefined || (isObject(d.payload) && d.payload.event === str("event"))), this.awaitSecs);
        if (notice === undefined) throw new Error(`removal-ack: no removal notice${str("event") === undefined ? "" : ` for the event ${str("event")}`} reached this key's inbox`);
        return mk({ type: `${T.removalNotice}#response`, recipient: p.to, payload: {}, threadId: String(notice.threadId) });
      }
      case "fetch-request":
        // docs/48 leg A: the Management Client asks the provider to fetch the site's request; a scenario that gives no sitePeerDid sends none
        return mk({ type: T.fetchRequest, recipient: p.to, payload: { requestId: str("requestId") ?? FETCH_REQUEST_ID, ...(str("sitePeerDid") === undefined ? {} : { sitePeerDid: str("sitePeerDid") }) }, ...t });
      case "site-offer": {
        // docs/48 leg B, the site's side: the site signs the grants/request it is ready to make, addressed to the provider, and offers it under the requestId. Nothing is sent to the provider by the site;
        // a provider that can ask the site for it (the oracle, through the control route hcp/site-offer) takes it from the offer. A host with no such route cannot be driven this way.
        const doc = buildDocument(id.signer, { type: taskUri("hcp/grants/request", ver ?? "0.1"), recipient: str("recipient") ?? p.to, payload: grantRequestPayload(str("purpose") ?? PURPOSE, undefined, false, undefined) });
        this.remember("out", doc);
        // the scenario may bend the offer: `site` (the DID the code names, when it is not the signer), `recipient` (the provider the request is addressed to) and `tamper` (the payload changed after signing)
        if (bool("tamper")) doc.payload = { ...(doc.payload as Record<string, unknown>), expiresIn: 60 };
        await this.ctl("hcp/site-offer", { requestId: str("requestId") ?? FETCH_REQUEST_ID, request: doc, ...(str("site") === undefined ? {} : { site: str("site") }) });
        return { threadId: doc.threadId, documents: [], sent: true };
      }
      case "issued-ack": {
        const push = await this.await((d) => d.type === `${T.grantsIssued}#request`, this.awaitSecs);
        const grantId = push !== undefined && isObject(push.payload) && isObject(push.payload.response) && isObject(push.payload.response.payload) && isObject(push.payload.response.payload.grant) ? push.payload.response.payload.grant.grantId : undefined;
        if (push === undefined || typeof grantId !== "string") throw new Error("issued-ack: no hcp/grants/issued push carrying a grant reached this client's inbox");
        return mk({ type: `${T.grantsIssued}#response`, recipient: p.to, payload: { grantId }, threadId: String(push.threadId) });
      }
      case "revoked-ack": {
        const notice = await this.await((d) => d.type === T.grantsRevoked, this.awaitSecs);
        if (notice === undefined) throw new Error("revoked-ack: no hcp/grants/revoked notice reached this client's inbox");
        return mk({ type: `${T.grantsRevoked}#response`, recipient: p.to, payload: {}, threadId: String(notice.threadId) });
      }
      case "consent-decision": {
        if (p.thread === undefined) throw new Error("consent-decision: the held request's thread is required");
        const req = await this.await((d) => d.type === T.consentRequest && d.parentThreadId === p.thread, this.awaitSecs);
        if (req === undefined || !isObject(req.payload)) throw new Error(`consent-decision: no task-consent/request for thread ${p.thread} reached this client's inbox`);
        return mk({ type: T.consentDecision, recipient: p.to, payload: { challenge: req.payload.challenge, payloadDigest: req.payload.payloadDigest, decision: str("decision") ?? "approve" }, purpose: "assertionMethod" });
      }
      case "entries-create": {
        const version = ver ?? "0.1";
        const purpose = version === "0.2" && !bool("omitPurpose") ? str("purpose") ?? PURPOSE : undefined;
        return mk({ type: taskUri("hcp/entries/create", version), recipient: p.to, payload: entryPayload(`${str("value") ?? "Prefers a window seat"}${typeof a.pad === "number" ? ` ${"y".repeat(a.pad)}` : ""}`, { ...(str("token") === undefined ? {} : { token: str("token")! }), ...(purpose === undefined ? {} : { purpose }), ...(str("category") === undefined ? {} : { category: str("category")! }), ...(str("token") === undefined || this.latestGrantSubject() === undefined ? {} : { subject: this.latestGrantSubject()! }), ...(str("language") === undefined ? {} : { language: str("language")! }), ...(str("confidence") === undefined ? {} : { confidence: str("confidence")! }), ...(Array.isArray(a.permittedPurposes) ? { permittedPurposes: a.permittedPurposes as string[] } : {}) }), ...t });
      }
      case "grants-revoke": {
        const grantId = str("grantId") ?? this.latestGrantId();
        if (grantId === undefined) throw new Error("grants-revoke: no grant is known to this actor");
        return mk({ type: T.grantsRevoke, recipient: p.to, payload: { grantId, ...(str("token") === undefined ? {} : { accessToken: str("token") }) }, ...t });
      }
      case "grants-relinquish": {
        const token = str("token") ?? this.latestToken(), grantId = str("grantId") ?? this.latestGrantId();
        if (token === undefined || grantId === undefined) throw new Error("grants-relinquish: this actor holds no grant and token");
        return mk({ type: T.grantsRelinquish, recipient: p.to, payload: { grantId, accessToken: token }, ...t });
      }
      case "grants-renew": {
        const grantId = str("grantId") ?? this.latestGrantId();
        if (grantId === undefined) throw new Error("grants-renew: no grant is known to this actor");
        return mk({ type: T.grantsRenew, recipient: p.to, payload: { grantId }, ...t });
      }
      case "grants-elect": {
        if (str("requestThreadId") === undefined) throw new Error("grants-elect: requestThreadId is required");
        return mk({ type: T.grantsElect, recipient: p.to, payload: { requestThreadId: str("requestThreadId"), grantType: str("grantType") ?? "persistent", ...(str("token") === undefined ? {} : { accessToken: str("token") }) }, ...t });
      }
      case "audit-read": case "disclosures-summary": {
        // docs/44: the document the scenario asks for, with only the members it names; a Context Client can be told to build a Management Client's task
        const aa: AuditTaskArgs = {
          ...(str("token") === undefined ? {} : { token: str("token")! }), ...(str("client") === undefined ? {} : { client: str("client")! }), ...(str("category") === undefined ? {} : { category: str("category")! }),
          ...(str("eventType") === undefined ? {} : { eventType: str("eventType")! }), ...(str("from") === undefined ? {} : { from: str("from")! }), ...(str("to") === undefined ? {} : { to: str("to")! }),
          ...(str("cursor") === undefined ? {} : { cursor: str("cursor")! }), ...(typeof a.limit === "number" ? { limit: a.limit } : {}),
        };
        return mk({ type: taskUri(p.kind === "audit-read" ? "hcp/audit/read" : "hcp/disclosures/summary", ver ?? (p.kind === "audit-read" ? "0.1" : "0.2")), recipient: p.to, payload: auditPayload(aa, p.kind === "disclosures-summary"), ...t });
      }
      case "directives-set": case "directives-list": case "directives-remove": case "rules-set": case "rules-list": case "rules-remove": case "context-sources-get": case "context-sources-set":
      case "management-client-get": case "management-client-set": case "delegations-list": case "delegations-end":
        return mk({ type: taskUri(GOVERNANCE_TASKS[p.kind]!, ver ?? "0.1"), recipient: p.to, payload: governancePayload(isObject(a.payload) ? a.payload : undefined, str("token")), ...t });
      case "export": case "export-initiate": case "import": case "import-finalize": case "transfer-get-chunk": case "transfer-end": {
        // docs/46: the document the scenario asks for, member for member (the actor never decides who may do what); an import may carry an export the actor builds from the scenario's fixture
        const t = TRANSFER_TASKS[p.kind]!;
        const payload: Record<string, unknown> = { ...(isObject(a.payload) ? a.payload : {}), ...(str("token") === undefined ? {} : { accessToken: str("token") }) };
        if (p.kind === "import" && isObject(a.fixture)) payload.export = exportFixture(a.fixture);
        return mk({ type: taskUri(t.slug, ver ?? t.version), recipient: p.to, payload, ...t0 });
      }
      case "import-initiate": {
        // the upload is the bytes of the export the scenario builds (`fixture`), or those of an export retrieved on another thread (`fromThread`); the manifest is the one the bytes make unless the scenario names a defect
        let bytes: Buffer;
        if (isObject(a.fixture)) bytes = Buffer.from(JSON.stringify(exportFixture(a.fixture)), "utf8");
        else if (str("fromThread") !== undefined) bytes = this.reassemble(str("fromThread")!);
        else throw new Error("import-initiate: the scenario names no upload (fixture or fromThread)");
        const chunkSize = typeof a.chunkSize === "number" ? a.chunkSize : 16384;
        const payload = { ...importInitiatePayload(bytes, chunkSize, { ...(bool("badSha") ? { badSha: true } : {}), ...(bool("badCount") ? { badCount: true } : {}), ...(bool("fewDigests") ? { fewDigests: true } : {}) }, isObject(a.payload) ? a.payload : {}), ...(str("token") === undefined ? {} : { accessToken: str("token") }) };
        const doc = mk({ type: taskUri("hcp/import/initiate", ver ?? "0.1"), recipient: p.to, payload, ...t0 });
        this.uploads.set(doc.threadId ?? "", { bytes, chunkSize });
        return doc;
      }
      case "transfer-put-chunk": {
        // a chunk of the upload opened on this thread (or `uploadThread`), as the manifest has it, or the chunk the scenario spoils (`flip`: one byte changed; `short`: cut short), or literal bytes (`text`)
        const up = this.uploads.get(str("uploadThread") ?? p.thread ?? "");
        const index = typeof a.index === "number" ? a.index : 0;
        let data: Buffer, digest: string;
        if (str("text") !== undefined) { data = Buffer.from(str("text")!, "utf8"); digest = chunkDigestMultibase(data); }
        else {
          if (up === undefined) throw new Error("transfer-put-chunk: no upload was opened on this thread");
          const parts = chunkParts(up.bytes, up.chunkSize);
          const whole = parts[Math.min(index, parts.length - 1)]!;
          digest = chunkDigestMultibase(whole);
          data = bool("flip") ? Buffer.from(whole.map((b, i) => (i === 3 ? b ^ 1 : b))) : bool("short") ? whole.subarray(0, 100) : whole;
          if (typeof a.digestOf === "number") digest = chunkDigestMultibase(parts[a.digestOf]!);
        }
        const payload = { ...(isObject(a.payload) ? a.payload : {}), bundleId: str("bundleId"), index, digestMultibase: digest, data: data.toString("base64url") };
        return mk({ type: taskUri("hcp/transfer/put-chunk", ver ?? "0.1"), recipient: p.to, payload, ...t0 });
      }
      case "discovery":
        return mk({ type: T.discovery, recipient: p.to, payload: discoveryPayload(Array.isArray(a.patterns) ? (a.patterns as string[]) : undefined), ...t });
      case "grants-list":
        return mk({ type: taskUri("hcp/grants/list", ver ?? "0.1"), recipient: p.to, payload: { ...(str("token") === undefined ? {} : { accessToken: str("token") }), ...(str("status") === undefined ? {} : { status: str("status") }) }, ...t });
      case "shares-report": {
        // docs/48: a report of a share, with the refs the latest query under this token returned unless the scenario names others
        const token = str("token") ?? this.latestToken();
        if (token === undefined) throw new Error("shares-report: this client holds no access token");
        const refs = Array.isArray(a.refs) ? (a.refs as string[]) : this.latestRefs();
        return mk({ type: taskUri("hcp/shares/report", ver ?? "0.1"), recipient: p.to, payload: shareReportPayload({ token, refs, ...(str("purpose") === undefined ? {} : { purpose: str("purpose")! }), ...(str("domain") === undefined ? {} : { domain: str("domain")! }) }), ...t });
      }
      case "grants-read-own": {
        const token = str("token") ?? this.latestToken();
        if (token === undefined) throw new Error("grants-read-own: this actor holds no access token");
        return mk({ type: T.grantsReadOwn, recipient: p.to, payload: { accessToken: token }, ...t });
      }
      case "entries-get": case "entries-revise": case "entries-withdraw": case "entries-confirm": case "entries-hard-delete": case "entries-restrict-purposes": case "entries-set-categories": {
        // docs/43: the document the scenario asks for, with only the members it names (the actor never decides who may do what: a Context Client can be told to build a Management Client's task)
        const ta: EntryTaskArgs = {
          version: ver ?? (p.kind === "entries-get" || p.kind === "entries-revise" || p.kind === "entries-withdraw" ? "0.3" : "0.1"),
          ...(str("token") === undefined ? {} : { token: str("token")! }), ...(str("ref") === undefined ? {} : { ref: str("ref")! }), ...(str("entryId") === undefined ? {} : { entryId: str("entryId")! }),
          ...(str("purpose") === undefined ? {} : { purpose: str("purpose")! }), ...(bool("omitPurpose") ? { omitPurpose: true } : {}), ...(bool("otherPurpose") ? { otherPurpose: true } : {}),
          ...(str("reason") === undefined ? {} : { reason: str("reason")! }), ...(str("value") === undefined ? {} : { value: str("value")! }), ...(str("language") === undefined ? {} : { language: str("language")! }),
          ...(typeof a.expectedVersion === "number" ? { expectedVersion: a.expectedVersion } : {}), ...(str("disposition") === undefined ? {} : { disposition: str("disposition")! }),
          ...("permittedPurposes" in a ? { permittedPurposes: a.permittedPurposes as string[] | null } : {}), ...(Array.isArray(a.categories) ? { categories: a.categories as string[] } : {}),
        };
        const slug = p.kind.replace("entries-", "hcp/entries/");
        const build: Record<string, (x: EntryTaskArgs) => Record<string, unknown>> = { "entries-get": getPayload, "entries-revise": revisePayload, "entries-withdraw": withdrawPayload, "entries-confirm": confirmPayload, "entries-hard-delete": hardDeletePayload, "entries-restrict-purposes": restrictPayload, "entries-set-categories": setCategoriesPayload };
        return mk({ type: taskUri(slug, ta.version), recipient: p.to, payload: build[p.kind]!(ta), ...t });
      }
      default:
        throw new Error(`unknown step kind ${p.kind}`);
    }
  }

  /** The runner relays the provider's answer to an actor's document here: it is recorded, nothing is sent back. */
  async send(p: SendParams): Promise<SendResult> {
    const d = parse(p.bytes);
    if (d !== undefined) this.remember("in", d);
    return { replies: [], transport: { kind: "none" }, quiescentAfterMs: 0 };
  }

  async observe(q: ObserveQuery): Promise<ObserveResult> {
    if (q.query === "received") {
      const want = (d: Record<string, unknown>): boolean => (q.threadId === undefined || d.threadId === q.threadId || d.parentThreadId === q.threadId) && (q.type === undefined || d.type === q.type) && (q.from === undefined || d.issuer === q.from);
      if (q.type !== undefined && !this.held.some((h) => h.dir === "in" && want(h.doc))) await this.await(want, this.awaitSecs);
      else await this.pollWire(0);
      const docs = this.held.filter((h) => h.dir === "in" && want(h.doc)).map((h) => JSON.stringify(h.doc));
      return { value: docs.length, documents: docs };
    }
    if (q.query === "ceremony") return { value: this.stateOf(String(q.threadId)) };
    throw new Error(`observe ${q.query}: not offered by the HCP harness actor`);
  }

  /** The actor's own reading of one thread: an answer that is not an error, a next step or a notice completes it; an error ends it refused; a next step holds it. */
  stateOf(thread: string): string {
    const on = this.held.filter((h) => h.doc.threadId === thread);
    if (on.length === 0) return "unknown";
    const notice = on.find((h) => h.dir === "in" && h.doc.type === T.grantsRevoked);
    if (notice !== undefined) return on.some((h) => h.dir === "out" && h.doc.type === `${T.grantsRevoked}#response`) ? "completed" : "open";
    // docs/48: the provider's other pushes (a removal notice, a pushed grant) are settled the same way, by the actor's own acknowledgement on the notice's thread
    for (const pushed of [T.removalNotice, T.grantsIssued]) {
      if (on.some((h) => h.dir === "in" && h.doc.type === `${pushed}#request`)) return on.some((h) => h.dir === "out" && h.doc.type === `${pushed}#response`) ? "completed" : "open";
    }
    // only an answer to the actor's own request counts: a next step, an error or a response (a consent nudge pushed on the thread is not one)
    const last = [...on].reverse().find((h) => h.dir === "in" && (h.doc.type === T.nextStep || h.doc.type === T.error || String(h.doc.type).endsWith("#response")));
    if (last === undefined) return "open";
    const ty = String(last.doc.type);
    if (ty === T.nextStep) return "held";
    if (ty === T.error) return "refused";
    return "completed";
  }
}

export async function createHcpAdapter(o: { role: string; ceremony: boolean; controlUrl: string; ctl: Ctl; version: string }): Promise<Adapter> {
  if (o.role === "C") return new HcpActor("client", o.ctl, o.version);
  if (o.role === "K") return new HcpActor("manager", o.ctl, o.version);
  if (o.role !== "P") throw new Error(`unknown role ${o.role}: P, C or K`);
  return new VtiHcpProvider({ controlUrl: o.controlUrl, version: o.version, hcpCeremony: o.ceremony }, o.ctl);
}
