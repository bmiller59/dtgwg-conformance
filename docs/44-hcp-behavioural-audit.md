# 44. HCP behavioural scenarios: audit, disclosure summary, read-back and discovery (group BH-HCP, BH-HCP-060 to 088)

> **Status: draft proposal.** This is a draft proposal for discussion and review by the DTGWG (Trust over IP Decentralized Trust Graph Working Group). It is not an adopted or endorsed standard or test suite.

The third tranche of group BH-HCP ([42](42-hcp-behavioural-grants.md), [43](43-hcp-behavioural-entries.md)) covers what a provider records and shows back: `audit/read` 0.1, `disclosures/summary` 0.1 and 0.2, the read-back of `grants/list` and `grants/read-own` after a revoke, a relinquish or a renewal, and the provider's side of discovery and version answers. It lives in the same file (`vectors/bh-hcp/bh-hcp.json`, now 88 scenarios), is authored in `scripts/ceremony-hcp-audit.ts` and written by `scripts/generate-bh-hcp.ts`, and rides the ceremony runner ([25](25-ceremony-scenarios.md)) with the same actors: a Context Client `C` (TSP), the person's Management Client `K` (DIDComm) and a provider `P`. A result is a scenario outcome (`completed`, `ended-as-specified`, `failed`, `skipped`), never a conformance count; a SKIP is reach, not a pass. Where the text marks a rule "pending HCP confirmation" the scenario carries a CLARIFY line (CLARIFY: 060, 061, 063, 070 to 072, 074 to 077, 081, 083, 085, 086, and 087 as unsettled).

The runner gained the means to read an answer's lists: a dotted path in `payload` and `agree` members may select an element by a member (`events.[eventType=context.read].grantId`), all matching elements (`events.[*eventType=grant.issued]`) or the last (`events.-1`); `payload` checks may also say `includes` or `excludes`; an `agree` check may name a different member for its second side (`src/ceremony/path.ts`). The scenario validator checks all of it.

## 1. The scenarios

