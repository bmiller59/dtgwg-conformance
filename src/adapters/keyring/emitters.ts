// SPDX-License-Identifier: Apache-2.0
/**
 * Producer-class (emit) flows for the keyring jest host. Each flow drives keyring's own code (openvti-keyring packages/core): the HCP
 * management port, its call sites (revoke, audit read, disclosure summary, new memory, answers directive) and `VtaClient`, which builds and
 * signs every document it sends. The capture session below keeps the signed document and refuses the send, so nothing leaves the process and
 * no answer is awaited. The keyring code is the original; this file supplies the session, the identity, the sample inputs a person would give
 * and the scripted VTA answers.
 *
 * Seam: keyring's HCP code is built on one port, `HcpVtaPort.task(type, payload)` / `supportedTypes()` (hcp/vtaPort.ts). The port used here is
 * keyring's own `hcpVtaPort` over a real `VtaClient` on the capture session, wrapped so that (1) the document is built, signed and captured by the
 * real client, then (2) the scripted VTA answers the call (a refusal unless a flow needs an answer to go on) and (3) `supportedTypes()` returns the
 * discovery answer the flow set, which is how the version ladders (get/revise/withdraw 0.3 else 0.2, import 0.2 else 0.1) are walked.
 * Task-consent decisions are different: `VtaClient.decideConsent` has its own ladder, walked by the capture session refusing `unsupportedVersion`.
 *
 * Class D stand-ins (stated, not hidden): the session, the identity (a fixed Ed25519 key behind a stand-in KMS), the connection store, the
 * scripted VTA answers and the discovery list. The document, its envelope, its proof and its version choice are keyring's.
 */
import { createHash } from "node:crypto";
import { appendFileSync } from "node:fs";

type Doc = Record<string, any>;

export interface EmitCtx {
  /** keyring core package root */
  core: string;
  /** the trust-tasks module root inside core */
  tt: string;
  agent: () => any;
  /** the identity (manager DID) that signs: a did:key the stand-in KMS holds */
  did: string;
  require: (path: string) => any;
  /** keyring core's own @credo-ts/core (the copy its files resolve) */
  credo: any;
}

export const SPEC = "https://trusttasks.org/spec/";
const VTA = "did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK";
const CLIENT = "did:key:z6MkpTHR8VNsBxYAAWHut2Geadd9jSwuBV8xRoAnwWsdvktH";
const GRANT_ID = "urn:uuid:11111111-2222-4333-8444-555555555555";
const ENTRY_ID = "urn:uuid:aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const DIRECTIVE_ID = "urn:uuid:aaaaaaaa-bbbb-4ccc-8ddd-000000000001";
const RULE_ID = "urn:uuid:aaaaaaaa-bbbb-4ccc-8ddd-000000000002";

/** Every HCP type the scripted VTA lists in its newest discovery answer; the `old` list drops the rungs above the older ones. */
export const HCP_NEWEST_LISTED = [
  "export/0.1", "entries/get/0.3", "entries/get/0.2", "entries/revise/0.3", "entries/revise/0.2", "entries/withdraw/0.3", "entries/withdraw/0.2",
  "import/0.2", "import/0.1", "grants/list/0.1", "directives/list/0.1", "directives/set/0.1", "directives/remove/0.1", "rules/list/0.1", "rules/set/0.1",
  "rules/remove/0.1", "entries/hard-delete/0.1", "entries/confirm/0.1", "entries/set-categories/0.1", "entries/restrict-purposes/0.1", "export/initiate/0.1",
  "transfer/get-chunk/0.1", "transfer/end/0.1", "import/initiate/0.1", "transfer/put-chunk/0.1", "import/finalize/0.1", "audit/read/0.1",
  "disclosures/summary/0.1", "entries/create/0.1", "grants/revoke/0.1",
].map((t) => `${SPEC}hcp/${t}`);
export const OLDER_DROPPED = ["entries/get/0.3", "entries/revise/0.3", "entries/withdraw/0.3", "import/0.2"].map((t) => `${SPEC}hcp/${t}`);

const debugFile = process.env.KR_EMIT_DEBUG;
const debug = (where: string, err: unknown) => {
  if (debugFile) appendFileSync(debugFile, `${where}: ${(err as Error)?.stack?.split("\n").slice(0, 4).join(" | ") ?? err}\n`);
};

