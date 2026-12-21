// SPDX-License-Identifier: Apache-2.0
// Test helper: a world of the reference HCP provider with registered actors of the test's own, a clock the test moves, and document builders (they do not use the VTI
// adapter's builders, so the oracle and the VTI row cannot agree by construction).
import { ed25519Signer, ed25519SignerAs, seedOf } from "../src/crypto/didkey.ts";
import { signDocument } from "../src/crypto/proof.ts";
import { HcpOracle } from "../src/adapters/reference/hcp-reference.ts";
import { HCP_URI } from "../src/adapters/reference/hcp-provider.ts";

export type Doc = Record<string, any>;
export const PURPOSE = "https://purposes.example/travel-booking";
export const ACCESS = [{ type: "https://hcp.example/spec/authorization/context-access", actions: ["read"], categories: ["preferences"], purposes: [{ code: PURPOSE, description: "Book travel" }] }];
export const ENTRY = (value: string) => ({
  schema: "https://hcp.example/spec/entry/2.0", subject: { id: "urn:uuid:5f0e4c1a-8b2d-4e6f-9a3c-7d1b2e4f6a80" }, content: { profile: "https://hcp.example/spec/content/text", value },
  assertion: { declarationType: "person-declared" }, classification: { categories: ["preferences"] }, record: { provenance: { source: "person-input" } },
});
export const HOUR = 3_600_000;

/** An oracle with three registered actors of the test's own (a Context Client, the Management Client, and a second registered client) and a clock the test moves. */
export class World {
  t = Date.parse("2026-12-12T10:00:00Z");
  readonly oracle: HcpOracle;
  client!: { did: string; sign: ReturnType<typeof ed25519SignerAs> };
  other!: { did: string; sign: ReturnType<typeof ed25519SignerAs> };
  manager!: { did: string; sign: ReturnType<typeof ed25519Signer> };
  private n = 0;
  constructor(mutants: string[] = [], holdLifetimeMs?: number) { this.oracle = new HcpOracle({ mutants, now: () => this.t, ...(holdLifetimeMs === undefined ? {} : { holdLifetimeMs }) }); }
  static async make(mutants: string[] = [], holdLifetimeMs?: number): Promise<World> {
    const w = new World(mutants, holdLifetimeMs);
    const agent = async (name: string, seed: number) => { const r = await w.oracle.ctl("hcp/actor", { name, kind: "agent", seed }); return { did: String(r.did), sign: ed25519SignerAs(seedOf(seed), String(r.did), "key-0") }; };
    w.client = await agent("probe-client", 0x31);
    w.other = await agent("probe-other", 0x33);
    const m = await w.oracle.ctl("hcp/actor", { name: "probe-manager", kind: "keyring", seed: 0x32 });
    w.manager = { did: String(m.did), sign: ed25519Signer(seedOf(0x32)) };
    await w.oracle.ctl("hcp/configure", { managementClient: w.manager.did });
    return w;
  }
  doc(as: { did: string; sign: any }, type: string, payload: unknown, o: { thread?: string; parent?: string; signed?: boolean; recipient?: string; purpose?: "authentication" | "assertionMethod" } = {}): Doc {
    const id = `urn:uuid:00000000-0000-4000-8000-${String(++this.n).padStart(12, "0")}`;
    const body = { id, type, issuer: as.did, recipient: o.recipient ?? this.oracle.did, issuedAt: new Date(this.t).toISOString().replace(".000Z", "Z"), threadId: o.thread ?? id, ...(o.parent === undefined ? {} : { parentThreadId: o.parent }), payload };
    return o.signed === false ? body : (signDocument(body, as.sign, { created: this.t, purpose: o.purpose ?? "authentication" }) as Doc);
  }
  async send(d: Doc): Promise<Doc | null> { return ((await this.oracle.ctl("hcp/send", { doc: d })).reply as Doc | null); }
  async inbox(as: string): Promise<Doc[]> { return (await this.oracle.ctl("hcp/inbox", { as })).documents as Doc[]; }
  /** A grant request on a new thread; resolves with the thread. */
  async request(as = this.client, payload: Doc = { access: ACCESS }): Promise<{ thread: string; reply: Doc }> {
    const d = this.doc(as, HCP_URI.grantRequest, payload);
    return { thread: d.threadId, reply: (await this.send(d))! };
  }
  resubmit(thread: string, as = this.client, payload: Doc = { access: ACCESS }): Promise<Doc | null> { return this.send(this.doc(as, HCP_URI.grantRequest, payload, { thread })); }
  /** The person's decision for a held thread, read from the consent request the provider sent. */
  async decide(thread: string, decision: "approve" | "deny", as: { did: string; sign: any } = this.manager): Promise<Doc | null> {
    const req = (await this.inbox(this.manager.did)).find((d) => d.type === HCP_URI.consentRequest && d.parentThreadId === thread)!;
    return this.send(this.doc(as, HCP_URI.consentDecision, { challenge: req.payload.challenge, payloadDigest: req.payload.payloadDigest, decision }, { purpose: "assertionMethod" }));
  }
  /** Request, approve, collect: the grant response. */
  async grant(): Promise<{ thread: string; token: string; grantId: string; reply: Doc }> {
    const { thread } = await this.request();
    await this.decide(thread, "approve");
    const reply = (await this.resubmit(thread))!;
    return { thread, token: reply.payload.accessToken, grantId: reply.payload.grant.grantId, reply };
  }
  query(token: string, o: { as?: { did: string; sign: any }; purpose?: string; categories?: string[]; query?: string; maxEntries?: number } = {}): Promise<Doc | null> {
    return this.send(this.doc(o.as ?? this.client, HCP_URI.entriesQuery, { accessToken: token, purpose: o.purpose ?? PURPOSE, query: o.query ?? "seat", ...(o.categories === undefined ? {} : { categories: o.categories }), ...(o.maxEntries === undefined ? {} : { maxEntries: o.maxEntries }) }));
  }
  create(as: { did: string; sign: any } = this.manager, value = "Prefers a window seat"): Promise<Doc | null> { return this.send(this.doc(as, HCP_URI.entriesCreate, ENTRY(value))); }
  revoke(grantId: string, as: { did: string; sign: any } = this.manager): Promise<Doc | null> { return this.send(this.doc(as, HCP_URI.grantRevoke, { grantId })); }
}
export const code = (d: Doc | null): string => (d !== null && d.type === HCP_URI.error ? String(d.payload.code) : String(d?.type));
export const isDenied = (d: Doc | null): boolean => code(d) === "permissionDenied";

