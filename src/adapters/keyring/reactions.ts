// SPDX-License-Identifier: Apache-2.0
/**
 * Reaction flows for the keyring jest host: how keyring's own code reads what a VTA answers. Every flow runs keyring's code (the HCP call outcome
 * `callHcp`, the management port, the revoke call site, the reconcile) over the one seam it is built on, `HcpVtaPort.task(type, payload)` and
 * `supportedTypes()` (hcp/vtaPort.ts). The port here is keyring's own `hcpVtaPort` over a real `VtaClient` on the capture session, wrapped so that
 *   1. the document is built, signed and captured by the real client (so what keyring would have sent is recorded, and a call keyring never makes
 *      is recorded as not sent), and then
 *   2. the scripted VTA answers at the seam: a result, a refusal with a code, an unreachable VTA or a VTA that took the task and gave no answer.
 * The answers are the vector's, never keyring's. The refusal, unreachable and no-answer shapes are the ones keyring's `callHcp` reads
 * (`VtiRefusal` with a `code`; any other thrown error; `VtaNoAnswer`).
 *
 * `runReaction` returns plain data: `{ scenario, outcome, sent }`. `sent` lists the Type URIs (without the spec prefix) keyring sent, in order, and
 * `docs` the signed documents it built (used by the paired row, which carries the real documents; the reaction vectors do not assert them).
 */
import { HCP_NEWEST_LISTED, OLDER_DROPPED, SPEC, makeKit } from "./emitters.ts";
import type { EmitCtx } from "./emitters.ts";

type Doc = Record<string, any>;

/** What the scripted VTA does with one task. */
export type Answer = { result: unknown } | { refuse: string } | { unreachable: true } | { noAnswer: true };
export interface Script {
  /** the discovery answer: a named list, `none` (lists nothing), `unreadable` (the discovery call itself fails), or the listed types as `hcp/...` suffixes */
  discovery?: "newest" | "older" | "none" | "unreadable" | string[];
  /** answers by Type URI suffix (`hcp/grants/revoke/0.1`); a task with no entry gets `otherwise` */
  answers?: Record<string, Answer>;
  otherwise?: Answer;
}
export interface ReactionRequest { scenario: string; args?: Record<string, any>; script?: Script; vta?: string }
export interface ReactionResult { scenario: string; outcome: Record<string, unknown>; sent: string[]; docs: Doc[] }

export const SCENARIOS = ["call", "revoke", "reconcile", "mgmt", "approve", "pair-list", "pair-revoke", "pair-decide"] as const;
const CLIENT = "did:key:z6MkpTHR8VNsBxYAAWHut2Geadd9jSwuBV8xRoAnwWsdvktH";
const GRANT_ID = "urn:uuid:11111111-2222-4333-8444-555555555555";
const ENTRY_ID = "urn:uuid:aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const NOW = new Date("2026-11-12T10:00:00Z");
const LINK_UUID = "7c2a9e41-5b3d-4f6a-8e1c-0a9b8d7c6e51";
const LINK_THREAD = `urn:uuid:${LINK_UUID}`;
const OTHER_THREAD = "urn:uuid:0f8c1d2e-3a4b-4c5d-8e6f-7a8b9c0d1e2f";
const MIN_EXPORT = { "@context": ["https://hcp.example/contexts/v2"], type: "ContextExport", schema: "https://hcp.example/spec/export/2.0", subject: { id: "did:web:person.example" }, exportedBy: "https://context.provider.example", exportedAt: "2026-11-25T09:00:02Z", options: { excludeDeleted: true, includeVersions: false, includeAudit: false }, entries: [], directives: [], rules: [] };

/** What a vector says about the consent request the scripted VTA sends the approver (the effects of VTI hcp.md 5.1, built here, never by keyring). */
export interface ConsentSpec {
  categories?: { category: string; description: string; actions: string[] }[];
  purposes?: { purpose: string; description: string }[];
  maxUseSeconds?: number;
  persistence?: string;
  /** seconds from the request to the grant's expiry (default 4 hours) */
  expiresInSec?: number;
  followsDirectives?: boolean;
  clientName?: string;
  operator?: { id: string; name: string };
  /** effects of a kind the approver does not know, each a summary the person must still be shown */
  extra?: { kind: string; summary: string }[];
  /** the request answers another thread than the scanned link's */
  otherThread?: boolean;
}

