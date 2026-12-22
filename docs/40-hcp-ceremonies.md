# 40. HCP ceremonies and the VTI HCP row (group FC-HCP, vector HCP-REST-001)

> **Status: draft proposal.** This is a draft proposal for discussion and review by the DTGWG (Trust over IP Decentralized Trust Graph Working Group). It is not an adopted or endorsed standard or test suite.

Group FC-HCP is a ceremony family (docs/25, docs/26) for the Human Context Protocol trust tasks (`hcp/*`, framework 0.6.0, every specification status draft): a Context Client asks a provider for a grant, the person's Management Client approves, the client queries under the token, the Management Client revokes, the old token is refused and the provider notifies the client. The row that runs it is "framework behaviour, in-process VTA over TSP/DIDComm", never "VTI conforms". Outcomes are evidence of kind `complete-ceremony`: one provider, one carrier set, one date. They are never conformance counts and are never added to a PASS total.

## 1. What runs

| Part | What it is |
|---|---|
| Provider (slot `P`, role `provider`) | VTI's own VTA (router, dispatcher, stores, the `vta-hcp` provider and its audit index) in the in-process Rust host (`src/adapters/vti-inprocess/rust`), built with the `hcp` feature and run with `VTI_INPROCESS_TRANSPORTS=1`: an embedded test mediator, a `did:peer:2` VTA identity and the production inbound loop. |
| Context Client (slot `C`, role `client`) | A harness actor: a `did:webvh` test identity (key `[0xa1; 32]`) with a TSP session to the mediator and a TSP relationship with the VTA (TSP section 7.2.2). |
| Management Client (slot `K`, role `manager`) | A harness actor: a `did:key` (key `[0x4b; 32]`) with a DIDComm session. The provider is told it is the Management Client by the trigger `hcp.configure` (capability `trigger.hcpSetup`). |
| Carrier | The host only carries bytes (`/ctl/hcp/*` routes). Every document is built and signed in TypeScript (`src/adapters/vti-hcp/documents.ts`, the suite's own proof code): `authentication` for requests, `assertionMethod` for the consent decision. The scenario runner relays each document an actor built to the provider; the provider's `send` hands it to the host, which carries it over the actor's own carrier (agent: TSP, Management Client: DIDComm) and returns the answer, which the runner relays back. What reaches an actor on the wire on its own (the VTA's consent request, the revocation notice) is read from the actor's own mediator inbox, not from the VTA's push records. |

Platforms: the provider row is VTI's. The keyring (tessero-keyring) takes the Management Client role in FC-HCP-101 to 103 ([41](41-keyring-hcp-emit.md)). truststackers has no HCP role or adapter in this suite, so the HCP groups are reach (not run) for it, not a failure; no HCP code was found in its repositories at the commits recorded in `platforms.md`, and its own code is not measured for HCP.

## 2. The scenarios

| Id | What it shows |
|---|---|
| FC-HCP-001 | A grant request is held (`trust-task-next-step`); the Management Client approves; the resubmission on the same thread gets the grant and the access token. |
| FC-HCP-002 | The Management Client writes an entry; the client queries it under the token and gets an `entries/query` response. |
| FC-HCP-003 | The Management Client revokes the grant and the provider answers. |
| FC-HCP-004 | After the revocation the client's query under the old token is refused with `hcp:invalidToken`. |
| FC-HCP-005 | The provider delivers `hcp/grants/revoked` to the client on its own carrier; the client acknowledges, and the acknowledgement is not answered. |
| FC-HCP-006 | The person declines; the resubmission on the thread is refused with `permissionDenied` and no grant is issued. |

They mirror steps 2 to 6 of the task force's demo (`examples/hcp-demo-ts/SCENARIO.md`). Each step cites the task's specification (vendored under `vectors/imported/hcp`, pinned in its `PROVENANCE.json`). Where a step relies on VTI behaviour that is not specification text, the scenario's `spec` list says so in a line that starts "Not spec text": the person's decision travels as `task-consent/request` and `task-consent/decision` 0.2; the Management Client is the configured `[hcp] management_client` key, not a management access token; how the Management Client is enrolled (the specifications say only that an enrolled Management Client's `hcp/entries/create` and `hcp/grants/revoke` are authenticated by their proof, question 56, pending HCP confirmation). Those are class D (a deployment's configuration or a platform mechanism), and the run's draft spec questions list them.

