# 49. HCP coverage: what the suite measures today

> **Status: draft proposal.** This is a draft proposal for discussion and review by the DTGWG (Trust over IP Decentralized Trust Graph Working Group). It is not an adopted or endorsed standard or test suite.

This page states what the HCP vectors cover, as separate labelled measures. It is not a league table and not a percentage of HCP covered: the measures count different things and are not added together. Dated results (PASS, CLARIFY, SKIP, failed counts per run) are not here. They are in the run records, `results/runs/<date>-<platform>-<label>/` (local working outputs, untracked), and in the generated `STATUS.md` and `results/README.md`, which `npm run regen` writes from them. Read [reading results](reading-results.md) first.

## 1. The measures

| Measure | What it counts | State |
|---|---|---|
| Schema (group `HCP`, `vectors/hcp/`) | Every pinned HCP payload schema, request and response, against the task force's valid and invalid examples. 43 task families, 54 task versions, all draft. Needs the adapter's `payloadValidate` capability. | 220 vectors in group `HCP`, including `HCP-REST-001` (the HTTPS door refuses an `hcp/*` task). |
| Behaviour (group `BH-HCP`, `vectors/bh-hcp/`) | Ceremony scenarios played against a provider through harness actors: refusals, security, state changes, read-back, time and transfer. See [42](42-hcp-behavioural-grants.md) to [48](48-hcp-behavioural-onescan.md). | 188 scenarios (BH-HCP-001 to 188). Every one of the 43 task families is exercised by at least one scenario (checked by script over the task slugs the scenarios send); 51 of the 54 versions are, the rest are schema-only. |
| Producer (group `EM-HCP`, `vectors/hcp-emit/em-hcp.json`) | Whether the documents a platform's builders emit validate against the schemas, one vector per task version. See [41](41-keyring-hcp-emit.md). | 54 vectors. |
| Reaction (group `RX-HCP`, `vectors/hcp-emit/rx-hcp.json`) | What a Management Client or approver shows and sends when it receives a provider's document. See [41](41-keyring-hcp-emit.md). | 40 vectors. |
| Ceremony (group `FC-HCP`) | The first whole ceremony against the provider ([40](40-hcp-ceremonies.md)). | Reported with the behavioural runs. |

### 1.1 Census rows (behavioural scenarios against the rules census)

A census of the rules the HCP specifications state was taken for the suite: 207 rows over 28 row-prefix blocks (the 43 families are grouped into those blocks), each row classed A (payload schema, one row standing for a family's versions), B (single request and answer), C (client or producer side), D (multi-step ceremony) or E (underspecified or not observable). Every BH-HCP scenario cites the rows it asserts on a `Census` line of its `spec` list.

Counted over the 180 non-A rows, as a recount against the census and the vectors of this tree: 127 are asserted by at least one BH-HCP scenario, 6 are partly asserted, 9 only by FC-HCP, RX-HCP or the HTTPS vector, and 38 by nothing. The 27 class A rows are carried by group `HCP`.

How to read the row figures:

- They are **census rows, not weighted rules, and not a percentage of HCP covered.** One row can stand for one sentence of a specification or for several rules (the transfer rows bundle several), and one class A row stands for every version of a family.
- The census extraction was a keyword scan of the specifications and did not extract every response member rule, so 207 may undercount the rules.
- "Asserted" means a scenario exists whose outcome depends on the rule. It does not say a platform passes it.
- The rows that nothing asserts are of three kinds: class C rows (the client's or producer's own handling, not observable at a provider; keyring covers three of them through RX-HCP), class E rows (not observable or not settled by the text; draft spec questions record them), and rows that need what the harness cannot drive (a second Context Client, a delegate, an operator the harness cannot name, control of the document id for replay).
- The transfer tranche ([46](46-hcp-behavioural-transfer.md)) cites finer sub-row ids than the census; the mapping used for the figures is in its "Census mapping" note. Two ids cited by the share report scenarios (SHR-03, SHR-04) are scenario-defined and not census rows.

## 2. Platform roles

The order is VTI, openvti-keyring, truststackers. Wording for the rows: VTI "framework behaviour, in-process VTA over TSP/DIDComm", never "VTI conforms"; openvti-keyring "logic over a shim carrier"; truststackers "real stack, in process".

| Platform | Role in HCP | What runs against it |
|---|---|---|
| VTI | The provider. | Group `HCP` (schema), `BH-HCP`, `FC-HCP` and `HCP-REST`, through the `vti-hcp` adapter and an in-process host. |
| openvti-keyring (openvti-keyring, the keyring) | Management Client and approver, not a provider. | `EM-HCP` and `RX-HCP`. `BH-HCP` needs a provider and has no adapter for keyring. Group `HCP` needs `validatePayload`, which keyring does not offer. |
| truststackers | No HCP role and no adapter in this suite. | Nothing; every HCP vector is not run (reach), not a failure. |

The reference provider (`src/adapters/reference/hcp-provider.ts` and its engines) is the measuring instrument, built from the specification text and not from VTI. Every BH-HCP scenario ends as specified against it and has at least one mutant of it that ends the scenario failed ([40](40-hcp-ceremonies.md) to [48](48-hcp-behavioural-onescan.md)). That shows the vectors are consistent and discriminating, not that any platform conforms.

## 3. Reach: what a platform may skip, and why

A SKIP is reach, never a pass and never a failure. The provider row of BH-HCP skips a scenario when the host cannot offer what the scenario needs:

| Reason | Scenarios | Why the platform cannot be driven |
|---|---|---|
| No test clock (`hcpTestClock`) | BH-HCP-153 to 166 ([47](47-hcp-behavioural-clock.md)) | VTI's HCP service reads the wall clock directly; the host has no seam to move it. The oracle has one. |
| No delegations task | BH-HCP-110 to 112 and 140; schema vectors HCP-014 to 021 | VTI holds no `delegations/*` task or handler; it writes delegations as an empty list inside an export. This is a task the platform does not offer, not a missing host route. |
| Onward sharing | The share report scenarios that need an onward-sharing grant ([48](48-hcp-behavioural-onescan.md)) | The VTA refuses every `grants/request` that asks for onward sharing at the pinned ref (08dcb6d7). |
| A second administrator or a site | The removal-notice scenarios that need a second Management Client key, and the fetch-request scenarios that need a site peer ([48](48-hcp-behavioural-onescan.md)) | The host registers only the two harness actors and has no route for either. |
| A held context (`hcpHeldContext`) | BH-HCP-103, 114, 115 | The host holds a context for every context a setting names (`POST /ctl/hcp/context`), so these run on VTI. A platform without that capability skips them. |

Skips are recorded per run with their reason in the run's `scenario-result.json`.

## 4. What this does not show

- That VTI, openvti-keyring or any platform conforms to HCP. The specifications are all draft; no result here is a verdict on them.
- Wire interoperability over a deployed network or mediator, real identity layers, screens, or a platform's own wire.
- Anything about rows no scenario asserts, the class C and class E rows above, or the three task versions only the schema group reaches.
- Behaviour that needs time, delegations, a second administrator or a site on a platform that cannot be driven to it (section 3).
- That a differing outcome is a defect: each is read against the specification text first and classed (differs from spec text, the suite may over-read the spec, or unsettled); draft spec questions record them and none is filed.
- Anything for truststackers.
