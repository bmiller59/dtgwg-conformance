// SPDX-License-Identifier: Apache-2.0
// Authoring source of the HCP ceremony family FC-HCP (docs/40): a Context Client (an agent, `C`, over TSP), the person's Management Client (slot `K`, over
// DIDComm) and an HCP provider (`P`, VTI's VTA). Imported by scripts/generate-ceremony-scenarios.ts, which writes vectors/ceremony-scenarios/fc-hcp.json.
// Each step cites the Trust Tasks specification of the document it sends (the vendored HCP specifications, dtgwg-trust-tasks-tf at the pin). The choreography
// around the tasks (the order, the person's approval through task-consent) is the suite's proposal (channel `proposed`); it mirrors the task force's demo
// (examples/hcp-demo-ts/SCENARIO.md steps 2 to 6). The result of a run is evidence of kind complete-ceremony, never a conformance count.
import type { Scenario, ScenarioFile, ScenarioStep } from "../src/ceremony/scenario.ts";
import { SCENARIO_FORMAT } from "../src/ceremony/scenario.ts";
import { src } from "./ceremony-pairs.ts";
import { hcpSource } from "../src/hcp/source.ts";
import { HCP_CEREMONY_WATCH } from "../src/adapters/reference/hcp-provider.ts";

const S = "https://trusttasks.org/spec/";
const GL = `${S}hcp/grants/list/0.1`;
const GR = `${S}hcp/grants/request/0.1`, EQ = `${S}hcp/entries/query/0.1`, EC = `${S}hcp/entries/create/0.1`, RV = `${S}hcp/grants/revoke/0.1`, RN = `${S}hcp/grants/revoked/0.1`;
const NEXT = `${S}trust-task-next-step/0.1`, ERR = `${S}trust-task-error/0.6`, CREQ = `${S}task-consent/request/0.1`;
const G = "TF specs/hcp/grants/request/0.1/spec.md", Q = "TF specs/hcp/entries/query/0.1/spec.md", R = "TF specs/hcp/grants/revoke/0.1/spec.md", N = "TF specs/hcp/grants/revoked/0.1/spec.md";
const PROFILE = "ceremony-scenarios";
const sGrant = hcpSource("hcp/grants/request", "0.1", PROFILE), sQuery = hcpSource("hcp/entries/query", "0.1", PROFILE), sCreate = hcpSource("hcp/entries/create", "0.1", PROFILE), sRevoke = hcpSource("hcp/grants/revoke", "0.1", PROFILE), sNotice = hcpSource("hcp/grants/revoked", "0.1", PROFILE);
const sDecision = src("task-consent/decision", "0.2");
const sList = hcpSource("hcp/grants/list", "0.1", PROFILE);
const step = (s: ScenarioStep): ScenarioStep => s;
/** The citation line naming the mutants of the reference HCP provider (docs/40, src/adapters/reference/hcp-provider.ts) that end the scenario `failed`; test/hcp-oracle.test.ts runs every pair. */
const watched = (id: string): string => `Oracle mutants that end this scenario failed (reference HCP provider, docs/40): ${(HCP_CEREMONY_WATCH[id] ?? []).join(", ")}`;

const REQ = ["optional:initiate", "optional:peer.connect", "optional:observe.received", "optional:observe.ceremony"];
export const base = {
  participants: {
    P: { role: "provider", requires: ["optional:trigger.hcpSetup", GR, EQ, EC, RV] },
    C: { role: "client", requires: REQ },
    K: { role: "manager", requires: REQ },
  },
  carrier: { modes: ["runner-carried" as const] }, deadlineMs: 180000,
};
/** Not spec text: how VTI's provider is told who the Management Client is and how the person decides. Stated in every scenario that relies on it. */
export const VTI_NOTE = "Not spec text, VTI mechanisms the choreography relies on (class D, hcp.md of VTI): the person's decision is a task-consent/request pushed to the Management Client and a task-consent/decision 0.2 back; the Management Client is the configured `[hcp] management_client` key (trigger hcp.configure), not a management access token; the Management Client's entries/create is tokenless";