export interface Flow {
  name: string;
  /** which discovery lists the flow runs under (default: both) */
  lists?: ("newest" | "older")[];
  run: (e: Env) => Promise<unknown>;
}
export interface Env {
  ctx: EmitCtx;
  /** the real management port (keyring's `hcpManagementPort`) over the wrapped port */
  mgmt: any;
  /** the wrapped HCP port */
  port: any;
  client: any;
  docs: Doc[];
  /** the scripted-answer mode of this run */
  chunk: { exportTooLarge: boolean; count: number };
}

const b64url = (b: Uint8Array) => Buffer.from(b).toString("base64url");

/**
 * The capture session and client both the emit flows and the reaction flows use (reactions.ts): a real `VtaClient` (keyring's own builder and signer)
 * on a session that keeps the signed document and then refuses the send. `vta` is the VTA DID the documents are addressed to.
 */
export function makeKit(ctx: EmitCtx, vta: string = VTA) {
  const req = ctx.require;
  const { VtaClient } = req(`${ctx.tt}/module/VtaClient`);
  const { VtiRefusal } = req(`${ctx.tt}/module/vtiAgent`);
  const refuse = (code = "unsupportedVersion") => new VtiRefusal(code, "capture: not served");

  /** The session: keeps the signed document, then refuses the send (nothing is delivered, no answer is awaited). */
  function makeSession(docs: Doc[], answer?: (body: Doc, attempt: number) => never) {
    return {
      isOpen: true,
      sendTo: async (_to: string, msg: { body: Doc }) => {
        docs.push(JSON.parse(JSON.stringify(msg.body)));
        if (answer !== undefined) answer(msg.body, docs.length - 1);
        throw refuse();
      },
      sendTspFrame: async () => {
        throw refuse();
      },
      checkAlive: () => undefined,
    };
  }
  function makeClient(docs: Doc[], answer?: (body: Doc, attempt: number) => never) {
    const client = new VtaClient(ctx.agent(), vta, { getManager: async () => undefined, setManager: async () => undefined }, {});
    client.mediator = { did: "did:web:mediator.example", wsEndpoint: "wss://mediator.example/ws", httpEndpoint: "https://mediator.example" };
    client.session = makeSession(docs, answer);
    client.identity = { did: ctx.did };
    client.carriageByPeer.set(vta, "didcomm");
    client.replyThreading = "threaded";
    return client;
  }
  return { VtaClient, VtiRefusal, refuse, makeSession, makeClient, vta };
}

