# 42. HCP behavioural scenarios: the grant lifecycle (group BH-HCP)

> **Status: draft proposal.** This is a draft proposal for discussion and review by the DTGWG (Trust over IP Decentralized Trust Graph Working Group). It is not an adopted or endorsed standard or test suite.

Group BH-HCP (`vectors/bh-hcp/bh-hcp.json`, its own `scenarios-manifest.json`, authored in `scripts/ceremony-hcp-behavioural.ts`, written by `scripts/generate-bh-hcp.ts`) is the first tranche (BH-HCP-001 to 024; the entries tranche is [43](43-hcp-behavioural-entries.md)) of behavioural vectors for the Human Context Protocol trust tasks: the **refusal and security paths** of the grant lifecycle, which the payload-schema group HCP ([39](39-hcp-schema-vectors.md)) and the success-path ceremonies FC-HCP ([40](40-hcp-ceremonies.md)) do not show. Every scenario cites its row of the rules census (a working list of the rules the 54 HCP task versions state, class B single request and answer, class D several steps) and the specification line it rests on.

BH-HCP rides the ceremony runner (`npm run ceremony`, [25](25-ceremony-scenarios.md)) because the provider has to be driven through a grant before a refusal means anything: a Context Client `C` (TSP), the person's Management Client `K` (DIDComm) and a provider `P`. The group prefix `BH-` (behavioural) is accepted by the scenario validator beside `FC-`. A result is a **scenario outcome** (`completed`, `ended-as-specified`, `clarify`, `failed`, `skipped`; see [25](25-ceremony-scenarios.md) for `clarify` and the agreement a result records), never a conformance count and never a PASS total; a SKIP is reach, not a pass.

## 1. The scenarios