export const setup = [
  step({ id: "connect", do: { connect: "all" } }),
  step({ id: "configure", do: { decide: { by: "P", action: "hcp.configure", args: { managementClient: "$K", contextSources: true } } } }),
];
export const request = step({ id: "request", source: sGrant, do: { initiate: { by: "C", to: "P", kind: "grants-request", capture: "g" } },
  expect: [{ at: "C", thread: "g", received: { type: NEXT, count: 1 } }, { at: "C", thread: "g", ceremony: "held" }] });
export const approve = (decision: "approve" | "deny"): ScenarioStep => step({ id: decision, source: sDecision, do: { initiate: { by: "K", to: "P", kind: "consent-decision", thread: "g", args: { decision } } },
  expect: [{ at: "K", thread: "g", received: { type: CREQ, count: 1 } }] });
export const resubmit = step({ id: "resubmit", source: sGrant, do: { initiate: { by: "C", to: "P", kind: "grants-request", thread: "g" } },
  expect: [{ at: "C", thread: "g", received: { type: `${GR}#response`, count: 1 } }, { at: "C", thread: "g", ceremony: "completed" }] });
export const granted = [...setup, request, approve("approve"), resubmit];
export const createEntry = step({ id: "create-entry", source: sCreate, do: { initiate: { by: "K", to: "P", kind: "entries-create", capture: "e", args: { value: "Prefers a window seat" } } },
  expect: [{ at: "K", thread: "e", received: { type: `${EC}#response`, count: 1 } }] });
export const revoke = step({ id: "revoke", source: sRevoke, do: { initiate: { by: "K", to: "P", kind: "grants-revoke", capture: "r", args: { grantId: { $received: { at: "C", type: `${GR}#response`, thread: "g", member: "grant.grantId" } } } } },
  expect: [{ at: "K", thread: "r", received: { type: `${RV}#response`, count: 1 } }, { at: "K", thread: "r", ceremony: "completed" }] });
export const queryEntries = step({ id: "query", source: sQuery, do: { initiate: { by: "C", to: "P", kind: "entries-query", capture: "q" } },
  expect: [{ at: "C", thread: "q", received: { type: `${EQ}#response`, count: 1 } }] });
export const reads = (...r: string[]) => ({ reads: r });