Vector `HCP-REST-001` (suite `vectors/hcp`, file `hcp-rest.json`, group `HCP-REST`) is a plain `send`: `hcp/grants/revoke` 0.1 over the HTTPS door is refused with `permissionDenied` and revokes nothing. No HCP task text states the refusal, so the vector is a CLARIFY (spec-silent): it records VTI's documented behaviour (hcp/* is accepted only over TSP or DIDComm), not a specification rule. A SKIP is reach, never a pass.

## 3. The reference provider (the oracle) and what the scenarios show

The HCP provider role has an independent oracle: `src/adapters/reference/hcp-provider.ts` is a pure TypeScript model of the provider, and `hcp-reference.ts` wraps it as the provider slot `P` and as the control routes the two harness actors call, so every FC-HCP scenario runs in process with no host binary. The model implements only rules that a specification text states; each is cited in the code next to the check (the specifications under `vectors/imported/hcp`, and the framework SPEC.md). It serves every pinned HCP task at the pinned latest version and the older versions the version ladders need, not only the five tasks of the first ceremony (grants/request, entries/query, entries/create, grants/revoke and grants/revoked).

| Rule | Where it is stated |
|---|---|
| A new request is held and answered with `trust-task-next-step` (resubmit); a further next step while the person has not decided; no second request to the person for a held thread | grants/request, Holding while the person decides, rules 1 to 4; SPEC 8.6 |
| A document on a held thread from another issuer, a resubmission after the hour of approval, a decline, an expired hold and any later resubmission on an ended thread are `permissionDenied`; a resubmission whose payload differs is `malformedRequest`, the held request unaffected | grants/request, rules 3, 4 and 6, Errors, After approval |
| The person's decision is accepted only from the party the referral named, bound to it by challenge and digest; a decline ends in a denial, never a grant | SPEC 4.13.3 rule 2 |
| Within the hour a resubmission gets the same grant and a newly issued token, never a second grant; after the grant is revoked, `permissionDenied` and no token | grants/request, After approval |
| A query is judged on every request: an unknown token, or a token of a revoked or ended grant, is `hcp:invalidToken` (retryable false); a token presented by a client other than the one it was issued to, a purpose or category outside the grant, are `permissionDenied`; a disclosure withholds `id`, `subject` and `record`, honours `maxEntries` and carries `directives` | entries/query, Authorization, Response, Errors, The access token (question 2 and 22 readings, pending HCP confirmation) |
| An entry written without a token is accepted only from the enrolled Management Client; with a token it must be a category the grant lets the caller write | entries/create, Authorization (question 56, pending HCP confirmation) |
| Only the enrolled Management Client revokes; an unknown grant is `permissionDenied`; revoking an already-revoked grant succeeds with no second notice; a Context Client token is refused | grants/revoke, Authorization, Repeated requests |
| The revocation notice (`hcp/grants/revoked`: noticeId, grantId, revokedAt) is owed only if the client holds entries disclosed under the grant; the client's acknowledgement is the empty response and is not answered | grants/revoke, Revocation rules; grants/revoked, Delivery rules, When a notice is sent, Response |
| Every `permissionDenied` carries one fixed `message`, whatever the reason (a decline, an unknown grant, a wrong sender, a token of another client, an out-of-scope purpose) | the Errors tables of the four tasks; SPEC 8.2.1 |
| A document not addressed to the provider is `wrongRecipient`; a missing proof is `proofRequired`, a failing one `proofInvalid`; an unknown task is `unsupportedType`; a payload that fails the pinned schema is `malformedRequest` | SPEC 7.2 items 5 and 10, 4.7; the four tasks' proof requirements |