export function makeReactor(ctx: EmitCtx) {
  const req = ctx.require;
  const hcpRoot = `${ctx.core}/src/modules/connected-agents/hcp`;
  const { hcpVtaPort, callHcp } = req(`${hcpRoot}/vtaPort`);
  const { setHcpEnabled } = req(`${hcpRoot}/hcpFlag`);
  const { setAgentConnectEnabled } = req(`${ctx.core}/src/modules/connected-agents/agentConnectFlag`);
  const { hcpManagementPort } = req(`${hcpRoot}/memories/managementPort`);
  const { revokeHcpGrant } = req(`${hcpRoot}/revoke`);
  const { reconcileHcpApprovals } = req(`${hcpRoot}/reconcile`);

  function portFor(script: Script, vta: string) {
    const kit = makeKit(ctx, vta);
    const docs: Doc[] = [];
    const sent: string[] = [];
    const client = kit.makeClient(docs);
    const real = hcpVtaPort(ctx.agent(), vta, { withAgentSession: async (_a: unknown, _d: string, use: (c: any) => Promise<unknown>) => use(client) });
    const listed = (): string[] | undefined => {
      const d = script.discovery ?? "newest";
      if (d === "unreadable") return undefined;
      if (d === "none") return [];
      if (d === "newest") return HCP_NEWEST_LISTED;
      if (d === "older") return HCP_NEWEST_LISTED.filter((t) => !OLDER_DROPPED.includes(t));
      return d.map((s) => `${SPEC}${s}`);
    };
    const port = {
      task: async (type: string, payload: Doc) => {
        try {
          await real.task(type, payload); // builds, signs and captures; the capture session then refuses
        } catch {
          /* the capture refusal */
        }
        sent.push(type.slice(SPEC.length));
        const a: Answer = script.answers?.[type.slice(SPEC.length)] ?? script.otherwise ?? { refuse: "malformedRequest" };
        if ("result" in a) return a.result;
        if ("refuse" in a) throw new kit.VtiRefusal(a.refuse, "scripted VTA refusal");
        if ("noAnswer" in a) throw Object.assign(new Error("scripted: the VTA took the task and gave no answer"), { name: "VtaNoAnswer" });
        throw new Error("scripted: the VTA is unreachable");
      },
      supportedTypes: async () => {
        const l = listed();
        if (l === undefined) throw new Error("scripted: discovery could not be read");
        return l;
      },
    };
    return { port, docs, sent };
  }

  const refusedOrOk = (r: any): Record<string, unknown> => {
    if (r.ok === true) return { ok: true };
    if (r.kind !== undefined) return { ok: false, kind: r.kind, ...(r.code !== undefined ? { code: r.code } : {}) };
    return Object.fromEntries(Object.entries(r).filter(([k]) => ["ok", "refused", "unreachable", "noAnswer", "missing", "off"].includes(k)));
  };

  const { createHcpApproveFlow } = req(`${hcpRoot}/approveFlow`);
  const { hcpMatchNumber } = req(`${hcpRoot}/matchNumber`);

  /** keyring's approve flow (approveFlow.ts) over a fake approval source holding one consent request the vector describes; the person's acts are scripted. */
  async function runApprove(a: Record<string, any>): Promise<Record<string, unknown>> {
    const c: ConsentSpec = a.consent ?? {};
    const expiresAt = new Date(NOW.getTime() + (c.expiresInSec ?? 4 * 3600) * 1000).toISOString().replace(".000Z", "Z");
    const effects: any[] = [
      { kind: "hcpClient", summary: `Run by ${c.operator?.name ?? "Example Labs"}.`, detail: { clientId: CLIENT, name: c.clientName ?? "hcp-cli", operator: c.operator ?? { id: "did:web:labs.example", name: "Example Labs" } } },
      ...(c.categories ?? [{ category: "general_preferences", description: "General preferences", actions: ["read"] }]).map((x) => ({ kind: "hcpCategory", summary: `It can ${x.actions.join(" and ")} your ${x.description}.`, detail: x })),
      ...(c.purposes ?? [{ purpose: "https://registry.trustoverip.org/dtg/purpose/personalisation/1", description: "tailor its answers" }]).map((x) => ({ kind: "hcpPurpose", summary: `To ${x.description}.`, detail: x })),
      ...(c.maxUseSeconds === undefined ? [] : [{ kind: "hcpUseUntil", summary: `It can keep what it reads for up to ${c.maxUseSeconds} seconds after reading it.`, detail: { maxUseSeconds: c.maxUseSeconds } }]),
      { kind: "hcpGrantTerm", summary: `${c.persistence ?? "temporary"} until ${expiresAt}.`, detail: { persistence: c.persistence ?? "temporary", expiresAt } },
      ...(c.followsDirectives === undefined ? [] : [{ kind: "hcpDirectives", summary: c.followsDirectives ? "It follows the instructions you give it about answering." : "It does not follow the instructions you give it about answering.", detail: { followsDirectives: c.followsDirectives } }]),
      ...(c.extra ?? []).map((x) => ({ kind: x.kind, summary: x.summary })),
    ];
    const approval: any = {
      id: "consent-1", receivedAt: NOW.toISOString(), status: "pending", challenge: "challenge-1", taskType: `${SPEC}hcp/grants/request/0.1`, payloadDigest: "digest-1", requester: CLIENT,
      approverSet: "owner", minApprovals: 1, expiresAt: new Date(NOW.getTime() + 5 * 60 * 1000).toISOString(), effects, parentThreadId: c.otherThread === true ? OTHER_THREAD : LINK_THREAD,
    };
    const decisions: { decision: string; reason?: string }[] = [];
    let before = 0;
    let after = 0;
    const source = {
      list: () => [approval],
      subscribe: () => () => undefined,
      decide: async (_id: string, decision: "approve" | "deny", reason?: string) => {
        decisions.push({ decision, ...(reason === undefined ? {} : { reason }) });
        approval.status = decision === "approve" ? "approved" : "denied";
      },
    };
    const flow = createHcpApproveFlow({
      source, lockout: { state: async () => ({ locked: false, minutesLeft: 0 }), recordWrongNumber: async () => undefined }, clock: () => NOW,
      beforeApprove: async () => { before++; }, onApproved: async () => { after++; }, setTimer: () => () => undefined,
    });
    const link = { clientVid: CLIENT, uuid: LINK_UUID, threadId: LINK_THREAD };
    let st = await flow.start({ name: "Sample agent", link });
    const typed = a.typed ?? "right";
    if (st.state === "numberEntry" && typed !== "none") st = await flow.typeNumber(typed === "wrong" ? "0000" === hcpMatchNumber(LINK_THREAD, CLIENT) ? "0001" : "0000" : hcpMatchNumber(LINK_THREAD, CLIENT));
    let shown: Record<string, unknown> | null = null;
    if (st.state === "approve") {
      const v = st.view;
      const kind = (k: string) => (v.details as any[]).filter((d) => d.kind === k).map((d) => d.detail);
      shown = {
        categories: kind("category").map((d: any) => ({ category: d.category, actions: d.actions })),
        purposes: kind("purpose").map((d: any) => d.purpose),
        maxUseSeconds: v.maxUseSeconds ?? null,
        persistence: v.persistence,
        expiresAt: v.expiresAt,
        client: { name: v.readable.client.name, operator: v.operator },
        followsDirectives: kind("directives")[0]?.followsDirectives ?? null,
        notSignInLine: v.notSignIn?.key === "ApproveNotSignIn",
        extraRowsShown: (c.extra ?? []).every((x) => (v.rows as string[]).includes(x.summary)),
        rowCount: (v.rows as string[]).length,
      };
    }
    const act = a.act ?? "approve";
    if (st.state === "approve" && act === "approve") st = await flow.approve();
    else if ((st.state === "approve" || st.state === "numberEntry") && act === "cancel") st = await flow.cancel();
    return { state: st.state, ...(st.state === "failed" ? { failure: st.message.key } : {}), shown, decisions, recordedBeforeApprove: before, recorded: after };
  }

  async function run(r: ReactionRequest): Promise<ReactionResult> {
    setAgentConnectEnabled(true);
    setHcpEnabled(true);
    const script = r.script ?? {};
    const a = r.args ?? {};
    const { port, docs, sent } = portFor(script, r.vta ?? "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK");
    let outcome: Record<string, unknown>;
    switch (r.scenario) {
      case "call": {
        const o = await callHcp(port, `${SPEC}${String(a.type)}`, a.payload ?? {});
        outcome = refusedOrOk(o);
        break;
      }
      case "revoke": {
        const record = { id: CLIENT, name: "Sample agent", grantId: a.grantId ?? GRANT_ID, threadId: "thread-1" };
        const store = { get: async () => ({ ...record }), update: async () => ({ ...record }), heldFor: async () => [] };
        outcome = refusedOrOk(await revokeHcpGrant({ port, store, clock: () => NOW }, CLIENT));
        break;
      }
      case "reconcile": {
        const flight = {
          id: CLIENT, name: "Sample agent", grantId: a.grantId ?? GRANT_ID, ...(a.seenIssued === true ? { grantIssuedAt: "2026-11-12T09:30:00Z" } : {}),
          threadId: "thread-1", approvalId: "approval-1", approvalExpiresAt: "2026-11-12T09:50:00Z", expiresAt: "2026-11-12T11:00:00Z", startedAt: "2026-11-12T09:40:00Z",
        };
        let removed = false;
        const store = {
          listInFlight: async () => [flight], get: async () => undefined, complete: async () => undefined, removeInFlight: async () => { removed = true; },
          listRetiring: async () => [], removeRetiring: async () => undefined, removeRetiringIfCurrent: async () => false, heldFor: async () => [], rememberGrant: async () => false,
        };
        const source = { list: () => [{ id: "approval-1", status: a.approval ?? "denied" }] };
        const results = await reconcileHcpApprovals({ store, source, port, clock: () => NOW });
        const first = results[0] ?? {};
        outcome = { outcome: first.outcome ?? "none", ...(first.refused !== undefined ? { refused: first.refused } : {}), ...(first.unreachable === true ? { unreachable: true } : {}), recordRemoved: removed };
        break;
      }
      case "mgmt": {
        const mgmt = hcpManagementPort({ port });
        const m = String(a.method);
        const call: Record<string, () => Promise<any>> = {
          get: () => mgmt.get(ENTRY_ID),
          revise: () => mgmt.revise(ENTRY_ID, 1, { text: "Sample", language: "en" }, "Sample reason"),
          withdraw: () => mgmt.withdraw(ENTRY_ID),
          listGrants: () => mgmt.listGrants(),
          listDirectives: () => mgmt.listDirectives(),
          list: () => mgmt.list(),
          import: () => mgmt.importContext(a.exported ?? MIN_EXPORT, { dryRun: true }),
          importWithToken: () => mgmt.importContext({ ...MIN_EXPORT, accessToken: "scripted-token-value" }, { dryRun: true }),
        };
        if (call[m] === undefined) throw new Error(`reaction mgmt: no method ${m}`);
        const res = await call[m]!();
        outcome = refusedOrOk(res);
        if (res.ok === true && m === "listDirectives") {
          const ds: any[] = res.value;
          outcome = { ok: true, count: ds.length, first: ds[0] === undefined ? null : { action: ds[0].action, effect: ds[0].effect, text: ds[0].text } };
        }
        break;
      }
      case "approve": {
        outcome = await runApprove(a);
        break;
      }
      // The paired row (docs/41 section 5): the documents keyring builds are carried to a real VTA by the runner; the answer it gets back is scripted
      // here as `result` or `refuse`, so keyring's own reading of the real answer is what the outcome reports.
      case "pair-list": {
        const res = await hcpManagementPort({ port }).listGrants();
        outcome = { ...refusedOrOk(res), ...(res.ok === true ? { count: res.value.grants.length, statuses: res.value.grants.map((g: any) => g.status) } : {}) };
        break;
      }
      case "pair-revoke": {
        const record = { id: CLIENT, name: "Sample agent", grantId: a.grantId, threadId: "thread-1" };
        const store = { get: async () => ({ ...record }), update: async () => ({ ...record }), heldFor: async () => [] };
        outcome = refusedOrOk(await revokeHcpGrant({ port, store, clock: () => NOW }, CLIENT));
        break;
      }
      case "pair-decide": {
        const client = makeKit(ctx, r.vta ?? "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK").makeClient(docs);
        try {
          await client.decideConsent({ challenge: a.challenge, payloadDigest: a.payloadDigest }, a.decision === "deny" ? "deny" : "approve");
        } catch {
          /* the capture session refuses every rung of keyring's own version ladder; the signed documents are what is kept */
        }
        outcome = { built: docs.length };
        break;
      }
      default:
        throw new Error(`unknown reaction scenario ${r.scenario}`);
    }
    return { scenario: r.scenario, outcome, sent, docs };
  }
  return { run };
}