| Id | Census rows | What it shows (the provider's answer) |
|---|---|---|
| BH-HCP-060 | ARD-01 | A Context Client that presents its grant's token on audit/read is refused with permissionDenied, and so is the Management Client presenting that token; the Management Client's own read succeeds (CLARIFY). |
| BH-HCP-061 | ARD-01, X-09 | A Context Client that sends audit/read with no token (it is not the enrolled Management Client) is refused with permissionDenied; the Management Client's read succeeds (CLARIFY). |
| BH-HCP-062 | ARD-04 | After a grant is issued the Management Client reads a grant.issued event that names that grant. |
| BH-HCP-063 | ARD-04 | Every audit event carries entryId, relatedEntryId, purpose, purposeDescription and grantId, each a value or null; the grant.issued event is one such event (CLARIFY). |
| BH-HCP-064 | ARD-04, EQ-07 | After the Management Client wrote an entry and the Context Client queried it, the log shows a context.created event naming the entry by its id and a context.read event that discloses that id under the grant. |
| BH-HCP-065 | ARD-04, EQ-06, EQ-07 | The context.read event carries the retrievalId the query's answer carried, never the ref the client received, and never the query text. |
| BH-HCP-066 | GRV-09, GRV-05 | After the Management Client revokes a grant the log shows one grant.revoked event for it with the Management Client as initiator; a second revocation appends no second event. |
| BH-HCP-067 | GRL-02 | After the Context Client relinquishes its grant the log shows a grant.revoked event that names the client, not the Management Client, as initiator. |
| BH-HCP-068 | ARD-04 | Reading the log appends nothing: two reads in a row show the same events. |
| BH-HCP-069 | ARD-04 | A revision and a withdrawal of an entry by the Management Client appear in the log as a context.revised and a context.withdrawn event that name the entry by its id. |
| BH-HCP-070 | ARD-02 | The eventType filter returns only events of that type; a filter that matches nothing is a successful answer with an empty events list (CLARIFY). |
| BH-HCP-071 | ARD-02 | The category and client filters narrow the log: a category no event concerns, and a client that took part in no event, give an empty events list; the client of the grant and the category of the entry give events (CLARIFY). |
| BH-HCP-072 | ARD-02 | The log pages oldest first: limit 1 gives one event and a nextCursor; the cursor gives the next event; a page that holds the rest has no nextCursor (CLARIFY). |
| BH-HCP-073 | ARD-02 | A cursor the provider did not issue is refused with malformedRequest; a read with no cursor still succeeds. |
| BH-HCP-074 | ARD-02 | From and to are inclusive bounds on an event's timestamp: a range whose bounds are one event's timestamp holds that event; a range in the far future and one in the far past hold none (CLARIFY). |
| BH-HCP-075 | X-10, EQ-07 | A query re-delivered unchanged is answered with its original answer and appends no second context.read event (CLARIFY). |
| BH-HCP-076 | DSM-01 | A Context Client that presents its grant's token on disclosures/summary is refused with permissionDenied, and so is the Management Client presenting that token; the Management Client's own request succeeds (CLARIFY). |
| BH-HCP-077 | DSM-01, X-09 | A Context Client that sends disclosures/summary with no token (it is not the enrolled Management Client) is refused with permissionDenied (CLARIFY). |
| BH-HCP-078 | DSM-02 | The summary is computed from the log: before any disclosure it lists no client; after two queries it lists the client once, with its grant active, one distinct entry in two retrievals, and no notice on a grant that is not revoked. |
| BH-HCP-079 | DSM-03 | After a revocation the summary shows the grant revoked with its notice pending and notification none; after the client acknowledges the notice it shows the notice acknowledged and notification delivered. |
| BH-HCP-080 | GRD-08 | When the client acknowledges the revocation notice the log shows a revocation.notified event for that grant. |
| BH-HCP-081 | DSM-04 | The summary filters narrow it: a category no disclosure concerns, a date range in the far future and another client give no client; the client of the grant gives one; a cursor the provider did not issue is malformedRequest (CLARIFY). |
| BH-HCP-082 | GLS-01, GLS-05, GLS-06 | The Management Client's list shows the grant with a client name the person can recognize; after the revocation the default list is empty and the list for status revoked shows that grant revoked. |
| BH-HCP-083 | GLS-01, GLS-04 | With two grants held, a Context Client's list under its token shows only the grant its token was issued under, while the Management Client's list shows both (CLARIFY). |
| BH-HCP-084 | GRO-02, GRN-03 | Read-own carries directives as an empty list; after a renewal the new token reads the same grant. |
| BH-HCP-085 | GRO-03, GLS-06, GRL-02 | After the Context Client relinquishes its grant, a read-own under the old token is refused with hcp:invalidToken and the Management Client's list for status revoked shows the grant (CLARIFY). |
| BH-HCP-086 | X-17, X-16 | The provider advertises through trust-task-discovery the audit, summary and list versions it serves, by their exact Type URIs, and no version of those families that it does not serve (CLARIFY). |
| BH-HCP-087 | X-16 | A version of audit/read, disclosures/summary, grants/list and entries/get that the provider does not serve is refused with unsupportedVersion (CLARIFY). |
| BH-HCP-088 | X-16 | The provider serves each version of disclosures/summary and entries/get that it serves, and answers each in the version asked (0.1 and 0.2 of the summary; 0.1, 0.2 and 0.3 of get). |

## 2. The oracle

`src/adapters/reference/hcp-audit.ts` (the audit engine, with no import from `src/adapters/vti-hcp`) holds the log the provider appends to and serves `audit/read` 0.1 and `disclosures/summary` 0.1 and 0.2, with the filters (client, category, event type, from and to, inclusive), oldest-first paging with a cursor the provider issues, and the summary computed from the log. `hcp-entries.ts` and `hcp-provider.ts` append the events (grant.issued, context.created, context.read with its retrievalId and the disclosed ids, context.revised, context.withdrawn, grant.revoked with its initiator, revocation.notified), answer a duplicate delivery with the original answer, and serve trust-task-discovery 0.4 with the served versions. Each rule cites the specification line in a comment. Forty-six mutants (`HCP_T3_MUTANT_IDS`: 39 in the audit engine and 7 in the provider) each break one rule, with a probe per mutant in `test/hcp-audit.test.ts` that passes on the oracle and fails on the mutant. `HCP_BEHAVIOURAL_WATCH_T3` pairs each of the 29 scenarios with the mutants it must end `failed` for (50 pairs); `test/hcp-behavioural-audit.test.ts` runs every pair and checks every scenario ends as specified on the oracle and every tranche 3 mutant is watched.

## 3. What is not covered

Class E rows (not observable from the carrier, or not settled by the text) and rows left to a later tranche:

- Class E, not observable: the durability window of disclosure records (ARD-03), redaction of delegates and former delegates in an audit event, and, where a clock is needed, the validity of a cursor for 300 seconds (ARD-02), the retry schedule and abandonment of a revocation notice, which [47](47-hcp-behavioural-clock.md) covers (BH-HCP-161, 163 to 165); the cursor's refusal after its life is draft spec question 25, the legal-retention rules, a notice that is not owed (it depends on state the scenario cannot reach from the carrier), a date range read against a real clock (a scenario cannot set the provider's clock), `idConflict`.
- Class E, not settled: the members of an event's `data` for each event type, and the initiator of a relinquishment as a role (draft spec question 14); the version of discovery a provider advertises with and whether the list is exact (draft spec question 15); the precision at which `from` and `to` compare (draft spec question 13).
- Event types that need tasks of a later tranche: context.confirmed, restricted, recategorized, hardDeleted (their tasks are covered by [43](43-hcp-behavioural-entries.md), but their events are not read back here), imported, exported, shared (tranche 5), rule.set and directive.set (tranche 4), delegation.ended (VTI holds no delegation task).
- shares/report (SHR-*), the import ladder (import 0.2 else 0.1, which the oracle does not serve; tranche 5) and the get/revise ladder beyond the versions BH-HCP-087 and 088 name.
- The client-side class C rows, and rules that need a second client.