Not rules of the oracle, and so never a verdict of it: how the person decides (here a `task-consent/decision` from the configured Management Client), how the Management Client is enrolled (`hcp.configure`), the relevance method of a query (a lexical match; the specifications leave the method to the provider and declare it in `minimization.method`), the lifetime of a hold (provider policy), the form of the token, retries of the notice, the duplicate-execution record and the audit events. These stay in the VTI-behaviour class D (section 2). The `subjectHint` an unresolvable person is held and then refused the same way a decline is (grants/request, Finding the person): the model serves one person and ignores the hint, so that rule is not exercised. The notice's disclosure condition is specification text (grants/revoke and grants/revoked, as cited above); what the run records as VTI's own is that the scenario has to write and query an entry first.

Independence. The model imports nothing from `src/adapters/vti-hcp` or any VTI adapter: its type URIs, messages, identities, key registry and every verdict are its own, and `test/hcp-oracle.test.ts` fails if either file imports a path naming `vti`. The harness actors (`HcpActor`, class D) build the documents in both rows; they are the input of the provider under test, not part of the oracle. The oracle answers over its own signed documents and uses the suite's proof code and the vendored payload schemas for the checks, which are shared with every other group.

Mutants. `HCP_PROVIDER_MUTANTS` has 24 deliberate defects of the model, one per rule (token accepted after a revoke, notice not sent, notice sent with no disclosure, a second notice on a repeat revoke, the `permissionDenied` message varying with the reason, a held request resubmitted with another payload accepted, scope not enforced, a decision accepted from anyone, a decline that still grants, and the others named in the file). `test/hcp-oracle.test.ts` carries a probe for each that passes on the oracle and fails on the mutant. `HCP_CEREMONY_WATCH` names the mutants a scenario ends `failed` for, and the generator writes that list into each scenario's citations ("Oracle mutants that end this scenario failed"): every scenario starts with the held request, so `grantWithoutHold` and `holdAsError` end all six; `revokedTokenStillWorks` ends FC-HCP-004, `noNotice` FC-HCP-005, `declinedStillGrants` and `declineAsNextStep` FC-HCP-006. A rule no ceremony step probes (a wrong sender, an out-of-scope purpose, a second grant) is caught by its model probe only.

`test/vti-hcp.test.ts` runs the harness actors against the oracle to show the scenarios are playable and that the actors build documents that verify with the suite's proof code.

What the VTI row does not show: the mediator and the deployment (an in-process test mediator), the real identity layer (the agent is a test `did:webvh` served from the VTA's and the mediator's resolver caches), Keyring or any wallet, and the HCP specifications themselves. The scenarios say nothing about the value of a disclosed entry (the runner's checks read types, codes and counts). The oracle is in process only: `HCP-REST-001` (a plain `send` over the HTTPS door) still skips against the reference adapter. The fixed `permissionDenied` message is an oracle rule and a mutant, and is checked by a model probe over seven refusals; no vector or scenario step compares the message across two provider states yet, so the VTI row does not test it.

## 4. How to run

Build the host with the `hcp` feature (see the header of `src/adapters/vti-inprocess/launcher.ts`: `VTI_HOST_FEATURES=hcp`; a cold build needs about 9 GB of memory and 10 minutes with three cargo jobs), then, with `VTI_INPROCESS_BIN` naming the binary and `VTI_ROOT` the VTI export it was built from (version text only):

```
npm run ceremony -- --scenarios vectors/ceremony-scenarios --scenario FC-HCP-001 \
  --participant 'P=module:src/adapters/vti-hcp/index.ts?role=P&ceremony=1' \
  --participant 'C=module:src/adapters/vti-hcp/index.ts?role=C' \
  --participant 'K=module:src/adapters/vti-hcp/index.ts?role=K' --reuse --out <run folder>
npm run suite -- --adapter module:src/adapters/vti-hcp/index.ts --vectors vectors/hcp --out <run folder>
```

One host process is shared by the three participants and stopped when the process ends. `VTI_HCP_CONTROL_URL` names a host that is already running instead.
