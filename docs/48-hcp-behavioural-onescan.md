# 48. HCP behavioural scenarios: the four families a single scan reaches (group BH-HCP, BH-HCP-167 to 187)

> **Status: draft proposal.** This is a draft proposal for discussion and review by the DTGWG (Trust over IP Decentralized Trust Graph Working Group). It is not an adopted or endorsed standard or test suite.

The seventh tranche of group BH-HCP ([42](42-hcp-behavioural-grants.md) to [47](47-hcp-behavioural-clock.md)) covers the four task families the earlier tranches left out, all of which the person's one scan reaches: `hcp/shares/report` (a Context Client reports an onward share), `hcp/management-client/removal-notice` (the provider tells a Management Client key, and the target, of a removal), and the pair `hcp/grants/fetch-request` and `hcp/grants/issued` (the Management Client asks the provider to fetch a site's request, and the provider pushes the grant to the site). The rules come from the HCP rule census (families SHR, MCL, GFR and GIS) and from the task-force specifications under `vectors/imported/hcp/specs/hcp/`. As in the other tranches, a scenario outcome is a scenario outcome, never a conformance count, and a skip is reach, not a pass.

## 1. The scenarios

| Id | Census rows | What it shows (the provider's behaviour) | Needs |
|---|---|---|---|
| BH-HCP-167 | SHR-01 | A share reported under a grant with no onward sharing is refused with permissionDenied, and the log holds one `context.shared` event with permitted false. | |
| BH-HCP-168 | SHR-01 | A share with an organization outside the grant's domains is refused and recorded with permitted false. | onward sharing |
| BH-HCP-169 | SHR-01 | A share for a purpose outside the grant's purposes is refused and recorded with permitted false. | onward sharing |
| BH-HCP-170 | SHR-01 | A share of an entry never disclosed to the client is refused and recorded with permitted false (the report is not proof). | onward sharing |
| BH-HCP-171 | SHR-02 | A share the grant allowed is answered with the empty object and recorded once with permitted true. | onward sharing |
| BH-HCP-172 | SHR-03, X-06 | The Management Client presenting the client's token on a share report is refused with permissionDenied and nothing is recorded (CLARIFY, question 22). | |
| BH-HCP-173 | SHR-04, X-05 | A share reported under a revoked grant is refused with hcp:invalidToken and nothing is recorded (CLARIFY, question 2). | |
| BH-HCP-174 | MCL-05 | A listed key asks to remove another: the requester and the target are each told `requested`, with one `noticeId`, and acknowledge (CLARIFY, question 84). | second key |
| BH-HCP-175 | MCL-05, MCL-07 | The removal is cancelled: both are told `cancelled`, `cancelledBy` is present, and the `noticeId` is fresh for the event and the same for both recipients. | second key |
| BH-HCP-176 | MCL-05 | After the delay the target has left the list, and both are told `applied`. | second key, clock |
| BH-HCP-177 | MCL-05 | The configuration names the Management Client while a removal is pending, then stops: the target is told `held`, then `resumed`. | second key |
| BH-HCP-178 | GFR-01 | A Context Client asking the provider to fetch a request (leg A) is refused with permissionDenied; nothing is held. | |
| BH-HCP-179 | GFR-02 | The Management Client's leg A without `sitePeerDid` is refused with malformedRequest. | |
| BH-HCP-180 | GFR-04 | No Management Client named and two candidates: `managementClientNotConfigured`, reason ambiguous, `setWith` the set task. | second key |
| BH-HCP-181 | GFR-04 | The site hands over nothing under the code's requestId: `notFetched`, retryable true. | site |
| BH-HCP-182 | GFR-03, GFR-06, GIS-01 | The site's offer is fetched and held as the site's own; leg A answers with the thread only; no next step goes to the site; once the person approves, the grant is pushed to the site, which acknowledges. | site |
| BH-HCP-183 | GFR-03 | The same code scanned twice: the second fetch is `notFetched`, and the person is asked once. | site |
| BH-HCP-184 to 186 | GFR-05 | A fetched request signed by another party, addressed to another party, or with a proof that does not verify is refused with invalidRequest; nothing is held and the person is not asked. | site |
| BH-HCP-187 | GIS-01 | The person declines a fetched request: nothing is pushed, and the site's resubmission is permissionDenied. | site |

"Needs" names the optional capability a provider declares for the scenario to run: `hcpOnwardSharing` (a provider that takes an `onwardSharing` request), `hcpSecondManager` (a second Management Client key the harness can enrol), `hcpFetchSite` (a site the provider can fetch a request from) and `hcpTestClock` ([47](47-hcp-behavioural-clock.md)). A provider without it shows the scenario as skipped, with the reason.

## 2. The harness

Four actor kinds are new, in `src/adapters/vti-hcp/adapter.ts`: `shares-report`, `removal-ack` (acknowledges the notice of a named event on the notice's own thread), `fetch-request` (leg A), `site-offer` (the site signs the `hcp/grants/request` it is ready to make, addressed to the provider, and offers it under the code's `requestId`) and `issued-ack`. The provider's `hcp.admin` trigger enrols the Context Client's key as a second administrator, so it can be listed as a second Management Client key. Leg B cannot be played by an actor over the carrier (the runner is sequential and leg A returns only after leg B ends), so the site's side is modelled as an offer registered with the oracle (`hcp/site-offer`); a provider that cannot be driven this way does not declare `hcpFetchSite`.

## 3. The oracle

`src/adapters/reference/hcp-onescan.ts` (the share report and the fetch and push rules), `hcp-governance.ts` (the removal notice, with the removal applied or lapsed when the clock reaches it, and held and resumed when the configuration changes) and `hcp-provider.ts` (the fetch, the hold and the push). There are 10 share mutants, 15 fetch and push mutants (`HCP_FETCH_MUTANTS`) and 14 removal-notice mutants (`HCP_RN_MUTANTS`), each with a probe in `test/hcp-onescan.test.ts`, `test/hcp-fetch.test.ts` or `test/hcp-removal-notice.test.ts` that passes on the oracle and fails on the mutant. Each scenario is paired to the mutants that must end it failed (`HCP_BEHAVIOURAL_WATCH_T7`) and `test/hcp-behavioural-onescan.test.ts` runs every pair. Seven mutants only a probe can catch (what a scenario cannot compare: the log's entry names, the log's initiator, a notice sent to a Context Client when the scenario has no third actor, a fresh delay at the second, a held removal applying, the leg B payload and a second grant) are listed in that test.

## 4. What is not covered

- **The leg B response's own proof** (fetch-request, Holding the fetched request, item 1): the model takes the site's offer as the site's answer, so only the fetched request's proof, type, recipient and issuer are checked.
- **Retries of the pushed grant and of a removal notice** (grants/issued Delivery 3; removal-notice Delivery 5), and the client's side of both (GIS-02, MCL-07): a notice's retry needs the notice thread's clock, and the client side is the Context Client's or listed key's own handling (see section 6).
- **The `lapsed` reasons and `cancelled` by a replacement**: the suite could not construct a request sequence that reaches them (draft spec question 28); the oracle implements `requesterNotListed` and `lastKey` on a model probe only.
- **A site the provider does not know** on leg A (draft spec question 27), and where `permitted` sits in a `context.shared` event (draft spec question 26).
- **An onward-sharing request on VTI** (see section 5).

## 5. The VTI row

The provider row is "framework behaviour, in-process VTA over TSP/DIDComm" ([40](40-hcp-ceremonies.md)), never "VTI conforms". Run `2026-12-21-vti-hcp-bh-families` (VTI main at 08dcb6d7, vta-service 0.110.0, the kept host binary, not rebuilt): the 21 scenarios BH-HCP-167 to 187 end 3 completed, 2 ended as specified, 16 skipped and 0 failed. The five that ran agree with the scenarios: the share report with no onward sharing, the token binding and the revoked token (167, 172, 173), and the two leg A refusals a Context Client's and a Management Client's mistake get (178, 179). The others are skipped, reach, each with its reason: the scenarios that need an onward-sharing grant (VTA 08dcb6d7 refuses every `grants/request` that asks for onward sharing), a second Management Client key or a site the provider can fetch from (the unchanged host registers only the two actors and has no route for either). The first run of BH-HCP-181 ungated ended in a harness wait of the host (`no answer: didcomm transport error: timeout`) before the VTA's 30 s leg B bound; it is now gated on the site and the attempt is kept as evidence in the run folder. No difference from a scenario was observed. See the run's `issues-vti.md`.

## 6. Keyring

Read-only, from the suite's keyring notes ([41](41-keyring-hcp-emit.md)), `vectors/hcp-emit/` and the tessero-keyring source: none of the four can be observed on keyring today. `grants/issued` and `shares/report` belong to the Context Client role, which keyring (the Management Client and approver) does not hold; `management-client/removal-notice` is named nowhere in keyring (the only removal notice in its source is the community's `vtc/members` one, a different task); and the `grants/fetch-request` sender is not built: keyring's own vector test for the one-scan code (`hcpFetchVector.test.ts`) says it waits for a VTI release and asserts only that the code is not read as a connect code. The EM-HCP vectors for the four (EM-HCP-030, 031, 046 and 051) are unassigned for keyring: it emits none of them. They become observable when the sender and the notice handling are built.
