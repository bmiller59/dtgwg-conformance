# Status and open questions

> **Status: draft proposal.** This is a draft proposal for discussion and review by the DTGWG (Trust over IP Decentralized Trust Graph Working Group). It is not an adopted or endorsed standard or test suite.


This page lists what is settled for this effort, what is proposed or assumed, and what remains open. "Settled" means agreed within this effort, not accepted by the Trust Tasks task force or by any specification body. Nothing here has been proposed to an outside party.

## 1. Settled (for this effort)

| Item | Rationale | Where |
|---|---|---|
| Black-box wire vectors plus thin adapters, in a neutral home, building on `fixtures/consume` and `fixtures/proof` | Language neutral; reuses existing oracle | 04 s1-3 |
| Tiers: Tier 1 is the framework MUSTs and nothing stricter; Tier 2 has named sub-groups (`attested`, `profile-window`, `profile-ceremony`, `profile-witness-share`, `profile-p384`); a `profile-*` sub-group is measured for every implementation with the capabilities, whether or not it claims `attested`; a SHOULD mismatch is an advisory, never a Tier 1 failure | Keeps the framework's MUST items separate from profile strictness and from the suite's own design choices | 04 s3.1, s3.2, s10 |
| First ceremony VRC issue and witness-share; roadmap to full coverage | Where two implementations already show conformance-implied agreement on part of it (no demonstrated exchange) | 04 s14 |
| Envelope `issuer` and proof under the connection identifier; relationship identifier only in the VRC inner proof | One identity for issuer, signer and sender | 04 s10, 05 K5 |
| Relationship DIDs are unique per VRC exchanged (stricter than the specifications' per-relationship wording); the relationship DID is the VRC issuer/subject party and signs the VRC inner proof | Design decision of this effort; the specifications require a relationship-scoped DID, not a long-term one, and recommend a distinct identifier per relationship | docs/04 section 11.4 |
| Windows: skew 60 s, max age 5 min, horizon 30 days are Tier 2 `profile-window` pins; an implementation declares its window and is measured against it; Tier 1 asserts no window number; the matrix always prints the declared window | Matches the registry's consequential fixtures; the framework states no numbers | 04 s6, 05 V3 |
| Ceremony deadline lapse is `taskFailed` with `details.reason: "deadlineLapsed"` | `expired` is the framework's acceptance-time expiry | 04 s12 |
| A hold is answered with `next-step` at every tier (`continuation: resubmit` where there is no status task); Tier 2 adds the signature | Framework SPEC.md 8.6, "A hold is a next step" | 04 s11, O2 |
| Duplicate-record gap is a KNOWN-FAIL; vectors are never weakened | Keeps vectors specification-driven | 04 s8 |
| VRC groups SKIP for an implementation that does not host them | Capability gating, not failure | 04 s8, 05 V4 |
| VRC issue evidence is receipt plus state; spec-grade evidence only for witness/session | The issue specification declares no outcome evidence | 04 s11 |
| Control is optional; no generic status task | Framework 11.8 | 04 s11 |
| Layer model: layer 2, 3a to 3d; layer 4 deferred; 3b is framework-reserved slugs only, with a proposed 3b-DTG tier | [01-layer-model.md](01-layer-model.md) | 01, 02 |
| Core-versus-non-core decision rule as a working rule | [02-core-trust-task-criteria.md](02-core-trust-task-criteria.md) | 02 |
| Per-VRC uniqueness is a CLARIFY vector plus a Tier 2 profile note; the OpenVTI Keyring is reported as "differs" | The specifications require per relationship, not per VRC | 08 s7.2 |
| Licence Apache-2.0; copyright "the Contributors to the Trust Tasks Conformance Suite project"; confirm ownership and hosting project with legal before donation | | 08 s11, NOTICE |
| Questions to the task force (O5, O13) and the 3b-DTG scope note are drafted, not sent | No outward contact without a named contact | 09 |
| Witness-share: `eddsa-jcs-2022` only for the presentation; stricter-than-reference rules kept; WSH-008 and WSH-009 at Tier 1; `targetFrameworkVersion` 0.6.0; `issuedAt` REQUIRED; evidence members `initiating` and `terminal` (as the OpenVTI Keyring sends) until an upstream specification exists | The profile names the suite | 10 |
| Suite and matrix: framework cells measured through the fixture carrier and labelled; binding labelled a loopback listener with an adapter bearer map; an abort is `taskFailed`, not retryable; `proposerApproves` is a declared suite property; `verifyReceipt` is an optional adapter method with its own tier | Labels keep matrix cells honest | 04 s11 |
| DIDComm is deferred. openvti-keyring is reached through an HTTP shim written in the suite repository as an adapter, with no change to openvti-keyring | No DIDComm code exists; the HTTPS carrier suffices for the milestone | 08 s14 |
| Authority order: specifications first, the existing VTI implementation second; where the specifications are silent VTI is the precedent at Tier 1, stricter choices are Tier 2 in a named sub-group or CLARIFY; VTI differences (10 minute max age, no `Authorization` header with BND-002 as the one KNOWN-FAIL exception, discovery for signed callers only, no settable clock, closed payloads) are measured differences handled suite side, and any VTI change or extension is reviewed with the project owner before it is proposed | VTI is deployed; the suite adapts to it | 08 s14, 05 s1.2 |
| P10 increment I1 (suite core): the `clockFree` capability and rebase mode (vectors that need exact or multi-offset clock control are SKIP with a reason, never PASS), a per-run id salt (random by default, `--salt` to reproduce), declared acceptance windows (`capabilities.window`, `--window`) with the difference reported in the matrix, the vacuous-pass rule for matrix cells | Unblocks every peer whose clock cannot be set or whose window differs | 04 s6 to s8 |

## 2. Proposed or assumed

| Item | Status | Note |
|---|---|---|
| The `attested` profile (Tier 2 sub-group) as a named profile | proposed | Not part of any published specification; strengthens items the framework leaves optional |
| The `profile-ceremony`, `profile-witness-share` and `profile-p384` sub-groups | proposed | The suite's own ceremony and two-phase design (also channel `proposed`, profile `ceremony-design`: advisory), the suite-local witness-share profile (document 10) and P-384 proofs; none is framework or registry text |
| Vector format `tt-conformance-vectors/0.1` and the adapter method set | proposed | Extension of the existing manifest convention |
| Window numbers (5 min, 60 s, 30 days) as Tier 2 `profile-window` pins | proposed | Framework sets no numbers. Settled internally: the pins are Tier 2 profile choices, an implementation declares its own window and is measured against it, and Tier 1 time vectors use the declared window; to be confirmed with implementers |
| Witness-share as a suite-local profile specification | assumed | Offered upstream with the `vrc/*` batch; the share task is not in the registry |
| 2PC to lifecycle mapping details | assumed | Outline settled; details may change on implementation |
| `tasks` as the URN prefix | proposed | Any prefix is valid under the framework grammar |
| Roadmap order and the interop milestone | proposed | |
| 3b-DTG tier membership (`credential-exchange/*`, `task-consent/*`) | proposed | Scope note prepared for the credential-specification editors |
| Predicted pass/fail results for the two model implementations | unverified | Best-effort code reading; nothing executed. |

## 3. Questions O1 to O27: state and answers

Detail and rationale for every answer: [decisions](decisions/README.md).

| ID | Question | Answer or state |
|---|---|---|
| O1 | Home of the witness-share specification | The profile text exists: [10-witness-share-profile.md](10-witness-share-profile.md), a suite-local profile written from the OpenVTI Keyring's source (the registry has no `witness-share` specification). Points the OpenVTI Keyring does not determine are listed in its section 12 and are open items (section 4). The profile choices are settled (Tier 1 for WSH-008 and WSH-009, version 0.6.0, `issuedAt` REQUIRED, evidence members `initiating` and `terminal`) until an upstream specification exists |
| O2 | Holds with no follow-up task | **Settled:** a held task is answered with `next-step` (framework 8.6), `continuation: resubmit` and `expects` naming the originating Type URI where there is no status task; never an error. VRC-PRO-008, 019, 020, 021 |
| O5 | Should the issue receipt be framework outcome evidence | Drafted as a task-force question in [09](09-draft-questions-for-task-force.md); **not sent** |
| O6 | Duplicate after a refused first attempt; `id` across issuers | CLARIFY: DUP-009 (a corrected resend under the same `id` after a refusal) and DUP-010 (the same `id` from another issuer) exist as Tier 1 CLARIFY vectors and never gate; LIF-002 rests on the same point (docs/05 V9) |
| O7 | Ordering of witness-share relative to issue | CLARIFY. The OpenVTI Keyring sends the share before the issue; its receiver enforces no order. The profile states that order and makes no rule (document 10 section 7; WSH-019) |
| O8 | Version pins (registry 0.6 versus framework prose 0.7.0) | CLARIFY |
| O9 | Forward-minor handling for draft specifications | CLARIFY |
| O10 | `trust-ceremony-receipt` and the ceremony framework layer | **Settled and built:** a `verifyReceipt` adapter method, declared by the optional capability `receiptVerify`, with the verifier rules measured by group RCPT (docs/04 section 11.6). The specification has no wire output for the verifier; the `ceremony` member on ordinary documents (CRM) and the recorder side are not built. Rationale, specification gaps and open questions: [21-vector-group-rationale.md](21-vector-group-rationale.md#7-ceremony-receipts-rcpt) |
| O11 | DTG Core Trust Task Protocols specification does not exist | Deferred; vectors would be informative only |
| O12 | Whether the VTI deployment's HTTPS paths and authentication deviate from binding 0.3 | CLARIFY for the paths; BND-002 is a measured finding because the existing implementation reads no bearer: one KNOWN-FAIL exception for that implementation's row (owner `unassigned`, expiry 2026-12-15); verify with the maintainers; no change is requested of VTI |
| O13 | Should the registry's reference proof verifier accept a key resolver | Drafted as a task-force question in [09](09-draft-questions-for-task-force.md); **not sent** |
| O14 | Discussion channel | The task-force tracker, once a contact is named. Licence: Apache-2.0 |
| O15 | Maintainer review of document 05 | Required before any sharing; pending |
| O16 | Relationship versus connection identifier | **Settled:** one relationship DID per VRC exchanged; envelope under the connection DID |
| O17 | Relationship DID method and keys | **Settled:** `did:peer:4`, signing key only (X25519 only if encryption is needed) |
| O18 | Mapping location and key | **Settled:** application-database table keyed by the `propose` document id |
| O19 | Key custody | **Settled:** encrypted at rest under the agent's key hierarchy; the development-default passphrase constant is never copied |
| O20 | Carrier in the internal ceremony | **Settled:** specification-following VRCs through the boundary path only at first; the internal TSP ceremony is untouched |
| O21 | Second exchange and `alreadyIssued` | **Settled:** a second exchange is a new VRC; `alreadyIssued` only for a resend within one exchange |
| O22 | Archive push linking relationship and connection identifiers | **Settled:** omit the connection identity record from specification-following VRC archive pushes |
| O23 | Lifecycle when a relationship ends | **Settled:** delete the secret key, retain the public document; no revoke verb yet |
| O24 | Migration placement | **Settled:** folded into migration 0021 with phase P3 (one `SCHEMA_VERSION` bump) |
| O25 | Existing connection-DID VRCs | **Settled:** labelled legacy |
| O26 | Per-VRC uniqueness in the suite | **Settled:** a CLARIFY vector (VRC-PRO-017) plus a Tier 2 profile note; the OpenVTI Keyring is reported as "differs", not failing |
| O27 | `continuation` of a ceremony hold that names a status task | **Suite:** asserts nothing about it. SPEC.md 8.6 states `continuation: resubmit` only where the consumer offers no status task; with a status task it states no value, and the next-step schema's definitions of `resubmit` and `proceed` do not settle it. The suite asserts only the stated case (CER-001, CER-002) and, where a status task is declared, that the hold names it (CER-015); an implementation answering `proceed` or `resubmit` with a status task fails nothing, and the reference's status variant passes with either and with the member absent. Docs/04 section 11.4 |

The profile rules and open points on relationship DIDs are CLARIFY vectors and never gate: VRC-PRO-016 (relationship DID differs from the connection DID), VRC-PRO-017 and 018 (reuse; uniqueness per VRC), VRC-ISS-020 to 022 (redelivery, second credential, second exchange), VRC-ISS-023 (inner proof purpose). The connection-DID rule is a Tier 2 `attested` expectation (VRC-ISS-018, 019).

Items "to verify" in document 05 are not repeated here.

## 4. Other open items

- O10 is settled and built (the `verifyReceipt` adapter method, group RCPT, docs/04 section 11.6); the rationale, the specification gaps found and the open questions are in [21-vector-group-rationale.md](21-vector-group-rationale.md#7-ceremony-receipts-rcpt). The method is a decision of this effort, not of the task force.
- Witness-share version drift: the OpenVTI Keyring imports `witness/session` and `submit` 0.1, the profile targets 0.2 (document 10).
- Witness-share points the OpenVTI Keyring does not determine: see document 10 sections 4 and 12 (including the terminal-to-VWC binding gap, reserved as WSH-022, and whether a second, different share on one exchange must be refused, asserted in the permissive reading by the CLARIFY vector WSH-024).
- Build state and what is not built: see [11-build-state.md](11-build-state.md). The IUT-initiated direction of `propose`, `issue` and witness-share (the suite only sends them), IDK, the content of a status task's response and the `continuation` of a status-task hold (not asserted), the initiating side of ceremonies, the client side of the HTTPS binding and the discoverer side of discovery (docs/04 section 11), and the interop runner, recorder and promoter are not built. The out-of-process adapter client, the wire contract (docs/04 section 4), an example server and adapters for VTI, openvti-keyring and its witness server (`src/adapters/`) exist, as do the conformance-implied pair matrix, the ledger view and the artifact-crossed replay ([14-interoperability-tracking.md](14-interoperability-tracking.md)); another implementation writes its own adapter.
- Binding points to confirm (docs/04 section 11.3): whether a request with an unrecognised or missing bearer token is processed as having no sender or refused with 401 (the binding states both; BND-003 covers the missing header and an adapter that refuses declares `binding.requireBearer`; the status table is the Tier 2 `attested` vector BND-007, BND-004 keeping the Content-Type MUST and the 200 case), and whether a recipient mismatch is `identityMismatch` (binding section 3) or `wrongRecipient` (framework 7.2 item 5).
- Ceremony-document points (docs/04 section 11.4): whether a repeated approval must succeed (CER-004, a SHOULD), whether a non-administrator and a missing ceremony must be indistinguishable (CER-007, a MAY), the closed `details.reason` vocabulary for a refused effect and for a reset after the commit (CER-010, CER-012), whether `indeterminate` is the code for an unknown effect outcome (CER-011), and verbatim retention as a profile rule (CER-013) are CLARIFY and never gate. The vectors that pin the suite's own ceremony and two-phase design (CER-003, 004, 006 to 014, 016; 2PC-001 to 005, 008; TIME-103) are channel `proposed`, profile `ceremony-design`, advisory ([decision 39](decisions/04-ceremonies-governance-and-exceptions.md#d39)); CER-003, 008, 009, 014, 2PC-001, 004, 005 and TIME-103 are also Tier 2 `profile-ceremony`. The quorum rule is not asserted by the suite: the ceremony runs relative to the essential governance the adapter declares (docs/04 section 11.4). Whether a begin counts as the proposer's approval is a declared property of the adapter (`ceremony.proposerApproves`, CER-014), not a rule the suite assumes; the status task's response (CER-016) is CLARIFY.
- Task-consent and credential-exchange points (docs/04 section 11.5): the 3b-DTG groups assert a task specification's MUSTs and otherwise stay CLARIFY or Tier 2. Open: whether a decision relayed through the requester (which `task-consent/decision` calls the normal case) passes the framework's issuer and transport-sender check (7.2 items 6 and 7), which refuses a document delivered by someone other than its issuer unless the task states otherwise; whether a decision short of the quorum is answered with the specification's `pending` status or with `trust-task-next-step` (TC-018); which of `expired` and status `refused` is the device's refusal of a lapsed request (TC-015); the order of the decision's refusals (the specification lists `noPending` first, so a non-approver and an unknown request are distinguishable, TC-006); the member name of the nonce in a Data Integrity presentation proof (`nonce` in the text, `challenge` in Data Integrity) and where the nonce comes from (CEX-011 to CEX-014); whether a credential delivered by a relayer rather than its issuer is accepted (the issue specification leaves it to the consumer, so no vector asserts it).
- Discovery points: sorting of `supportedTypes` is a SHOULD (DIS-014, CLARIFY). The abort reason vocabulary and the use of `taskFailed` for an aborted transaction (2PC-002) and the fail-closed answer for an unreadable duplicate record (2PC-008, DUP-007) are design rules of docs/04 section 12, CLARIFY.
- The source revision of the imported task-force fixtures is not recorded (the snapshot had no version-control metadata); re-importing from a checkout fixes this. The licence of the imported fixtures is assumed to follow the code licence.
- Who contacts the task force, and through which channel, is plain open (O14). No contact has been made.
- Predicted pass/fail results for the two model implementations come from code reading only; nothing was executed against them.
- Key-rotation vectors are outside the first benchmark; their design is unverified (document 04 section 10).

## 5. Vector counts

Source of truth: the vector files under `vectors/`. The counts by family, channel and tier are generated: results/README.md, Vector families. This page states none, so it cannot drift.
