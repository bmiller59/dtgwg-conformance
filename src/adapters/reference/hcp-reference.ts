// SPDX-License-Identifier: Apache-2.0
// The reference HCP provider as an adapter for the ceremony runner (docs/40, docs/05): `HcpOracle` wraps the pure model of hcp-provider.ts, plays the provider slot `P`
// of the FC-HCP scenarios and offers the host's control routes (`ctl`) the two harness actors (src/adapters/vti-hcp `HcpActor`, the Context Client and the
// Management Client) use in place of the Rust host: it registers their identities, carries each document to the model and keeps an inbox per actor for what the
// provider sends on its own (the consent request, the revocation notice). It is in process only: there is no adapter spec string and no network.
//
// Independence from the VTI adapter: nothing here imports src/adapters/vti-hcp or src/adapters/vti-inprocess. The `ctl` routes are named as the actors call them (the
// contract between the harness actors and any provider behind them); the identities, the key registry and every verdict are the oracle's own. Not an oracle of VTI,
// never evidence about a platform, never a conformance count.
import { createHash } from "node:crypto";
import type { Adapter, Capabilities, ConnectParams, ConnectResult, ObserveQuery, ProvisionedRole, SendParams, SendResult } from "../../adapter/contract.ts";
import { ed25519Signer, seedOf } from "../../crypto/didkey.ts";
import type { ResolvedKey } from "../../crypto/proof.ts";
import { HCP_SERVED, HcpProviderModel, HCP_URI, hcpUri } from "./hcp-provider.ts";

type Doc = Record<string, any>;
const PROVIDER_SEED = 0x7e;
/** The control function shape the harness actors call (structurally the same as the VTI host's, redeclared here so the oracle imports nothing of it). */
export type OracleCtl = (path: string, body?: unknown, timeoutMs?: number) => Promise<Record<string, unknown>>;

export class HcpOracle {
  readonly model: HcpProviderModel;
  private readonly keys = new Map<string, ResolvedKey>();
  private readonly agents = new Set<string>();
  private readonly admins = new Set<string>();
  private readonly extraAdmins = new Set<string>();
  private readonly byRole = new Map<string, string>();
  private readonly inbox = new Map<string, Doc[]>();
  private readonly signer = ed25519Signer(seedOf(PROVIDER_SEED));
  /** How far the test clock has been moved from the real one (docs/47): the provider's whole notion of time is `now()` plus this. */
  private offsetMs = 0;
  private readonly realNow: () => number;

  constructor(opts: { mutants?: readonly string[]; now?: () => number; holdLifetimeMs?: number } = {}) {
    this.realNow = opts.now ?? Date.now;
    this.model = new HcpProviderModel({
      did: this.signer.did, signer: this.signer, resolve: (vm) => this.keys.get(vm) ?? null,
      ...(opts.mutants === undefined ? {} : { mutants: opts.mutants }), now: () => this.realNow() + this.offsetMs, ...(opts.holdLifetimeMs === undefined ? {} : { holdLifetimeMs: opts.holdLifetimeMs }),
    });
  }

  get did(): string { return this.signer.did; }

  /** A fresh provider, as a reset gives one: no holds, grants, entries or inbox; the identities the actors registered stay known. */
  reset(): void {
    this.offsetMs = 0;
    this.model.reset();
    this.inbox.clear();
    this.extraAdmins.clear();
    for (const a of this.agents) this.model.registerClient(a);
    for (const a of this.admins) this.model.registerAdmin(a);
  }

  /** Move the provider's clock forward (the test clock, docs/47); what the provider then sends on its own (a notice it retries) goes to the inboxes. */
  advanceClock(ms: number): void { this.offsetMs += ms; this.deliver(this.model.tick()); }
  /** Set the provider's clock to an instant; never backwards. */
  setClockTo(atMs: number): void { this.advanceClock(Math.max(0, atMs - (this.realNow() + this.offsetMs))); }
  private deliver(push: { to: string; doc: Doc }[]): void { for (const p of push) this.inbox.set(p.to, [...(this.inbox.get(p.to) ?? []), p.doc]); }

  /** The routes the harness actors use: `hcp/actor` (register an identity), `hcp/configure`, `hcp/inbox`, `hcp/send`. */
  readonly ctl: OracleCtl = async (path, body = {}) => {
    const b = body as Doc;
    switch (path) {
      case "hcp/actor": return this.registerActor(String(b.name), String(b.kind), Number(b.seed));
      case "hcp/configure": this.deliver(this.model.configure(typeof b.managementClient === "string" ? b.managementClient : null, { contextSources: b.contextSources, delegations: b.delegations })); return { ok: true };
      // a further administrator of the provider, unrestricted in scope: a second Management Client key can then be listed (a deployment fact, not spec text); cleared by a reset
      // a site offers its signed request under a requestId (the site's side of leg B; the model cannot call an actor)
      case "hcp/site-offer": this.model.registerOffer(String(b.requestId), b.request as Doc, typeof b.site === "string" ? b.site : undefined); return { ok: true };
      case "hcp/admin": this.extraAdmins.add(String(b.did)); this.model.registerAdmin(String(b.did)); return { ok: true };
      case "hcp/inbox": return { documents: this.inbox.get(this.byRole.get(String(b.as)) ?? String(b.as)) ?? [] };
      case "hcp/send": {
        const h = this.model.handle(b.doc as Doc);
        this.deliver(h.push);
        return { reply: h.reply };
      }
      default: throw new Error(`oracle: no route ${path}`);
    }
  };