| Id | Census rows | What it shows (the provider's answer) |
|---|---|---|
| BH-HCP-001 | GRV-01, X-08, X-09 | A Context Client that is not the enrolled Management Client revokes with no token: `permissionDenied`; the grant still works. |
| BH-HCP-002 | GRV-02, X-09 | A Context Client revokes with its own access token on `grants/revoke`: `permissionDenied`; the grant still works. |
| BH-HCP-003 | GRV-04 | The Management Client revokes a grantId the provider does not know: `permissionDenied`. |
| BH-HCP-004 | GRV-05 | Two revocations of one grant both succeed with the empty response; the client is told once (one `hcp/grants/revoked`). |
| BH-HCP-005 | X-06 | The Management Client presents the Context Client's token on a query: `permissionDenied` (token binding, question 22). |
| BH-HCP-006 | EQ-02 | A query for a purpose the grant does not approve: `permissionDenied`; the approved purpose still works. |
| BH-HCP-007 | X-04 | Three refusals for three reasons (wrong sender, unknown grant, out-of-scope purpose) carry one and the same `message`. The scenario compares the messages with each other; no text is fixed by the specification. |
| BH-HCP-008 | X-05, ECR-10, GRO-03 | After revocation a write and a read-own under the old token are `hcp:invalidToken` (question 2). |
| BH-HCP-009 | ECR-01 | A write under a read-only grant: `permissionDenied`. |
| BH-HCP-010 | ECR-01, ECR-03 | Under a read and write grant a write for the approved purpose (entries/create 0.2) succeeds; a write for another purpose is `permissionDenied`. |
| BH-HCP-011 | ECR-02, X-08 | A write with no token by a Context Client: `permissionDenied` (question 56). |
| BH-HCP-012 | ECR-03 | entries/create 0.2 without `purpose`: `malformedRequest`; with one it succeeds. |
| BH-HCP-013 | GRQ-05 | A resubmission with a different payload: `malformedRequest`; after approval the original resubmission gets the grant. |
| BH-HCP-014 | GRQ-12 | A second resubmission within the hour gets the same grantId and a new token. |
| BH-HCP-015 | GRL-02 | Relinquish: the provider answers, the token is then `hcp:invalidToken`, no notice goes to the relinquishing client. |
| BH-HCP-016 | GRL-01, X-06 | The Management Client presents the client's token to relinquish: `permissionDenied`; the grant still works. |
| BH-HCP-017 | GRN-01, GRN-03 | The Management Client renews the client's grant: `permissionDenied`; the client's own renewal gets a new token that works. |
| BH-HCP-018 | GRN-02 | Renewing a revoked grant: `hcp/grants/renew:grantRevoked`. |
| BH-HCP-019 | GEL-01, GEL-06, GRQ-09 | grants/request 0.3, `grantType: persistent`: approval issues no grant; the client's election is `permissionDenied`; the Management Client's election issues the grant. |
| BH-HCP-020 | GEL-05, GEL-03 | A second election: `hcp/grants/elect:alreadyElected`; an election no request awaits: `hcp/grants/elect:notAwaiting`. |
| BH-HCP-021 | GRQ-10 | grants/request 0.3 with no Management Client the provider can choose: `hcp/grants/request:managementClientNotConfigured`, not held. |
| BH-HCP-022 | X-16 | An unserved version of `grants/request`: `unsupportedVersion`; `permissionDenied` from a host access gate is a labelled difference, see section 4. |
| BH-HCP-023 | GLS-01, GLS-02 | The Management Client lists the grants; a Context Client with no token asking for the list: `permissionDenied`. |
| BH-HCP-024 | GRO-01, X-06 | The client reads its own grant; the Management Client presenting that token: `permissionDenied`. |

Scenarios whose rule is the family's own reading, marked "pending HCP confirmation" in the specification (revoked-token error, token binding, enrolling the Management Client), carry a CLARIFY line in their citations and stay so until the HCP editors answer. The draft spec questions are in the run record's `draft-issues/spec-questions/` (DRAFT, NOT FILED).

## 2. The oracle

`src/adapters/reference/hcp-provider.ts` (the reference provider, [40](40-hcp-ceremonies.md) section 3) now serves the pinned latest versions and the older ones the version ladder needs: grants/request 0.1 to 0.3 and entries/create 0.1 and 0.2 (any other version of a served family is `unsupportedVersion`), and the tasks grants/elect, relinquish, renew, list and read-own, and the revocation of an expired grant. Each rule is cited to its specification text in the code. Twenty lifecycle mutants (`HCP_LIFECYCLE_MUTANT_IDS`) each break one rule, with a probe per mutant in `test/hcp-lifecycle.test.ts` that passes on the oracle and fails on the mutant; `HCP_BEHAVIOURAL_WATCH` names the mutants each scenario ends `failed` for, and `test/hcp-behavioural.test.ts` runs every pair, so a scenario no mutant breaks does not ship. Three mutants (`relinquishAnyGrant`, `renewOutlastsGrant`, `listCrossClient`) need a second client or a clock the harness does not have and are caught by their probes only.

## 3. What is not covered

- Class E rows (not observable or not settled by the text): the stale `issuedAt` window, rate limiting, the committed-but-withheld form, token handling inside the provider. Draft spec questions 01 to 07 record them; none is a scenario.
- Rules that need time: a hold that lapses, an election closed by `electBy`, renewal of an expired grant, revocation of an expired grant, the notice retry schedule. They are covered by [47](47-hcp-behavioural-clock.md) (BH-HCP-153 to 166), which moves the provider's clock; a platform that cannot move its clock is skipped there.
- Rules that need a second registered client (a client's grant refused to another client, cross-client list disclosure) or a multi-person provider (`subjectHint`).
- The rest of the census: tranche 2 (entries/*, [43](43-hcp-behavioural-entries.md)) and tranche 3 (audit, disclosures, read-back, discovery, [44](44-hcp-behavioural-audit.md)) are covered separately; tranches 4 (governance), 5 (export, import, transfer) and the client-side class C rows.

## 4. The VTI row

The provider row is "framework behaviour, in-process VTA over TSP/DIDComm" ([40](40-hcp-ceremonies.md)), never "VTI conforms". The harness actors build every document (they never decide); a rule the host cannot be driven through is a SKIP recorded with its reason as reach. Run it as in [40](40-hcp-ceremonies.md) section 4 with `--scenarios vectors/bh-hcp`.

Differences are read against the specification text first. The 24 scenarios of this tranche are part of the group BH-HCP run against VTI; dated outcomes are in the run records, and the current scenario count of the group is in [49](49-hcp-coverage.md). Two differences are recorded for this tranche and neither is called a failure of VTI:

- **BH-HCP-007 (one fixed message): differs from spec text.** The revoke Errors row names "a caller that is not a Management Client" and says `permissionDenied` with one fixed message whatever the reason (SPEC 8.2.1: a message never says why). VTI's refusal of that caller carries a message naming the sender's missing access-list entry; its refusal of an unknown grant carries the plain `permission denied`. The first comes from the VTA's generic access-list gate, below the HCP handler; the text names this caller and gives no exception to a gate below the handler. It is a difference to report to VTI, not an open question.
- **BH-HCP-022 (unserved version): a labelled difference.** The code for a version the provider does not serve is `unsupportedVersion` (SPEC 5.2). VTI answers that for the Management Client, but refuses the Context Client's `grants/request` 0.4 with `permissionDenied` from the same access gate, before the task is looked at. The scenario accepts either and records `permissionDenied` from the host gate as a labelled difference, not a failure: the scenario keeps the status it would otherwise end with, and its result carries `agreement: CLARIFY` with the difference named. What the text leaves unsaid is which comes first when a sender may not call the task at all (draft spec question 07).
