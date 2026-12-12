// SPDX-License-Identifier: Apache-2.0
// The paired row of keyring (docs/41 section 5): keyring's own Management Client code against VTI's in-process VTA, "logic over a runner-carried
// DIDComm relay", never wire interop and never "conforms".
//
// What is keyring's: every document this participant sends is built and signed by keyring's own code in its jest host (the capture session of
// emitters.ts): the consent decision by `VtaClient.decideConsent` (its own version ladder, 0.2 first), the grants list by `hcpManagementPort.listGrants`,
// the revoke by `revokeHcpGrant`. The answer the VTA gives is read by keyring's own code too (the same port, scripted with the real answer), and that
// reading is the participant's own ceremony state for the thread (`observe ceremony`): completed when keyring read the answer as the task's result,
// refused when it read a refusal, aborted when it could not read the answer.
//
// What is not keyring's (class D): the carrier. Keyring's `VtaClient` needs a Credo agent and a DIDComm session to send; the harness does not run one, so
// the capture session keeps the signed document and the scenario runner relays it to the in-process VTA, which carries it over the Management Client's
// DIDComm session of the host (the same carrier the harness Management Client uses). The mediator is the host's test mediator, the identity is the
// seed-0x4b did:key both the harness actor and keyring's jest host hold, and the grant request of the agent comes from the harness Context Client.
import { appendFileSync } from "node:fs";
import { HcpActor } from "../vti-hcp/adapter.ts";
import { T } from "../vti-hcp/documents.ts";
import type { Adapter, Capabilities, InitiateParams, InitiateResult, SendParams, SendResult } from "../../adapter/contract.ts";
import type { Ctl } from "../vti-hcp/host.ts";
import { isObject } from "../../util/json.ts";

export const PAIRED_NAME = "keyring-hcp-paired-management-client";
/** The step kinds this participant builds with keyring's own code. */
export const PAIRED_KINDS = ["consent-decision", "grants-list", "grants-revoke"] as const;
export const PAIRED_LABEL = "logic over a runner-carried DIDComm relay to the in-process VTA (documents built and signed by keyring's own code, answers read by keyring's own code)";

type Doc = Record<string, unknown>;
interface Reaction { outcome: Doc; sent: string[]; docs: Doc[] }

export class KeyringPairedManager extends HcpActor {
  private readonly krHost: Adapter;
  /** thread -> what keyring made of the VTA's answer */
  private readonly readings = new Map<string, Doc>();
  private readonly pending = new Map<string, { scenario: "pair-list" | "pair-revoke"; type: string; args: Doc }>();
  private vta = "";

  constructor(krHost: Adapter, ctl: Ctl, version: string) {
    super("manager", ctl, version);
    this.krHost = krHost;
  }

  override async capabilities(): Promise<Capabilities> {
    const c = await super.capabilities();
    const kr = await this.krHost.capabilities();
    return {
      ...c,
      name: PAIRED_NAME,
      implementation: "keyring (tessero-keyring)",
      platform: "keyring",
      version: `${kr.version}; paired row: ${PAIRED_LABEL}; ${c.version}`,
      initiates: [...PAIRED_KINDS],
      optional: [...c.optional, "initiate.productDocuments"],
    };
  }

  override async connect(params: Parameters<HcpActor["connect"]>[0]): ReturnType<HcpActor["connect"]> {
    if (params.role === "provider") this.vta = params.peer.vid;
    return super.connect(params);
  }

  private async react(args: Doc): Promise<Reaction> {
    const res = await this.krHost.trigger("react", args);
    const first = res.documents[0];
    if (first === undefined) throw new Error("the keyring host returned no reaction");
    return JSON.parse(first) as Reaction;
  }

  /** The one document keyring built of `type` (the capture keeps every rung of a version ladder; the first is the newest). */
  private builtOf(r: Reaction, type: string): Doc {
    const d = r.docs.find((x) => x.type === type);
    if (d === undefined) throw new Error(`keyring built no ${type} (it sent ${r.sent.join(", ") || "nothing"})`);
    return d;
  }

