# 43. HCP behavioural scenarios: the entries tasks (group BH-HCP, BH-HCP-025 to 059)

> **Status: draft proposal.** This is a draft proposal for discussion and review by the DTGWG (Trust over IP Decentralized Trust Graph Working Group). It is not an adopted or endorsed standard or test suite.

The second tranche of group BH-HCP ([42](42-hcp-behavioural-grants.md)) covers the `entries/*` tasks: create, query, get, revise, withdraw, confirm, hard-delete, restrict-purposes and set-categories. It lives in the same file (`vectors/bh-hcp/bh-hcp.json`, now 59 scenarios), is authored in `scripts/ceremony-hcp-entries.ts` and written by `scripts/generate-bh-hcp.ts`, and rides the ceremony runner ([25](25-ceremony-scenarios.md)) with the same actors: a Context Client `C` (TSP), the person's Management Client `K` (DIDComm) and a provider `P`. A result is a scenario outcome (`completed`, `ended-as-specified`, `failed`, `skipped`), never a conformance count; a SKIP is reach, not a pass. Scenarios rest on rules the specification states; where the text marks a rule "pending HCP confirmation" the scenario carries a CLARIFY line (CLARIFY: 026, 030, 031, 034, 036, 040, 042, 043, 046 to 049).

Scenarios read the answer's members with the ceremony check `payload` (`type`, `member`, optional `nth`, and exactly one of `equals`, `present`, `absent`, `length`), which looks into a received document's payload; the scenario validator rejects a `payload` check with no test or with more than one.

## 1. The scenarios

