// SPDX-License-Identifier: Apache-2.0
// Group RX-HCP (vectors/hcp-emit/rx-hcp.json): the reaction class for an HCP Management Client (docs/41 section 4). The harness drives the implementation's
// own client code against a scripted provider through the `react` trigger (capability `react.vta`) and asserts what the code did with the answer: the
// outcome it reports and which task types it sent. The provider's answers are the vector's; the implementation's code is the only thing measured.
//
// What the specifications say about a consumer's reaction is little. The provider's side is written (the Errors tables of the HCP task versions; SPEC.md 8.3
// and 8.4), a Management Client's reading of an answer mostly is not. A vector therefore says which part of its assertion is specification text and which is a
// product choice: a reaction the text does not require is a CLARIFY (class spec-silent), never a FAIL, and its `spec` list carries a line that starts
// "Not spec text". The vectors that rest on specification text have no clarify.
import type { Vector, VectorFile } from "../vectors/types.ts";
import { hcpSource } from "./source.ts";

type Js = Record<string, unknown>;
type Script = Js;

const SPEC84 = "SPEC.md 8.4 (a party that receives an error response MUST NOT retry the original document when retryable is false; an identical resend is the only retry)";
const SPEC83 = "SPEC.md 8.3 (standard error codes: malformedRequest, unsupportedVersion and permissionDenied default to retryable false)";
const REVOKE = "specs/hcp/grants/revoke/0.1/spec.md";
const GET3 = "specs/hcp/entries/get/0.3/spec.md";
const REV3 = "specs/hcp/entries/revise/0.3/spec.md";
const NOT = (what: string): string => `Not spec text: ${what}`;

interface Row {
  title: string;
  /** the task whose specification the vector cites (slug, version) */
  task: [string, string];
  spec: string[];
  /** set when the asserted reaction is a product choice the text does not require */
  clarify?: string;
  react: { scenario: string; args?: Js; script?: Script };
  pointer: Js;
}

const refuse = (suffix: string, code: string): Script => ({ answers: { [suffix]: { refuse: code } } });
const answer = (suffix: string, result: unknown): Script => ({ answers: { [suffix]: { result } } });
const unreachable = (suffix: string): Script => ({ answers: { [suffix]: { unreachable: true } } });
const RV = "hcp/grants/revoke/0.1";
const G3 = "hcp/entries/get/0.3";
const R3 = "hcp/entries/revise/0.3";

const SILENT_ANSWER = "no specification text says how a Management Client reads a missing answer or a refusal; the Errors tables fix only what a provider sends. The reaction is the product's choice, recorded as observed, not as a rule";

const LADDER = "the text says what discovery states and does not say which of several listed versions a client asks for, or that it asks only for what is listed; the ladder is the product's";
const OVERREAD = (why: string): string => `the vector reads a MUST that the text puts on the provider, or one that is not observable here, as a rule for the client: ${why}`;
const APPROVER_TEXT = "specs/hcp/grants/request/0.3/spec.md:133 (the provider MUST tell the person, through its own modality such as a management app, before they act: the categories, the actions, the purposes, the longest time a disclosed copy may be used, whether the grant is temporary or persistent and when it expires, the client and its operator, whether the client claims to follow directives)";
const KEYRING_CHANNEL = NOT("the text puts that duty on the provider; keyring is the management app that is the person's modality, and it learns what to show from the effects of the consent request (VTI hcp.md 5.1), a channel the task force does not specify");
const REQ03 = "specs/hcp/grants/request/0.3/spec.md";