export function makeEmitter(ctx: EmitCtx) {
  const req = ctx.require;
  const hcpRoot = `${ctx.core}/src/modules/connected-agents/hcp`;
  const { hcpVtaPort } = req(`${hcpRoot}/vtaPort`);
  const { setHcpEnabled } = req(`${hcpRoot}/hcpFlag`);
  const { setAgentConnectEnabled } = req(`${ctx.core}/src/modules/connected-agents/agentConnectFlag`);
  const { hcpManagementPort } = req(`${hcpRoot}/memories/managementPort`);
  const { revokeHcpGrant } = req(`${hcpRoot}/revoke`);
  const { readHcpAudit } = req(`${hcpRoot}/whatItSaw/audit`);
  const { readHcpSummary } = req(`${hcpRoot}/whatItSaw/summary`);
  const { addHcpMemory } = req(`${hcpRoot}/newMemory`);
  const { setHcpAnswers } = req(`${hcpRoot}/answersOn/directive`);
  const sha256 = (b: Uint8Array): Uint8Array => new Uint8Array(createHash("sha256").update(b).digest());

  const { refuse, makeClient } = makeKit(ctx);

  // ---- the scripted VTA: an answer only where a flow needs one to go on; every other task is refused (`malformedRequest`: it is a refusal, not a version problem)
  /** A minimal export document (the shape of the specification's own example, no entries), used as the scripted VTA's export and as the person's import. */
  const SAMPLE_EXPORT = { "@context": ["https://hcp.example/contexts/v2"], type: "ContextExport", schema: "https://hcp.example/spec/export/2.0", subject: { id: "did:web:person.example" }, exportedBy: "https://context.provider.example", exportedAt: "2026-11-25T09:00:02Z", options: { excludeDeleted: true, includeVersions: false, includeAudit: false }, entries: [], directives: [], rules: [] };
  const sampleExport = Buffer.from(JSON.stringify(SAMPLE_EXPORT), "utf8");
  const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
  const multibase = (b: Uint8Array) => `z${ctx.credo.TypedArrayEncoder.toBase58(Uint8Array.from([0x12, 0x20, ...sha256(b)]))}`;
  const descriptor = (bundleId: string, bytes: Buffer) => ({ algorithm: "chunkedTrustTask", bundleId, expectedSha256: hex(sha256(bytes)), expectedSizeBytes: bytes.length, chunks: { chunkSize: 16384, chunkCount: 1, chunkDigests: [multibase(bytes)] } });
  function scripted(type: string, payload: Doc, e: Env): unknown {
    const t = type.slice(SPEC.length);
    if (t === "hcp/export/0.1" && e.chunk.exportTooLarge) throw refuse("hcp/export:tooLarge");
    if (t === "hcp/export/initiate/0.1") return { descriptor: descriptor("aaaaaaaa-bbbb-4ccc-8ddd-0000000000e1", sampleExport) };
    if (t === "hcp/transfer/get-chunk/0.1") return { index: payload.index, data: b64url(sampleExport) };
    if (t === "hcp/transfer/end/0.1") return {};
    if (t === "hcp/import/initiate/0.1") { e.chunk.count = payload.chunks?.chunkCount ?? 1; return { bundleId: "aaaaaaaa-bbbb-4ccc-8ddd-0000000000f1" }; }
    if (t === "hcp/transfer/put-chunk/0.1") return { bundleId: payload.bundleId, index: payload.index, remainingCount: e.chunk.count - 1 - payload.index, stored: true };
    throw refuse("malformedRequest");
  }

  /** keyring's own HcpVtaPort (real VtaClient, signing and capture), wrapped as described in the header. */
  function makeEnv(listed: string[], chunk = { exportTooLarge: false, count: 1 }): Env {
    const docs: Doc[] = [];
    const client = makeClient(docs);
    const real = hcpVtaPort(ctx.agent(), VTA, { withAgentSession: async (_a: unknown, _d: string, use: (c: any) => Promise<unknown>) => use(client) });
    const e: Env = { ctx, mgmt: undefined, port: undefined, client, docs, chunk };
    e.port = {
      task: async (type: string, payload: Doc) => {
        try {
          await real.task(type, payload); // builds, signs and captures; the capture session then refuses
        } catch (err) {
          debug(`captured ${type}`, err);
        }
        return scripted(type, payload, e);
      },
      supportedTypes: async () => listed,
    };
    e.mgmt = hcpManagementPort({ port: e.port });
    return e;
  }

  const swallow = async (p: Promise<unknown> | unknown) => {
    try {
      await p;
    } catch (err) {
      debug("swallowed", err);
    }
  };

  const flows: Flow[] = [];
  const flow = (name: string, run: (e: Env) => Promise<unknown>, lists?: Flow["lists"]) => flows.push({ name, run, ...(lists === undefined ? {} : { lists }) });
  // ---- the management port (hcp/memories/managementPort.ts)
  flow("mgmt-list-export", (e) => e.mgmt.list());
  flow("mgmt-get", (e) => e.mgmt.get(ENTRY_ID));
  flow("mgmt-revise", (e) => e.mgmt.revise(ENTRY_ID, 1, { text: "Sample", language: "en" }, "Sample reason"));
  flow("mgmt-withdraw", (e) => e.mgmt.withdraw(ENTRY_ID));
  flow("mgmt-list-grants", (e) => e.mgmt.listGrants());
  flow("mgmt-list-directives", (e) => e.mgmt.listDirectives());
  flow("mgmt-set-directive", (e) => e.mgmt.setDirective({ action: "https://registry.trustoverip.org/dtg/directive-action/answerOthers/1", effect: "permit", text: "Sample" }));
  flow("mgmt-remove-directive", (e) => e.mgmt.removeDirective(DIRECTIVE_ID));
  flow("mgmt-list-rules", (e) => e.mgmt.listRules());
  flow("mgmt-set-rule", (e) => e.mgmt.setRule({ operators: [CLIENT] }));
  flow("mgmt-remove-rule", (e) => e.mgmt.removeRule(RULE_ID));
  flow("mgmt-hard-delete", (e) => e.mgmt.hardDelete(ENTRY_ID));
  flow("mgmt-confirm", (e) => e.mgmt.confirmEntry(ENTRY_ID, "confirmed", 1));
  flow("mgmt-set-categories", (e) => e.mgmt.setEntryCategories(ENTRY_ID, ["general_preferences"], 1));
  flow("mgmt-restrict-purposes", (e) => e.mgmt.restrictEntryPurposes(ENTRY_ID, ["https://registry.trustoverip.org/dtg/purpose/task-execution/1"], 1));
  flow("mgmt-export-single", (e) => e.mgmt.exportContext({ excludeDeleted: true }));
  flow("mgmt-export-chunked", async (e) => { e.chunk.exportTooLarge = true; await e.mgmt.exportContext({}); });
  flow("mgmt-import-single", (e) => e.mgmt.importContext(SAMPLE_EXPORT, { dryRun: true }));
  flow("mgmt-import-chunked", (e) => e.mgmt.importContext({ ...SAMPLE_EXPORT, padding: "x".repeat(HCP_IMPORT_SINGLE_MAX + 10) }, { dryRun: true }));
  // ---- the call sites that do not go through the management port
  flow("revoke-grant", async (e) => {
    const record = { id: CLIENT, name: "Sample agent", grantId: GRANT_ID, threadId: "thread-1" };
    const store = { get: async () => ({ ...record }), update: async () => ({ ...record }), heldFor: async () => [] };
    await revokeHcpGrant({ port: e.port, store, clock: () => new Date("2026-11-12T10:00:00Z") }, CLIENT);
  });
  flow("audit-read", (e) => readHcpAudit(e.port, { client: CLIENT, limit: 50, eventType: "context.read", from: "2026-11-01T00:00:00Z" }));
  flow("disclosure-summary", (e) => readHcpSummary(e.port, CLIENT));
  flow("new-memory", (e) => addHcpMemory({ port: e.port, session: { getState: () => ({ managerDid: ctx.did }) } }, { text: "I prefer window seats.", language: "en", now: new Date("2026-11-12T10:00:00Z") }));
  flow("answers-directive", (e) => setHcpAnswers(e.port, { operatorId: CLIENT, on: true, language: "en" }));
  // ---- the approve flow: VtaClient.decideConsent has its own ladder (0.2 first), walked by the capture session refusing every rung
  flow("consent-decision", async (e) => {
    await swallow(e.client.decideConsent({ challenge: "sample-challenge-0123456789", payloadDigest: "uEiBw9fNwLHJcQmaa0a_rH6YC3iKj7e0m8tBRFtLfS1x9KA" }, "approve"));
  }, ["newest"]);
  const HCP_IMPORT_SINGLE_MAX = 262144;

  // ---- runner
  const byType = new Map<string, Doc[]>();
  const report: Record<string, string[]> = {};
  let done = false;
  async function discover(): Promise<void> {
    if (done) return;
    done = true;
    setAgentConnectEnabled(true);
    setHcpEnabled(true);
    for (const list of ["newest", "older"] as const) {
      const listed = list === "newest" ? HCP_NEWEST_LISTED : HCP_NEWEST_LISTED.filter((t) => !OLDER_DROPPED.includes(t));
      for (const f of flows) {
        if (f.lists !== undefined && !f.lists.includes(list)) continue;
        const e = makeEnv(listed);
        await swallow(f.run(e));
        const types = [...new Set(e.docs.map((d) => String(d.type)))];
        report[`${f.name} (${list})`] = types;
        for (const d of e.docs) byType.set(String(d.type), [...(byType.get(String(d.type)) ?? []), d]);
      }
    }
  }
  return {
    types: async () => (await discover(), [...byType.keys()].sort()),
    emit: async (type: string): Promise<{ docs: Doc[] }> => {
      await discover();
      const docs = byType.get(type);
      if (docs === undefined || docs.length === 0) throw new Error(`keyring emits no ${type}`);
      return { docs: docs.slice(0, 1) };
    },
    report: () => report,
  };
}