| Id | Census rows | What it shows (the provider's answer) |
|---|---|---|
| BH-HCP-025 | ECR-04 | entries/create with a person-declared entry carrying a `confidence`: `malformedRequest`. |
| BH-HCP-026 | ECR-06 | `classification.permittedPurposes` on create: `malformedRequest` (CLARIFY, question 7). |
| BH-HCP-027 | EGT-01, EGT-05 | A Context Client gets an entry by `ref`: a Disclosure with `directives: []`. |
| BH-HCP-028 | EQ-04, EQ-05 | A query returns the Disclosure form: a grant-scoped `ref`, no `id`, `subject` or `record`; `directives` present. |
| BH-HCP-029 | EQ-03 | `maxEntries` bounds the answer. |
| BH-HCP-030 | EGT-01 | A get naming both `ref` and `entryId`, or neither: `malformedRequest` (CLARIFY, question 6). |
| BH-HCP-031 | EGT-01 | A Context Client naming an entry by `entryId`: `permissionDenied` (CLARIFY, question 6). |
| BH-HCP-032 | EGT-02 | A get with a token and no `purpose`: `malformedRequest`. |
| BH-HCP-033 | EGT-03 | Refusals of a get (unknown ref, unapproved purpose) carry one and the same message. |
| BH-HCP-034 | EGT-04, EGT-05 | The Management Client reads by `entryId` with no token: the whole Entry, `directives: null`, any status (CLARIFY). |
| BH-HCP-035 | ERV-01, ERV-05 | A revise replaces the whole entry and bumps `version`; a revise on the stale version: `hcp:versionConflict`, nothing changed. |
| BH-HCP-036 | ERV-02 | A revise naming an entry by `entryId` as a Context Client with a write grant: `permissionDenied` (CLARIFY). |
| BH-HCP-037 | ERV-04 | A Context Client with a read-only grant revises: `permissionDenied`. |
| BH-HCP-038 | ERV-04, ERV-05 | A Context Client with a write grant revises by `ref` on version 2. |
| BH-HCP-039 | ERV-05 | A revise with a token and no `purpose`: `malformedRequest`. |
| BH-HCP-040 | ERV-03 | A Context Client revises an entry the person rejected: `permissionDenied` (CLARIFY, question 9). |
| BH-HCP-041 | EWD-01, EWD-04, EGT-04 | A withdraw sets the status to `deleted`; the Management Client still reads it; a query no longer shows it. |
| BH-HCP-042 | EWD-02 | A second withdraw of the same entry succeeds (CLARIFY, question 10). |
| BH-HCP-043 | EWD-03, EGT-03 | A Context Client withdrawing by `entryId`: `permissionDenied`; by `ref`: success, answer carries `ref` and no id; a get afterwards: `permissionDenied` (CLARIFY). |
| BH-HCP-044 | EWD-03 | A Context Client with a read-only grant withdraws: `permissionDenied`. |
| BH-HCP-045 | EWD-05 | A withdraw with a token and no `purpose`: `malformedRequest`. |
| BH-HCP-046 | ECF-01 | A Context Client sends entries/confirm with no token: `permissionDenied` (CLARIFY, question 56). |
| BH-HCP-047 | EHD-01 | The same for entries/hard-delete (CLARIFY). |
| BH-HCP-048 | ERP-01 | The same for entries/restrict-purposes (CLARIFY). |
| BH-HCP-049 | ESC-01 | The same for entries/set-categories (CLARIFY). |
| BH-HCP-050 | ECF-02 | The Management Client confirms on a stale version: `hcp:versionConflict`. |
| BH-HCP-051 | ERP-03 | restrict-purposes on a stale version: `hcp:versionConflict`. |
| BH-HCP-052 | ESC-03 | set-categories on a stale version: `hcp:versionConflict`. |
| BH-HCP-053 | ECF-03 | Confirming (accepting) an entry appends a record and makes it active, with no new version. |
| BH-HCP-054 | ECF-03 | Confirming (rejecting) appends a record and sets the status `deleted`. |
| BH-HCP-055 | EHD-02 | hard-delete of an active entry: unrecoverable; a repeat is `permissionDenied`. |
| BH-HCP-056 | EHD-02 | hard-delete of a withdrawn entry (any status). |
| BH-HCP-057 | ERP-01, ERP-02 | restrict-purposes replaces the list whole; `[]` permits nothing; `null` removes the narrowing. |
| BH-HCP-058 | ERP-02 | restrict-purposes never widens what the grant approves. |
| BH-HCP-059 | ESC-01, ESC-02 | set-categories replaces the list whole; the grant's reach follows at once. |

## 2. The oracle

`src/adapters/reference/hcp-entries.ts` (the entry engine, with no import from `src/adapters/vti-hcp`) serves entries/get 0.1 to 0.3, revise 0.1 to 0.3, withdraw 0.1 to 0.3, confirm 0.1, hard-delete 0.1, restrict-purposes 0.1 and set-categories 0.1, and the query and create rules for the Disclosure form; `src/adapters/reference/hcp-provider.ts` dispatches to it. Each rule cites the specification line in a comment. Forty-four entry mutants (`HCP_ENTRY_MUTANTS`) each break one rule, with a probe per mutant in `test/hcp-entries.test.ts` that passes on the oracle and fails on the mutant. `HCP_BEHAVIOURAL_WATCH_T2` pairs each of the 35 scenarios with the mutants it must end `failed` for (54 pairs); `test/hcp-behavioural-entries.test.ts` runs every pair and checks every scenario ends as specified on the oracle and every entry mutant is watched. The older versions (get, revise and withdraw 0.1 and 0.2) and the `unsupportedVersion` for 0.4 are probes only.

## 3. What is not covered

- Class E rows (not observable or not settled by the text): the completion form of create (ECR-09), the completion-only rules of revise and withdraw, the version ladder as a scenario, a tokenless revise "recorded under no grant" (ERV-07).
- `assertedBy` and model-inferred entries (ECR-05): VTI refuses model-inferred entries, so only the person-declared direction is a scenario.
- Idempotent replay and `idConflict` (ECR-07, ERV-06, EHD-03): they need control of the document id.
- Credential-invalid on create (ECR-08), and the audit rows (EGT-06, EQ-07), which need the audit read of tranche 3.
- Conflict resolution of other entries on confirm (ECF-03), refusal of a category a provider does not support (draft spec question 11), delegations, the `version` member of get, and the standing of an entry re-confirmed after revision.
- Rules that need time or a second client.
- Tranche 3 (audit and disclosures, [44](44-hcp-behavioural-audit.md)) covers the audit rows; tranches 4 (governance) and 5 (export, import, transfer), and the client-side class C rows.

Draft spec questions 08 to 11 (in the run record's `draft-issues/spec-questions/`, DRAFT, NOT FILED) record the points the text does not settle.

## 4. The VTI row

The provider row is "framework behaviour, in-process VTA over TSP/DIDComm" ([40](40-hcp-ceremonies.md)), never "VTI conforms". The harness actors (`src/adapters/vti-hcp`) build the documents for the seven entries kinds; tests check each verifies and validates against the vendored payload schemas. VTI's source serves every task here; it refuses model-inferred entries and declares no `supported_categories`, which is why those two are not scenarios. Run against VTI main (vta-service 0.110.0), BH-HCP-025 to 059 end 27 completed and 8 ended as specified; none failed and none was skipped, so VTI's answers agree with the oracle's on these paths. The 59 scenarios together end 38 completed, 19 ended as specified, 2 failed (BH-HCP-007 and 022, docs/42 section 4). That is framework behaviour on these paths, nothing more. Any difference is read against the specification text first.