  private registerActor(role: string, kind: string, seed: number): Record<string, unknown> {
    const s = ed25519Signer(seedOf(seed));
    // an agent is a test identity of the oracle's own naming (a registered Context Client); the Management Client is a did:key
    const did = kind === "agent" ? `did:example:oracle-agent-${createHash("sha256").update(String(seed)).digest("hex").slice(0, 8)}` : s.did;
    const vm = kind === "agent" ? `${did}#key-0` : s.verificationMethod;
    this.keys.set(vm, { publicKey: s.publicKey, purposes: ["authentication", "assertionMethod"] });
    this.byRole.set(role, did);
    if (kind === "agent") { this.agents.add(did); this.model.registerClient(did); } else { this.admins.add(did); this.model.registerAdmin(did); }
    return { did, verificationMethod: vm, kind };
  }
}

/** The provider slot `P` of an FC-HCP scenario, in front of the oracle. */
export class HcpOracleProvider implements Adapter {
  private readonly peers = new Set<string>();
  private readonly oracle: HcpOracle;
  private readonly label: string;
  private readonly clock: boolean;
  /** `clock: false` stands for a provider that cannot move its clock (the VTI row): it does not offer hcpTestClock, so the scenarios that need it are skipped. */
  constructor(oracle: HcpOracle, mutants: readonly string[] = [], o: { clock?: boolean } = {}) { this.oracle = oracle; this.clock = o.clock !== false; this.label = mutants.length === 0 ? "reference-hcp-provider" : `reference-hcp-provider+${mutants.join("+")}`; }

  async capabilities(): Promise<Capabilities> {
    return {
      name: this.label, implementation: "reference-hcp-provider", version: "suite reference, HCP provider role (docs/40)", tierMax: 1, bindings: ["in-process"],
      supportedTypes: Object.entries(HCP_SERVED).flatMap(([slug, vs]) => vs.map((v) => hcpUri(slug, v))), carriers: [], cryptosuites: ["eddsa-jcs-2022"],
      optional: ["trigger.hcpSetup", "hcpHeldContext", "hcpOnwardSharing", "hcpSecondManager", "hcpFetchSite", ...(this.clock ? ["hcpTestClock"] : [])], notOffered: {}, window: { maxAgeSeconds: 600, clockSkewSeconds: 60, expiryHorizonSeconds: 2_592_000 },
      pins: { framework: "0.6.0", error: "0.6", binding: "none" }, ceremonyRoles: [{ ceremony: "FC-HCP", roles: ["provider"] }, { ceremony: "BH-HCP", roles: ["provider"] }],
    } as Capabilities;
  }
  async provision(): Promise<Record<string, ProvisionedRole>> { return { peer: { vid: this.oracle.did, transportAddress: "in-process", keyCustody: "iut" } }; }
  async trust(): Promise<void> { /* the oracle's registry holds the actors' keys */ }
  async setClock(iso: string): Promise<void> { this.oracle.setClockTo(Date.parse(iso)); }
  async advance(ms: number): Promise<void> { this.oracle.advanceClock(ms); }
  async restart(): Promise<void> { /* in memory */ }
  async snapshot(): Promise<string> { return String(this.oracle.model.grantsHeld()); }
  async diff(id: string): Promise<{ changed: boolean }> { return { changed: id !== (await this.snapshot()) }; }
  async verifyProof(): Promise<{ valid: boolean }> { throw new Error("verifyProof: not offered by the reference HCP provider"); }
  async reset(): Promise<void> { this.peers.clear(); this.oracle.reset(); }
  async connect(p: ConnectParams): Promise<ConnectResult> { this.peers.add(p.peer.vid); return { connected: true }; }
  async trigger(action: string, args: Record<string, unknown> = {}): Promise<{ documents: string[] }> {
    if (action === "hcp.admin") { await this.oracle.ctl("hcp/admin", args); return { documents: [] }; }
    if (action !== "hcp.configure") throw new Error(`trigger ${action}: not offered by the reference HCP provider`);
    await this.oracle.ctl("hcp/configure", args);
    return { documents: [] };
  }
  async observe(q: ObserveQuery): Promise<never> { throw new Error(`observe ${q.query}: not offered by the reference HCP provider`); }
  async send(p: SendParams): Promise<SendResult> {
    if (p.from.kind !== "actor" || !this.peers.has(p.from.vid)) throw new Error("the reference HCP provider takes documents from a connected actor only");
    const r = (await this.oracle.ctl("hcp/send", { doc: JSON.parse(p.bytes) })).reply;
    return { replies: r === null || r === undefined ? [] : [JSON.stringify(r)], transport: { kind: "document" }, quiescentAfterMs: 0 };
  }
}
