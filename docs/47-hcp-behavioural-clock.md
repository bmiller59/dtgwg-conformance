# 47. HCP behavioural scenarios: the rules that need a moving clock (group BH-HCP, BH-HCP-153 to 166)

> **Status: draft proposal.** This is a draft proposal for discussion and review by the DTGWG (Trust over IP Decentralized Trust Graph Working Group). It is not an adopted or endorsed standard or test suite.

The sixth tranche of group BH-HCP ([42](42-hcp-behavioural-grants.md), [43](43-hcp-behavioural-entries.md), [44](44-hcp-behavioural-audit.md), [45](45-hcp-behavioural-governance.md), [46](46-hcp-behavioural-transfer.md)) covers the rules that depend on time: a hold that lapses, the hour after approval, `electBy` and the election, a grant's own expiry (its token, its status, its renewal and its revocation), the retries and the abandonment of a revocation notice, the validity of an audit cursor and the life of a staged transfer. A scenario cannot wait an hour, so each moves the provider's clock. The scenarios are scenario outcomes, never conformance counts, and a SKIP is reach, not failure.

## 1. The test clock

A new ceremony step, `clock`, moves one participant's clock: `{ "by": "P", "advanceMs": 1800000 }` moves it forward by that much, and `{ "by": "P", "toInstant": { "$received": ... }, "offsetMs": -60000 }` sets it to an instant a document stated (the `electBy` in a next step's hint, a grant's `expiresAt`, a transfer's `expiresAt`) plus the offset, one second after by default, so a scenario waits for the instant the provider itself named and not for a lifetime it cannot know. The runner calls the participant's `advance` or `setClock` (adapter contract); it never moves a clock backwards. A provider that moves its clock offers the optional capability `hcpTestClock`; every scenario of this tranche lists `optional:hcpTestClock` among the provider's `requires`, so a provider that does not offer it is skipped with the reason `needs a test clock` (reach, never failure). Two checks were added for this tranche: `received` takes `atLeast` (a notice retried until it is acknowledged) and `agree` takes `atMost` (two instants, the first not after the second: a renewed token never outlasts its grant).

The harness actors (the Context Client and the Management Client) keep the real clock and stamp their documents with it; only the provider's clock moves, so a document the provider reads after the clock moved carries an earlier time than the provider's own, and the oracle accepts it.

## 2. The scenarios