const sc001: Scenario = {
  id: "FC-HCP-001", title: "a Context Client's grant request is held for the person; after the Management Client approves it, the resubmission on the same thread gets the grant and an access token",
  spec: [`${G}:190-203 (a request awaiting the person is held and answered with trust-task-next-step, resubmit; the resubmission on the thread gets the outcome)`, `${G}:240-247 (the response carries the grant and the access token)`, VTI_NOTE, watched("FC-HCP-001")],
  source: sGrant, ...base, ...reads("C"),
  steps: granted, allowedTerminals: ["completed"],
  completion: { thread: "g", assert: [{ at: "C", thread: "g", ceremony: "completed" }, { at: "C", thread: "g", received: { type: `${GR}#response`, count: 1 } }] },
};
const sc002: Scenario = {
  id: "FC-HCP-002", title: "under the grant's token the Context Client queries the person's entries and gets an entries response (the Management Client wrote one entry first)",
  spec: [`${Q}:182-191 (the request carries the access token; the proof binds the sender)`, `${Q}:221-233 (the response discloses the matching entries under the grant)`, VTI_NOTE, watched("FC-HCP-002")],
  source: sQuery, ...base, ...reads("C"),
  steps: [...granted, createEntry, queryEntries],
  allowedTerminals: ["completed"],
  completion: { thread: "q", assert: [{ at: "C", thread: "q", ceremony: "completed" }, { at: "C", thread: "q", received: { type: ERR, count: 0 } }] },
};
const sc003: Scenario = {
  id: "FC-HCP-003", title: "the Management Client revokes the grant: the provider answers the revocation",
  spec: [`${R}:89-95 (the Management Client ends a grant of the person's; the proof establishes who sent it)`, `${R}:151-168 (the response to a revocation)`, VTI_NOTE, watched("FC-HCP-003")],
  source: sRevoke, ...base, ...reads("K"),
  steps: [...granted, revoke], allowedTerminals: ["completed"],
  completion: { thread: "r", assert: [{ at: "K", thread: "r", ceremony: "completed" }, { at: "K", thread: "r", received: { type: ERR, count: 0 } }] },
};
const sc004: Scenario = {
  id: "FC-HCP-004", title: "after the grant is revoked, the Context Client's query under the old token is refused with hcp:invalidToken",
  spec: [`${Q}:300-319 (a query under a revoked grant is refused with hcp:invalidToken, retryable false; pending HCP confirmation, question 2)`, `${Q}:320-336 (the error mapping)`, VTI_NOTE, watched("FC-HCP-004")],
  source: sQuery, ...base, ...reads("C"),
  steps: [...granted, revoke, step({ id: "query-after-revoke", source: sQuery, do: { initiate: { by: "C", to: "P", kind: "entries-query", capture: "q" } },
    expect: [{ at: "C", thread: "q", received: { type: ERR, code: "hcp:invalidToken", count: 1 } }] })],
  allowedTerminals: ["refused"],
  completion: { thread: "q", assert: [{ at: "C", thread: "q", ceremony: "refused" }] },
};
const sc005: Scenario = {
  id: "FC-HCP-005", title: "the revocation reaches the Context Client as an hcp/grants/revoked notice on its own carrier and the client acknowledges it; the acknowledgement is not answered",
  spec: [`${N}:124-153 (the provider sends the notice to the client: noticeId, grantId, revokedAt)`, `${N}:211-230 (the client acknowledges with the response; the acknowledgement carries nothing)`, `${N}:78-84 (the client needs no authority of its own to acknowledge)`, `${N}:248 and ${R}:190 (the notice is owed only if the client holds entries disclosed under the grant, so the scenario writes one and queries it before the revocation; the client's endpoint is its VID))`, VTI_NOTE, watched("FC-HCP-005")],
  source: sNotice, ...base, ...reads("C"),
  steps: [...granted, createEntry, queryEntries, revoke, step({ id: "acknowledge", source: sNotice, do: { initiate: { by: "C", to: "P", kind: "revoked-ack", capture: "n" } },
    expect: [{ at: "C", thread: "n", received: { type: RN, count: 1 } }] })],
  allowedTerminals: ["completed"],
  completion: { thread: "n", assert: [{ at: "C", thread: "n", ceremony: "completed" }] },
};
const sc006: Scenario = {
  id: "FC-HCP-006", title: "the person declines: the resubmission on the thread is refused with permissionDenied and no grant is issued",
  spec: [`${G}:304-318 (the person declined, the hold expired or a later resubmission on an ended thread: permissionDenied)`, `${G}:190-203 (a held request is resubmitted on its thread)`, VTI_NOTE, watched("FC-HCP-006")],
  source: sGrant, ...base, ...reads("C"),
  steps: [...setup, request, approve("deny"), step({ id: "resubmit-after-decline", source: sGrant, do: { initiate: { by: "C", to: "P", kind: "grants-request", thread: "g" } },
    expect: [{ at: "C", thread: "g", received: { type: ERR, code: "permissionDenied", count: 1 } }] })],
  allowedTerminals: ["refused"],
  completion: { thread: "g", assert: [{ at: "C", thread: "g", ceremony: "refused" }, { at: "C", thread: "g", received: { type: `${GR}#response`, count: 0 } }] },
};

// ---- the paired keyring row (docs/41 section 5): the same choreography, with the Management Client (slot K) being keyring's own code: every document it sends is
// built and signed by keyring and carried by the runner to the in-process VTA. Evidence kind complete-ceremony, "logic over a runner-carried DIDComm relay".
const KEYRING_NOTE = "Not spec text, the paired row (class D): the Management Client's documents are built and signed by tessero-keyring's own code in its jest host and relayed by the runner to the in-process VTA over the host's DIDComm session; keyring has no Credo agent here, so no wire of its own is exercised. The ceremony state of a keyring step is keyring's own reading of the VTA's answer";
const baseK = {
  ...base,
  participants: { ...base.participants, P: { role: "provider", requires: ["optional:trigger.hcpSetup", GR, EQ, EC, RV, GL] }, K: { role: "manager", requires: [...REQ, "optional:initiate.productDocuments"] } },
};
const listGrants = step({ id: "list-grants", source: sList, do: { initiate: { by: "K", to: "P", kind: "grants-list", capture: "l" } },
  expect: [{ at: "K", thread: "l", received: { type: `${GL}#response`, count: 1 } }, { at: "K", thread: "l", ceremony: "completed" }] });