  override async initiate(p: InitiateParams): Promise<InitiateResult> {
    await this.ensure();
    const a = p.args ?? {};
    const hand = (d: Doc): InitiateResult => {
      this.remember("out", d);
      return { threadId: String(d.threadId), documents: [JSON.stringify(d)], sent: false };
    };
    switch (p.kind) {
      case "consent-decision": {
        if (p.thread === undefined) throw new Error("consent-decision: the held request's thread is required");
        const req = await this.await((d) => d.type === T.consentRequest && d.parentThreadId === p.thread, this.awaitSecs);
        if (req === undefined || !isObject(req.payload)) throw new Error(`consent-decision: no task-consent/request for thread ${p.thread} reached this participant's inbox`);
        const r = await this.react({ scenario: "pair-decide", vta: p.to, args: { challenge: req.payload.challenge, payloadDigest: req.payload.payloadDigest, decision: typeof a.decision === "string" ? a.decision : "approve" } });
        // keyring's decideConsent walks its own ladder: the newest rung (0.2) is the first document; the runner carries that one
        return hand(r.docs[0] ?? (() => { throw new Error("keyring built no consent decision"); })());
      }
      case "grants-list": {
        const r = await this.react({ scenario: "pair-list", vta: p.to });
        const d = this.builtOf(r, T.grantsList);
        this.pending.set(String(d.threadId), { scenario: "pair-list", type: "hcp/grants/list/0.1", args: {} });
        return hand(d);
      }
      case "grants-revoke": {
        const grantId = typeof a.grantId === "string" ? a.grantId : this.latestGrantId();
        if (grantId === undefined) throw new Error("grants-revoke: no grant is known to this participant");
        const r = await this.react({ scenario: "pair-revoke", vta: p.to, args: { grantId } });
        const d = this.builtOf(r, T.grantsRevoke);
        this.pending.set(String(d.threadId), { scenario: "pair-revoke", type: "hcp/grants/revoke/0.1", args: { grantId } });
        return hand(d);
      }
      default:
        throw new Error(`unknown step kind ${p.kind}`);
    }
  }

  /** The VTA's answer to one of keyring's documents, relayed by the runner: recorded, then read by keyring's own code. */
  override async send(p: SendParams): Promise<SendResult> {
    const out = await super.send(p);
    let doc: Doc | undefined;
    try { const v: unknown = JSON.parse(p.bytes); doc = isObject(v) ? v : undefined; } catch { doc = undefined; }
    const thread = doc === undefined ? undefined : String(doc.threadId);
    const pend = thread === undefined ? undefined : this.pending.get(thread);
    if (doc === undefined || thread === undefined || pend === undefined) return out;
    const isError = doc.type === T.error;
    const payload = isObject(doc.payload) ? doc.payload : {};
    const script = { answers: { [pend.type]: isError ? { refuse: String(payload.code ?? "unknown") } : { result: payload } } };
    try {
      const r = await this.react({ scenario: pend.scenario, vta: this.vta, args: pend.args, script });
      this.readings.set(thread, r.outcome);
      this.log({ thread, task: pend.type, answer: isError ? `error ${String(payload.code)}` : "response", keyringRead: r.outcome });
    } catch (err) {
      this.readings.set(thread, { ok: false, kind: "error", code: `host: ${(err as Error).message}` });
      this.log({ thread, task: pend.type, hostError: (err as Error).message });
    }
    return out;
  }

  /** `KR_PAIR_LOG` names a file that gets one JSON line per answer keyring read (for the run's record; nothing asserts it). */
  private log(line: Doc): void {
    const f = process.env.KR_PAIR_LOG;
    if (f !== undefined && f !== "") appendFileSync(f, `${JSON.stringify(line)}\n`);
  }

  /** What keyring read from the answer on this thread, for the run's record. */
  readingOf(thread: string): Doc | undefined { return this.readings.get(thread); }

  override stateOf(thread: string): string {
    const reading = this.readings.get(thread);
    if (reading === undefined) return super.stateOf(thread);
    if (reading.ok === true) return "completed";
    if (typeof reading.refused === "string") return "refused";
    return "aborted";
  }
}

export async function createPairedAdapter(o: { krHost: Adapter; ctl: Ctl; version: string }): Promise<Adapter> {
  return new KeyringPairedManager(o.krHost, o.ctl, o.version);
}
