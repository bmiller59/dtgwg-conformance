// SPDX-License-Identifier: Apache-2.0
// What the keyring adapter declares (docs/04 section 8, docs/05): pure, so it is tested without a keyring install.
// The adapter measures one thing: the documents keyring's own code builds and signs as an HCP Management Client and approver, captured
// and never sent (producer class, `emit`). It serves no task, so there is no carrier, no `send` and no helper layer.
//
// The HCP task versions keyring does not emit are split, with the reason, as the spike (notes/2026-12-11-bam.md) found them in the source:
//   - role absent: the task belongs to the HCP Provider or to a token-bearing client, which keyring is not (cited `notOffered`, so the SKIP
//     is "not applicable");
//   - not built yet: keyring has no code that names the version; it could build it (an uncited `notOffered` string, so the SKIP is "not
//     reached", never "not applicable").
import { cited } from "../../adapter/contract.ts";
import type { Capabilities, EssentialGovernance, NotOfferedEntry } from "../../adapter/contract.ts";

export const KEYRING_NAME = "keyring-hcp-emit";
export const KEYRING_IMPLEMENTATION = "keyring (openvti-keyring)";
export const SPEC = "https://trusttasks.org/spec/";
const H = (t: string): string => `${SPEC}hcp/${t}`;
const HC = "packages/core/src/modules/connected-agents/hcp";

/** The HCP versions the keyring source emits at the audited ref (the expectation; the declared `emits` come from the run itself). */
export const KEYRING_EXPECTED_HCP_EMITS: string[] = [
  "audit/read/0.1", "directives/list/0.1", "directives/remove/0.1", "directives/set/0.1", "disclosures/summary/0.1", "entries/confirm/0.1",
  "entries/create/0.1", "entries/get/0.2", "entries/get/0.3", "entries/hard-delete/0.1", "entries/restrict-purposes/0.1", "entries/revise/0.2",
  "entries/revise/0.3", "entries/set-categories/0.1", "entries/withdraw/0.2", "entries/withdraw/0.3", "export/0.1", "export/initiate/0.1",
  "grants/list/0.1", "grants/revoke/0.1", "import/0.1", "import/0.2", "import/finalize/0.1", "import/initiate/0.1", "rules/list/0.1",
  "rules/remove/0.1", "rules/set/0.1", "transfer/end/0.1", "transfer/get-chunk/0.1", "transfer/put-chunk/0.1",
].map(H);

/** Role absent: keyring is not the party that serves or receives the task (reason; the evidence is the table's own). */
export const ROLE_ABSENT: Record<string, string> = {
  [H("grants/request/0.1")]: `role absent: the grant request is made by an agent and received by the HCP Provider; keyring only consumes it as the approver (${HC}/requestsHook.ts:36 hook for hcp/grants/request, types.ts:345 constant) and emits no such document`,
  [H("entries/query/0.1")]: `role absent: a query is served by the HCP Provider for a token-holding agent; keyring names it in comments only and has no builder for it`,
  [H("grants/revoked/0.1")]: `role absent: the revocation notice is sent by the HCP Provider; keyring names it in comments only and has no builder for it`,
  [H("entries/get/0.1")]: `role absent: 0.1 requires an accessToken; keyring sends none as a Management Client, so it never sends this version (${HC}/memories/management.ts:30 HCP_TOKEN_REQUIRED_TASKS, :56 needsToken); it asks 0.3 or 0.2`,
  [H("entries/revise/0.1")]: `role absent: 0.1 requires an accessToken; keyring sends none as a Management Client, so it never sends this version (${HC}/memories/management.ts:30, :56); it asks 0.3 or 0.2`,
  [H("entries/withdraw/0.1")]: `role absent: 0.1 requires an accessToken; keyring sends none as a Management Client, so it never sends this version (${HC}/memories/management.ts:30, :56); it asks 0.3 or 0.2`,
};