const revokeByKeyring = { ...revoke, id: "revoke" };
const scK1: Scenario = {
  id: "FC-HCP-101", title: "keyring's own code approves the person's consent request for a Context Client's grant: the decision it builds is accepted and the resubmission gets the grant",
  spec: [`${G}:190-203 (a request awaiting the person is held and answered with trust-task-next-step, resubmit; the resubmission on the thread gets the outcome)`, `${G}:240-247 (the response carries the grant and the access token)`, VTI_NOTE, KEYRING_NOTE],
  source: sDecision, ...baseK, ...reads("C"),
  steps: granted, allowedTerminals: ["completed"],
  completion: { thread: "g", assert: [{ at: "C", thread: "g", ceremony: "completed" }, { at: "C", thread: "g", received: { type: `${GR}#response`, count: 1 } }] },
};
const scK2: Scenario = {
  id: "FC-HCP-102", title: "keyring's own code lists the person's grants after approving one: the VTA answers the list and keyring reads the answer as a list",
  spec: ["TF specs/hcp/grants/list/0.1/spec.md:110-116 (the list is the Management Client's: its proof establishes which client sent it)", "TF specs/hcp/grants/list/0.1/spec.md:244 (not authorized is permissionDenied)", VTI_NOTE, KEYRING_NOTE],
  source: sList, ...baseK, ...reads("K"),
  steps: [...granted, listGrants], allowedTerminals: ["completed"],
  completion: { thread: "l", assert: [{ at: "K", thread: "l", ceremony: "completed" }, { at: "K", thread: "l", received: { type: ERR, count: 0 } }] },
};
const scK3: Scenario = {
  id: "FC-HCP-103", title: "keyring's own code revokes the grant: the VTA answers the revocation, keyring reads it as revoked, and the old token is refused with hcp:invalidToken",
  spec: [`${R}:89-95 (the Management Client ends a grant of the person's; the proof establishes who sent it)`, `${R}:151-168 (the response to a revocation)`, `${Q}:300-319 (a query under a revoked grant is refused with hcp:invalidToken, retryable false; pending HCP confirmation, question 2)`, VTI_NOTE, KEYRING_NOTE],
  source: sRevoke, ...baseK, ...reads("C"),
  steps: [...granted, revokeByKeyring, step({ id: "query-after-revoke", source: sQuery, do: { initiate: { by: "C", to: "P", kind: "entries-query", capture: "q" } },
    expect: [{ at: "C", thread: "q", received: { type: ERR, code: "hcp:invalidToken", count: 1 } }] })],
  allowedTerminals: ["refused"],
  completion: { thread: "q", assert: [{ at: "C", thread: "q", ceremony: "refused" }, { at: "K", thread: "r", ceremony: "completed" }] },
};

export const hcpFile: ScenarioFile = {
  format: SCENARIO_FORMAT, group: "FC-HCP", family: "ceremony-scenarios", evidence: "complete-ceremony",
  ceremony: { name: "HCP: grant, query, revoke and notice (Context Client, Management Client, provider)", channel: "proposed", choreography: "docs/40-hcp-ceremonies.md: a Context Client asks for a grant and is held; the person's Management Client approves; the client queries under the token; the Management Client revokes; the old token is refused; the provider notifies the client. Mirrors steps 2 to 6 of examples/hcp-demo-ts/SCENARIO.md (dtgwg-trust-tasks-tf)" },
  scenarios: [sc001, sc002, sc003, sc004, sc005, sc006, scK1, scK2, scK3],
};