| Id | Census rows | What it shows (the provider's answer) |
|---|---|---|
| BH-HCP-153 | GRQ-07 | A held request whose hold has lapsed is refused with permissionDenied on the next resubmission, the same refusal as a decline. |
| BH-HCP-154 | GRQ-12 | Within the hour after the first response a resubmission gets the same grant and a new token; after the hour it is refused with permissionDenied. |
| BH-HCP-155 | GEL-04, GRQ-09 | An election that arrives after electBy is refused with hcp/grants/elect:electionClosed and the grant's id, and the grant was issued temporary with election none. |
| BH-HCP-156 | GEL-04, GEL-01 | An election that arrives a minute before electBy is accepted: the grant is persistent and the response says election persistent. |
| BH-HCP-157 | X-05, GLS-06 | After the grant's expiresAt its token is refused with hcp:invalidToken and the Management Client's list shows the grant as expired. |
| BH-HCP-158 | GRN-02 | The client renews its grant after the grant's expiresAt: refused with hcp/grants/renew:grantExpired, and the grant is not renewed. |
| BH-HCP-159 | GRN-03 | A renewal a minute before the grant ends gets a token that does not outlast the grant. |
| BH-HCP-160 | GRV-06 | The Management Client revokes a grant that has expired: the revocation succeeds, the grant stays expired, the log holds no grant.revoked event and the client is sent no notice. |
| BH-HCP-161 | ARD-02 | An audit cursor is still accepted 299 seconds after the provider issued it. |
| BH-HCP-162 | XFR-04, EXI-05 | Once a staged export's expiresAt has passed the provider refuses the next get-chunk (terminalState, or notFound for a transfer it no longer remembers) (CLARIFY). |
| BH-HCP-163 | GRD-03 | A revocation notice the client does not acknowledge is delivered again, at least 5 attempts over at least an hour, each carrying the same noticeId (CLARIFY). |
| BH-HCP-164 | GRD-03 | A revocation notice the client acknowledged is not delivered again, however long the provider waits. |
| BH-HCP-165 | GRD-03, GRD-08 | A revocation notice never acknowledged is abandoned, and the log then holds one revocation.notified event for it. |
| BH-HCP-166 | GRQ-09, GEL-04 | When electBy passes with no election the next resubmission gets the grant issued temporary with election none, and a later election is refused with hcp/grants/elect:electionClosed naming that grant. |

## 3. The oracle

The reference provider (`src/adapters/reference/hcp-provider.ts`, with `hcp-reference.ts` for the clock) reads its time from one clock the test moves: `HcpOracle.advanceClock` and `setClockTo`, offered to the runner as the provider's `advance` and `setClock` and advertised as `hcpTestClock`. Moving the clock also lets the provider act on its own: `tick` makes the further delivery attempts of a revocation notice that is still not acknowledged, at 1, 3, 7, 15 minutes and so on after the first (exponential backoff, at least five attempts over more than an hour, none after 24 hours), each a new document with a fresh `id` and the time of that attempt as its `issuedAt`, carrying the notice's thread and payload unchanged; it stops at the first acknowledgement; and at 24 hours without one it abandons delivery and records `revocation.notified`. An election that arrives after `electBy` is `electionClosed` whether or not a resubmission had already issued the grant temporary. The audit cursor is kept 15 minutes (the specification asks for at least 300 seconds) and a transfer ends at its `expiresAt` (30 minutes here, the provider's own choice). Each rule cites its specification line in the code.

There are 17 mutants (`HCP_CLOCK_MUTANT_IDS`), one per rule, each with a probe in `test/hcp-clock.test.ts` that passes on the oracle and fails on the mutant. Each of the 14 scenarios is paired to the mutants that must end it failed (`HCP_BEHAVIOURAL_WATCH_T6`), and `test/hcp-behavioural-clock.test.ts` runs every pair and the skip of every scenario on a provider with no test clock. One mutant has no scenario, only the model probe: `noticeRetriedPast24h` (it needs the time of each attempt compared with the first, which a scenario cannot read).

## 4. What is not covered

Class E rows (not observable from the carrier, or not settled by the text), each recorded here with its reason:

- **The sliding window of a transfer** (a chunk request that extends `expiresAt` under a ceiling fixed at the start): the specification takes the rule from `backup/initiate-export` (the `chunkedTrustTask` algorithm), which is not among the vendored specifications, so the exact extension and ceiling cannot be read here (draft spec question 24). BH-HCP-162 asserts only that a transfer is refused once the `expiresAt` it stated has passed, with no earlier chunk request to extend it.
- **A decision that arrives after the hold lapsed**: the text says the next resubmission is refused, and is silent on whether a late approval is accepted or discarded (draft spec question 23); no scenario sends one.
- **The lifetime of the hold, the post-approval window's upper bound, a cursor's life beyond 300 seconds and a transfer's life**: provider policy. The scenarios move the clock far past the policy (a week for a hold) or to an instant the provider stated, and assert nothing about how long the provider keeps any of them (draft spec question 25 asks that a cursor's refusal after its life be fixed).
- **A fresh `issuedAt` and `id` on each notice attempt** (grants/revoked, Retries, pending HCP confirmation, question 16): the documents are read as a client reads them, but a scenario compares payload members only, so the `issuedAt` of each attempt is checked by the model probe and not by a scenario; BH-HCP-163 carries the CLARIFY line.
- **No attempt more than 24 hours after the first** (`noticeRetriedPast24h`), and the exact moment of abandonment: the first needs each attempt's time, the second is the provider's within the 24-hour bound.
- **`unavailable` with `retryAfter` and a rate-limit window**: the text states no time for the provider's own rate limit (`retryAfter` is the provider's); the VTI host has a manual operation-budget clock that the runner already advances for its own rate limits. Not provokable from the carrier.
- **The removal delay of another key** (`hcp/management-client/keys`, at least one hour): needs a second administrator the harness does not have, as in [45](45-hcp-behavioural-governance.md).
- **A delegation's end that expires its grants** is read at the moment of the end (BH-HCP-112); the natural expiry of a grant under it is the same rule as BH-HCP-157.

## 5. The VTI row

The provider row is "framework behaviour, in-process VTA over TSP/DIDComm" ([40](40-hcp-ceremonies.md)), never "VTI conforms". The VTI host's HCP carrier has a manual clock for its operation budget only (`/ctl/hcp/clock`, which the adapter moves to wait out a rate limit); grants, holds, transfers and cursors run on the host's real time, and the adapter's `setClock` and `advance` do nothing. It does not offer `hcpTestClock`, so every scenario of this tranche is skipped there with the reason `needs a test clock`: reach, not failure.

Run `2026-12-20-vti-hcp-bh-tranche6` (VTI main, vta-service 0.110.0, the kept host binary, not rebuilt): BH-HCP-153 to 166 are all skipped with the reason `needs a test clock`; the 166 scenarios together end 112 completed, 28 ended as specified, 5 failed and 21 skipped. The five failures are the earlier ones (BH-HCP-007, 022, 074, 087, 152), unchanged; no new difference. A first run of the tranche ended four of the new scenarios failed with a rate-limited discovery query (HTTP 429), a harness limit and not a result about VTI: the in-process adapter now waits out a rate-limited discovery query, as it does for its other reads. A host route that moves the provider's time would let the VTI row play these scenarios; the host was not rebuilt.

How a platform row reads: a platform that can move its provider's clock offers `hcpTestClock`, implements `advance` and `setClock` on its adapter, and the scenarios run; a platform that cannot shows them as skipped (reach) and says why. A platform that sets its own lifetimes for the hold, the election, the notice and the cursor reads those from what it stated (`electBy`, `expiresAt`), as the scenarios do.