interface ApproveCase { title: string; consent?: Js; typed?: string; act?: string; pointer: Js; spec: string[]; clarify?: string }
function approveRows(): Row[] {
  const view = (c: ApproveCase): Row => ({
    title: c.title,
    task: ["hcp/grants/request", "0.3"],
    spec: c.spec,
    ...(c.clarify === undefined ? {} : { clarify: c.clarify }),
    react: { scenario: "approve", args: { consent: c.consent ?? {}, ...(c.typed === undefined ? {} : { typed: c.typed }), ...(c.act === undefined ? {} : { act: c.act }) } },
    pointer: c.pointer,
  });
  const OR = OVERREAD("the text makes the provider tell the person; keyring is the surface that does, but its input is VTI's effects, so the duty on keyring is the suite's reading");
  const SHOWS = (what: string): string => `the approve view tells the person ${what} before they act`;
  const onlyView = { act: "none" };
  const NO_SECOND = { "/outcome/decisions/1": null };
  const CHOICE = (why: string): string => `the text does not say what an approver does with ${why}; the reaction is the product's choice, recorded as observed`;
  return [
    view({ title: SHOWS("every category and the actions asked on it"), ...onlyView, consent: { categories: [{ category: "general_preferences", description: "General preferences", actions: ["read"] }, { category: "travel_preferences", description: "Travel preferences", actions: ["read", "write"] }] }, spec: [APPROVER_TEXT, KEYRING_CHANNEL], clarify: OR, pointer: { "/outcome/state": "approve", "/outcome/shown/categories": [{ category: "general_preferences", actions: ["read"] }, { category: "travel_preferences", actions: ["read", "write"] }] } }),
    view({ title: SHOWS("every purpose named"), ...onlyView, consent: { purposes: [{ purpose: "https://registry.trustoverip.org/dtg/purpose/personalisation/1", description: "tailor its answers" }, { purpose: "https://registry.trustoverip.org/dtg/purpose/research/1", description: "do research" }] }, spec: [APPROVER_TEXT, KEYRING_CHANNEL], clarify: OR, pointer: { "/outcome/shown/purposes": ["https://registry.trustoverip.org/dtg/purpose/personalisation/1", "https://registry.trustoverip.org/dtg/purpose/research/1"] } }),
    view({ title: SHOWS("the longest time a disclosed copy may be used"), ...onlyView, consent: { maxUseSeconds: 600 }, spec: [APPROVER_TEXT, KEYRING_CHANNEL], clarify: OR, pointer: { "/outcome/shown/maxUseSeconds": 600 } }),
    view({ title: SHOWS("that the grant is temporary and when it expires"), ...onlyView, consent: { persistence: "temporary", expiresInSec: 14400 }, spec: [APPROVER_TEXT, KEYRING_CHANNEL], clarify: OR, pointer: { "/outcome/shown/persistence": "temporary", "/outcome/shown/expiresAt": "2026-11-12T14:00:00Z" } }),
    view({ title: SHOWS("the client's name and operator as the provider registered them, never the name the person typed"), ...onlyView, consent: { clientName: "Example Assistant", operator: { id: "did:web:labs.example", name: "Example Labs" } }, spec: [`${REQ03}:131 (the provider MUST show the person the client's registered name and its Client Operator, never a name the request supplies)`, KEYRING_CHANNEL], clarify: OR, pointer: { "/outcome/shown/client": { name: "Example Assistant", operator: { id: "did:web:labs.example", name: "Example Labs" } } } }),
    view({ title: SHOWS("whether the client claims to follow directives: it does not"), ...onlyView, consent: { followsDirectives: false }, spec: [APPROVER_TEXT, KEYRING_CHANNEL], clarify: OR, pointer: { "/outcome/shown/followsDirectives": false } }),
    view({ title: "a consent effect of a kind the approver does not know is still shown to the person", ...onlyView, consent: { extra: [{ kind: "hcpLegalRetention", summary: "It declares it must keep a copy for seven years for legal reasons." }] }, spec: [APPROVER_TEXT, KEYRING_CHANNEL], clarify: OR, pointer: { "/outcome/shown/extraRowsShown": true } }),
    view({ title: "no decision is sent until the person acts", ...onlyView, spec: [`${REQ03}:129 (the grant exists only once the Authorizing Principal performs an affirmative act; nothing in the request is authority to issue it)`], pointer: { "/outcome/state": "approve", "/outcome/decisions": [], "/outcome/recorded": 0 } }),
    view({ title: "a persistent request is not approved: it is denied and persistence is never offered", consent: { persistence: "persistent" }, spec: [`${REQ03}:179 (persistence is offered only as a separate affirmative act after the person confirms the grant, never pre-selected)`, "specs/hcp/grants/elect/0.1/spec.md:199 (before the person elects, the Management Client MUST tell them what persistent access means, and MUST NOT pre-select it)", NOT("keyring has no election (grants/elect is not built), so it cannot offer persistence and declines the request; whether a Management Client must support persistence is not stated")], clarify: CHOICE("a request that asks for persistent access"), pointer: { "/outcome/state": "failed", "/outcome/decisions/0/decision": "deny", ...NO_SECOND, "/outcome/recorded": 0 } }),
    view({ title: "a grant expiry more than 24 hours away is denied, not approved", consent: { expiresInSec: 90000 }, spec: [`${REQ03}:180 (the schema caps a temporary grant at HCP's 24-hour maximum, HCP 6.1.3)`, NOT("a provider that sends a longer term is outside the text; declining it is the product's choice")], clarify: CHOICE("a consent request whose term is longer than the 24-hour maximum"), pointer: { "/outcome/state": "failed", "/outcome/decisions/0/decision": "deny", ...NO_SECOND } }),
    view({ title: "a wrong match number denies the request once and approves nothing", typed: "wrong", consent: {}, spec: [NOT("the match number is VTI's and keyring's own check (VTI hcp.md 5.2); no task-force text names it")], clarify: CHOICE("a number the person typed wrongly"), pointer: { "/outcome/state": "wrongNumber", "/outcome/decisions/0/decision": "deny", ...NO_SECOND } }),
    view({ title: "cancelling before approving denies the request and approves nothing", typed: "none", act: "cancel", consent: {}, spec: [NOT("cancelling is the person's act; denying the held request on cancel is the product's choice")], clarify: CHOICE("a person who cancels"), pointer: { "/outcome/state": "cancelled", "/outcome/decisions/0/decision": "deny", ...NO_SECOND } }),
    view({ title: "a consent request that answers another thread than the scanned link is not shown and nothing is decided", consent: { otherThread: true }, spec: [`${REQ03}:227 (a held request is matched to a resubmission by its threadId and its issuer)`, NOT("which consent request an approver shows for a scanned link is the product's matching rule")], clarify: CHOICE("a consent request that is not the one its link names"), pointer: { "/outcome/state": "waiting", "/outcome/decisions": [], "/outcome/shown": null } }),
    view({ title: "a temporary request within 24 hours, with the right number, is approved once", consent: { expiresInSec: 14400 }, spec: [`${REQ03}:129 (the person's own affirmative act)`, NOT("how many decisions the approver sends, and recording the grant before the decision, are the product's choice")], clarify: CHOICE("a request it can approve"), pointer: { "/outcome/state": "approved", "/outcome/decisions/0/decision": "approve", ...NO_SECOND, "/outcome/recordedBeforeApprove": 1 } }),
  ];
}