/** Not built yet: no keyring code names the version (a search of the audited ref's non-test source found no constant and no call). */
export const NOT_BUILT_YET: string[] = [
  "context-sources/get/0.1", "context-sources/set/0.1", "delegations/end/0.1", "delegations/list/0.1", "disclosures/summary/0.2", "entries/create/0.2",
  "grants/elect/0.1", "grants/fetch-request/0.1", "grants/issued/0.1", "grants/read-own/0.1", "grants/relinquish/0.1", "grants/renew/0.1",
  "grants/request/0.2", "grants/request/0.3", "management-client/get/0.1", "management-client/removal-notice/0.1", "management-client/set/0.1",
  "shares/report/0.1",
].map(H);

export interface KeyringBuild {
  /** the keyring commit measured, for example `91118184d` */
  commit: string;
  /** the keyring ref the commit was read from */
  ref: string;
  /** the Type URIs the host captured (request form), from the run */
  emits: string[];
  /** every HCP task version of the vendored task-force commit (type URIs) */
  hcpTypes: string[];
  /** the task-force commit the HCP specifications were read at */
  tfCommit: string;
}

/** Why a schema-validation vector (HCP-NNN) is SKIP: keyring applies no payload schema to HCP documents. */
export const PAYLOAD_VALIDATE_NOT_OFFERED: NotOfferedEntry = {
  reason: "keyring applies no payload schema to HCP documents: its HCP code builds the documents and reads the provider's answers without a schema check, and the only HCP schema checks are in its own tests. Its generic Ajv validator (packages/trust-tasks/src/validator.ts) is not wired to any hcp task, so calling it with the suite's schema would measure Ajv and the suite's schemas, not keyring",
  evidence: "keyring 0f1d9de45 (fix/agent-version-over-mediator) and 91118184d (release/tessero): the one validator, trustTaskPayloadValidator, is used only by TrustTasksService.consume (core/src/modules/trust-tasks) and the witness server, with the spec supplied by the caller; nothing under core/src/modules/connected-agents (non-test) imports it, registerTrustTask, consumeInbound or ajv/zod, no registerTrustTask call names an hcp task, and @openvtc/trust-tasks carries no hcp spec; the HCP schemas appear only under __tests__ fixtures",
};

/** Essential governance (docs/04 section 19) of the emit surface: nothing to state, and why. */
export const KEYRING_ESSENTIAL: EssentialGovernance = { source: "unreadable", reason: "emit surface: the adapter captures the documents keyring's own HCP code builds; it serves nothing and holds no task for a decision, so no ceremony or consent is driven here" };

export function keyringCapabilities(b: KeyringBuild): Capabilities {
  const emitted = new Set(b.emits);
  const evidence = `keyring ${b.commit} (${b.ref}), openvti-keyring source read at that commit (${HC}); HCP specifications of dtgwg-trust-tasks-tf ${b.tfCommit.slice(0, 8)}`;
  const absent: Record<string, string> = {};
  const unbuilt: Record<string, string> = {};
  const unclassified: string[] = [];
  for (const t of b.hcpTypes) {
    if (emitted.has(t)) continue;
    const role = ROLE_ABSENT[t];
    if (role !== undefined) absent[`emit:${t}`] = role;
    else if (NOT_BUILT_YET.includes(t)) unbuilt[`emit:${t}`] = `not built yet: no keyring code names ${t.slice(SPEC.length)}; keyring could build it, it does not yet`;
    else unclassified.push(t);
  }
  if (unclassified.length > 0) throw new Error(`HCP versions neither emitted nor classified (update ROLE_ABSENT or NOT_BUILT_YET after reading the source): ${unclassified.join(", ")}`);
  return {
    name: KEYRING_NAME,
    implementation: KEYRING_IMPLEMENTATION,
    platform: "keyring",
    version: `keyring ${b.commit} (${b.ref}); producer class over a capture session: documents built and signed by keyring's own code, never sent`,
    tierMax: 1,
    bindings: ["in-process"],
    supportedTypes: [],
    carriers: [],
    cryptosuites: [],
    optional: ["emit", "clockFree", "react.vta"],
    emits: [...emitted].sort(),
    governance: { essential: KEYRING_ESSENTIAL },
    notOffered: {
      "optional:payloadValidate": PAYLOAD_VALIDATE_NOT_OFFERED,
      ...cited(absent, evidence),
      ...unbuilt,
    },
    pins: { framework: "0.6.0", error: "0.6", binding: "none" },
  };
}