## 4. The VTI row

The provider row is "framework behaviour, in-process VTA over TSP/DIDComm" ([40](40-hcp-ceremonies.md)), never "VTI conforms". The harness actors (`src/adapters/vti-hcp`) build the documents for the audit, summary and discovery steps and a versioned list; `test/vti-hcp-audit.test.ts` checks each verifies and validates against the vendored payload schemas. VTI serves audit/read 0.1, disclosures/summary 0.1 and 0.2, and trust-task-discovery 0.4 and 0.3 (VTI's `vta-hcp` crate and its changelog at 08dcb6d7); only the delegations tasks are not offered.

Run `2026-12-20-vti-hcp-bh-tranche3` (VTI main, vta-service 0.110.0, the kept host binary): BH-HCP-060 to 088 end 26 completed, 1 ended as specified and 2 failed (074, 087); the 88 scenarios together end 64 completed, 20 ended as specified, 4 failed (007, 022, 074, 087), none skipped. The differences, each read against the text first: 007 differs from spec text (docs/42); 022 and 087 are unsettled (draft spec question 07: VTI answers `unsupportedVersion` to the Management Client, but refuses a Context Client's request for an unserved version as not in the access list); 074 is "suite may over-read the spec (under review)" (draft spec question 13: VTI reports whole seconds and compares at the stored precision). That is framework behaviour on these paths, nothing more. The spec questions (13 to 15 are new; DRAFT, NOT FILED) are in the run record's `draft-issues/spec-questions/`.