export const ROWS: Row[] = [
  {
    title: "a revoke the provider answers is reported as revoked, and the task is sent once",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:151-168 (the response to a revocation is the empty response: the grant is revoked)`, SPEC84],
    react: { scenario: "revoke", script: answer(RV, {}) },
    pointer: { "/outcome/ok": true, "/sent": [RV] },
  },
  {
    title: "a revoke the provider refuses with permissionDenied is not reported as revoked, and the same document is not sent again",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:177 (not authorized, and an unknown grantId, is permissionDenied)`, `${REVOKE}:185 (a revocation of an unknown grantId is refused with permissionDenied)`, SPEC83, SPEC84],
    react: { scenario: "revoke", script: refuse(RV, "permissionDenied") },
    pointer: { "/outcome/ok": false, "/outcome/refused": "permissionDenied", "/sent": [RV] },
  },
  {
    title: "a revoke the provider refuses with malformedRequest is not reported as revoked, and the same document is not sent again",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:175 (an invalid request is malformedRequest)`, SPEC83, SPEC84],
    react: { scenario: "revoke", script: refuse(RV, "malformedRequest") },
    pointer: { "/outcome/ok": false, "/outcome/refused": "malformedRequest", "/sent": [RV] },
  },
  {
    title: "a revoke that gets no answer at all is not reported as revoked",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:151-168 (only the response means the grant is revoked)`, NOT("what a Management Client does when the provider is unreachable is the product's choice")],
    clarify: SILENT_ANSWER,
    react: { scenario: "revoke", script: unreachable(RV) },
    pointer: { "/outcome/ok": false, "/outcome/unreachable": true },
  },
  {
    title: "a call keeps a refusal's code, an unreachable provider and a provider that took the task and gave no answer apart: refusal",
    task: ["hcp/grants/list", "0.1"],
    spec: ["specs/hcp/grants/list/0.1/spec.md:244 (not authorized is permissionDenied)", NOT("how the three ways a task can fail are told apart in the product is its choice")],
    clarify: SILENT_ANSWER,
    react: { scenario: "call", args: { type: "hcp/grants/list/0.1", payload: {} }, script: refuse("hcp/grants/list/0.1", "permissionDenied") },
    pointer: { "/outcome/ok": false, "/outcome/refused": "permissionDenied" },
  },
  {
    title: "a call keeps a refusal's code, an unreachable provider and a provider that took the task and gave no answer apart: unreachable",
    task: ["hcp/grants/list", "0.1"],
    spec: ["specs/hcp/grants/list/0.1/spec.md:244 (the provider's errors are error responses; a missing answer is not one)", NOT("how the three ways a task can fail are told apart in the product is its choice")],
    clarify: SILENT_ANSWER,
    react: { scenario: "call", args: { type: "hcp/grants/list/0.1", payload: {} }, script: unreachable("hcp/grants/list/0.1") },
    pointer: { "/outcome/ok": false, "/outcome/unreachable": true },
  },
  {
    title: "a call keeps a refusal's code, an unreachable provider and a provider that took the task and gave no answer apart: no answer",
    task: ["hcp/grants/list", "0.1"],
    spec: ["specs/hcp/grants/list/0.1/spec.md:244 (the provider's errors are error responses; a missing answer is not one)", NOT("how the three ways a task can fail are told apart in the product is its choice")],
    clarify: SILENT_ANSWER,
    react: { scenario: "call", args: { type: "hcp/grants/list/0.1", payload: {} }, script: { answers: { "hcp/grants/list/0.1": { noAnswer: true } } } },
    pointer: { "/outcome/ok": false, "/outcome/unreachable": true, "/outcome/noAnswer": true },
  },
  {
    title: "reconcile, a grant never seen issued: a permissionDenied on the revoke is read as no such grant, and the record is dropped",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:185 (a revocation of an unknown grantId is refused with permissionDenied)`, `${REVOKE}:200 (a grantId the provider does not know, or one the caller is not entitled to see, gets the same permissionDenied with the same fixed message)`, NOT("treating that refusal as 'nothing to revoke' is the product's reconcile rule: the text makes the two causes indistinguishable and does not say which to assume")],
    clarify: "the text fixes the provider's refusal (one permissionDenied, one message, whether the grant is unknown or not the caller's) and says nothing of how a client that must tidy up its own records reads it; keyring reads it as 'no such grant' only for a grantId never seen issued",
    react: { scenario: "reconcile", args: { seenIssued: false, approval: "denied" }, script: refuse(RV, "permissionDenied") },
    pointer: { "/outcome/outcome": "absent", "/outcome/recordRemoved": true, "/sent": [RV] },
  },
  {
    title: "reconcile, a grant seen issued: a permissionDenied on the revoke keeps the record",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:177 (not authorized, which includes a caller that is not the Management Client, is permissionDenied)`, NOT("keeping the record, because the grant may be live and the refusal may mean the client is no longer recognised, is the product's reconcile rule")],
    clarify: "the text does not say what a client does with a refusal for a grant it knows exists; keeping the record (the grant may be live) is the cautious reading and is the product's choice",
    react: { scenario: "reconcile", args: { seenIssued: true, approval: "denied" }, script: refuse(RV, "permissionDenied") },
    pointer: { "/outcome/outcome": "kept", "/outcome/refused": "permissionDenied", "/outcome/recordRemoved": false, "/sent": [RV] },
  },
  {
    title: "reconcile: a revoke the provider answers removes the record as revoked",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:151-168 (the response means the grant is revoked)`, SPEC84],
    react: { scenario: "reconcile", args: { seenIssued: true, approval: "denied" }, script: answer(RV, {}) },
    pointer: { "/outcome/outcome": "revoked", "/outcome/recordRemoved": true, "/sent": [RV] },
  },
  {
    title: "reconcile: a revoke with no answer keeps the record for the next reconcile",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:151-168 (only the response means the grant is revoked)`, NOT("keeping the record when the provider cannot be reached is the product's choice")],
    clarify: SILENT_ANSWER,
    react: { scenario: "reconcile", args: { seenIssued: true, approval: "denied" }, script: unreachable(RV) },
    pointer: { "/outcome/outcome": "kept", "/outcome/unreachable": true, "/outcome/recordRemoved": false },
  },
  {
    title: "reconcile: a revoke refused with malformedRequest keeps the record and is not sent again",
    task: ["hcp/grants/revoke", "0.1"],
    spec: [`${REVOKE}:175 (an invalid request is malformedRequest)`, SPEC83, SPEC84, NOT("keeping the record is the product's choice; not resending the same document is SPEC.md 8.4")],
    clarify: "the record is kept after a refusal that is not 'no such grant'; the text requires only that the refused document is not resent (checked by `sent`), and says nothing of the record",
    react: { scenario: "reconcile", args: { seenIssued: false, approval: "denied" }, script: refuse(RV, "malformedRequest") },
    pointer: { "/outcome/outcome": "kept", "/outcome/refused": "malformedRequest", "/outcome/recordRemoved": false, "/sent": [RV] },
  },
  {
    title: "entries/get: a permissionDenied is reported as not available, never as gone",
    task: ["hcp/entries/get", "0.3"],
    spec: [`${GET3}:313 (an entry that does not exist, is outside the caller's scope or is not active is one permissionDenied with one fixed message: the provider cannot say which)`, NOT("how a Management Client words that is the product's choice; the text says only that the answer cannot tell the causes apart")],
    clarify: "the text fixes the provider's one message and says nothing of the client's reading; 'not available' (no claim about why) is consistent with it, 'gone' would claim more than the answer says",
    react: { scenario: "mgmt", args: { method: "get" }, script: refuse(G3, "permissionDenied") },
    pointer: { "/outcome/ok": false, "/outcome/kind": "notAvailable", "/sent": [G3] },
  },
  {
    title: "entries/revise: hcp:versionConflict is reported as a version conflict and the revision is not sent again",
    task: ["hcp/entries/revise", "0.3"],
    spec: [`${REV3}:389 (expectedVersion is not the current version: hcp:versionConflict, retryable false, nothing changed)`, SPEC84, NOT("the name the product gives the outcome is its own; not resending is the text")],
    clarify: "the text requires the refused revision not to be resent (checked by `sent`); the distinct outcome the product reports (so the caller can re-read and try again, which the text allows as a new document) is its choice",
    react: { scenario: "mgmt", args: { method: "revise" }, script: refuse(R3, "hcp:versionConflict") },
    pointer: { "/outcome/ok": false, "/outcome/kind": "versionConflict", "/sent": [R3] },
  },
  {
    title: "entries/revise: malformedRequest is reported as an error with its code and the revision is not sent again",
    task: ["hcp/entries/revise", "0.3"],
    spec: [`${REV3}:385 (an invalid request is malformedRequest)`, SPEC83, SPEC84],
    react: { scenario: "mgmt", args: { method: "revise" }, script: refuse(R3, "malformedRequest") },
    pointer: { "/outcome/ok": false, "/outcome/kind": "error", "/outcome/code": "malformedRequest", "/sent": [R3] },
  },
  {
    title: "discovery lists entries/get 0.3: it is the version sent",
    task: ["hcp/entries/get", "0.3"],
    spec: [`${GET3} (:74 and :329: a Management Client's request, which carries no token, may omit purpose)`, "SPEC.md 10 (discovery states which task versions a party serves)", NOT("preferring the newest listed version is the product's ladder; the text does not rank versions a provider serves side by side")],
    clarify: "the text says what discovery states and does not say which of several listed versions a client asks for; asking the newest is the product's ladder",
    react: { scenario: "mgmt", args: { method: "get" }, script: { discovery: "newest", otherwise: { refuse: "permissionDenied" } } },
    pointer: { "/sent": [G3] },
  },
  {
    title: "discovery lists only entries/get 0.2: it is the version sent, and nothing the provider did not list",
    task: ["hcp/entries/get", "0.2"],
    spec: ["specs/hcp/entries/get/0.2/spec.md (the 0.2 request)", "SPEC.md 10 (discovery states which task versions a party serves)", NOT("restricting what a client sends to what discovery lists is the product's gate; the text does not require it")],
    clarify: "the text says what discovery states and does not require a client to send only what is listed; the product does (it falls back down its ladder to the version the provider lists)",
    react: { scenario: "mgmt", args: { method: "get" }, script: { discovery: "older", otherwise: { refuse: "permissionDenied" } } },
    pointer: { "/sent": ["hcp/entries/get/0.2"] },
  },
  {
    title: "discovery lists no grants/list: the task is reported as unsupported and is never sent",
    task: ["hcp/grants/list", "0.1"],
    spec: [`specs/hcp/grants/list/0.1/spec.md:250 (a version the provider does not serve is unsupportedVersion)`, "SPEC.md 10 (discovery states which task versions a party serves)", NOT("not sending a task the provider did not list is the product's gate; the text lets a client try and read unsupportedVersion")],
    clarify: "the text lets a client send and read unsupportedVersion; sending nothing when discovery does not list the task is the product's gate",
    react: { scenario: "mgmt", args: { method: "listGrants" }, script: { discovery: "none" } },
    pointer: { "/outcome/ok": false, "/outcome/kind": "unsupported", "/sent": [] },
  },
  {
    title: "discovery cannot be read: the task is reported as unsupported and is never sent",
    task: ["hcp/grants/list", "0.1"],
    spec: [`specs/hcp/grants/list/0.1/spec.md:250 (a version the provider does not serve is unsupportedVersion)`, NOT("treating an unreadable discovery answer as 'not listed' is the product's choice")],
    clarify: "the text does not say what a client does when discovery cannot be read; the product treats it as 'not listed' and sends nothing",
    react: { scenario: "mgmt", args: { method: "listGrants" }, script: { discovery: "unreadable" } },
    pointer: { "/outcome/ok": false, "/outcome/kind": "unsupported", "/sent": [] },
  },

  // ---- The approver and the consent request (docs/41 section 4.1). The scripted VTA sends the consent request; keyring's own approve flow reads it. ----
  ...approveRows(),
  // ---- Version ladders of withdraw and import, and what keyring does with answers and inputs it must not trust (class C rows X-19, DIR-04, GRQ-17) ----
  {
    title: "discovery lists entries/withdraw 0.3: it is the version sent",
    task: ["hcp/entries/withdraw", "0.3"],
    spec: ["specs/hcp/entries/withdraw/0.3/spec.md (the 0.3 request)", "SPEC.md 10 (discovery states which task versions a party serves)", NOT("preferring the newest listed version is the product's ladder")],
    clarify: LADDER,
    react: { scenario: "mgmt", args: { method: "withdraw" }, script: { discovery: "newest", otherwise: { refuse: "permissionDenied" } } },
    pointer: { "/sent": ["hcp/entries/withdraw/0.3"] },
  },
  {
    title: "discovery lists only entries/withdraw 0.2: it is the version sent",
    task: ["hcp/entries/withdraw", "0.2"],
    spec: ["specs/hcp/entries/withdraw/0.2/spec.md (the 0.2 request)", "SPEC.md 10 (discovery states which task versions a party serves)", NOT("falling back to the older listed version is the product's ladder")],
    clarify: LADDER,
    react: { scenario: "mgmt", args: { method: "withdraw" }, script: { discovery: "older", otherwise: { refuse: "permissionDenied" } } },
    pointer: { "/sent": ["hcp/entries/withdraw/0.2"] },
  },
  {
    title: "discovery lists import 0.2: it is the version sent",
    task: ["hcp/import", "0.2"],
    spec: ["specs/hcp/import/0.2/spec.md (the 0.2 request)", "SPEC.md 10 (discovery states which task versions a party serves)", NOT("preferring the newest listed version is the product's ladder")],
    clarify: LADDER,
    react: { scenario: "mgmt", args: { method: "import" }, script: { discovery: "newest", otherwise: { refuse: "permissionDenied" } } },
    pointer: { "/sent": ["hcp/import/0.2"] },
  },
  {
    title: "discovery lists only import 0.1: it is the version sent",
    task: ["hcp/import", "0.1"],
    spec: ["specs/hcp/import/0.1/spec.md (the 0.1 request)", "SPEC.md 10 (discovery states which task versions a party serves)", NOT("falling back to the older listed version is the product's ladder")],
    clarify: LADDER,
    react: { scenario: "mgmt", args: { method: "import" }, script: { discovery: "older", otherwise: { refuse: "permissionDenied" } } },
    pointer: { "/sent": ["hcp/import/0.1"] },
  },
  {
    title: "an export that carries an accessToken is refused as invalid input and nothing is sent",
    task: ["hcp/import", "0.2"],
    spec: [`${REVOKE.replace("grants/revoke/0.1/spec.md", "grants/revoke/0.1/spec.md")}:120 (a Management Client sends a token only to the provider VID it obtained when the person connected it)`, NOT("refusing to hand a bundle that holds a token to the import task is the product's guard; the text fixes where a token may go, not what an import may contain")],
    clarify: "the text restricts the recipient of a token and says nothing of an export that happens to contain one; keyring refuses before sending, which keeps a secret out of an import request",
    react: { scenario: "mgmt", args: { method: "importWithToken" }, script: { discovery: "newest", otherwise: { refuse: "permissionDenied" } } },
    pointer: { "/outcome/ok": false, "/outcome/kind": "invalidInput", "/sent": [] },
  },
  {
    title: "a directive with an action the client does not recognise is read from its text and kept, not dropped",
    task: ["hcp/directives/list", "0.1"],
    spec: ["specs/hcp/directives/set/0.1/spec.md:207 (a client that does not recognise `action` reads the directive from `text` and MUST NOT treat it as a permission)", NOT("that the client never treats it as a permission cannot be observed here; what is observed is that the directive is surfaced with its text and action unchanged")],
    clarify: OVERREAD("the MUST NOT treat it as a permission is not observable through a list read; the vector asserts only that the directive is kept with its own text and action"),
    react: { scenario: "mgmt", args: { method: "listDirectives" }, script: { discovery: "newest", answers: { "hcp/directives/list/0.1": { result: { directives: [{ directiveId: "urn:uuid:aaaaaaaa-bbbb-4ccc-8ddd-000000000001", action: "https://example.test/directive-action/unknown/1", effect: "permit", text: "Ask me before you share this with anyone.", createdAt: "2026-11-12T09:00:00Z" }] } } } } },
    pointer: { "/outcome/ok": true, "/outcome/count": 1, "/outcome/first/action": "https://example.test/directive-action/unknown/1", "/outcome/first/text": "Ask me before you share this with anyone." },
  },
  {
    title: "a held-request answer (trust-task-next-step content) to entries/get is not read as the entry",
    task: ["hcp/entries/get", "0.3"],
    spec: ["SPEC.md 8.6 (a next step is not the task's response)", `${GET3} (the response of entries/get is the entry; the task is never held)`, NOT("how a Management Client reads an answer of the wrong shape is the product's choice")],
    clarify: SILENT_ANSWER,
    react: { scenario: "mgmt", args: { method: "get" }, script: { discovery: "newest", answers: { [G3]: { result: { expects: "https://trusttasks.org/spec/hcp/entries/get/0.3", continuation: "resubmit", hint: { retryAfter: 5 } } } } } },
    pointer: { "/outcome/ok": false, "/sent": [G3] },
  },
];

export function buildHcpReact(): { file: VectorFile; count: number } {
  const vectors: Vector[] = ROWS.map((r, i) => {
    const source = hcpSource(r.task[0], r.task[1]);
    return {
      id: `RX-HCP-${String(i + 1).padStart(3, "0")}`,
      title: r.title,
      tier: 1,
      spec: r.spec,
      clarify: r.clarify ?? null,
      requires: ["optional:react.vta"],
      source,
      steps: [{ trigger: { action: "react", args: { scenario: r.react.scenario, ...(r.react.args === undefined ? {} : { args: r.react.args }), ...(r.react.script === undefined ? {} : { script: r.react.script }) } }, expect: { disposition: "reacted", pointer: r.pointer } }],
    } as Vector;
  });
  return { file: { format: "tt-conformance-vectors/0.1", group: "RX-HCP", family: "react", clock: { start: "2026-11-12T10:00:00Z" }, vectors }, count: vectors.length };
}
