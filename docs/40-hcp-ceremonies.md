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

## 2. The scenarios

| Id | What it shows |
|---|---|
| FC-HCP-001 | A grant request is held (`trust-task-next-step`); the Management Client approves; the resubmission on the same thread gets the grant and the access token. |
| FC-HCP-002 | The Management Client writes an entry; the client queries it under the token and gets an `entries/query` response. |
| FC-HCP-003 | The Management Client revokes the grant and the provider answers. |
| FC-HCP-004 | After the revocation the client's query under the old token is refused with `hcp:invalidToken`. |
| FC-HCP-005 | The provider delivers `hcp/grants/revoked` to the client on its own carrier; the client acknowledges, and the acknowledgement is not answered. |
| FC-HCP-006 | The person declines; the resubmission on the thread is refused with `permissionDenied` and no grant is issued. |

They mirror steps 2 to 6 of the task force's demo (`examples/hcp-demo-ts/SCENARIO.md`). Each step cites the task's specification (vendored under `vectors/imported/hcp`, pinned in its `PROVENANCE.json`). Where a step relies on VTI behaviour that is not specification text, the scenario's `spec` list says so in a line that starts "Not spec text": the person's decision travels as `task-consent/request` and `task-consent/decision` 0.2; the Management Client is the configured `[hcp] management_client` key, not a management access token; the Management Client's `hcp/entries/create` carries no token. Those are class D (a deployment's configuration or a platform mechanism), and the run's draft spec questions list them.

Vector `HCP-REST-001` (suite `vectors/hcp`, file `hcp-rest.json`, group `HCP-REST`) is a plain `send`: `hcp/grants/revoke` 0.1 over the HTTPS door is refused with `permissionDenied` and revokes nothing. No HCP task text states the refusal, so the vector is a CLARIFY (spec-silent): it records VTI's documented behaviour (hcp/* is accepted only over TSP or DIDComm), not a specification rule. A SKIP is reach, never a pass.

## 3. What it does not show

The mediator and the deployment (an in-process test mediator), the real identity layer (the agent is a test `did:webvh` served from the VTA's and the mediator's resolver caches), Keyring or any wallet, and the HCP specifications themselves. The scenarios say nothing about the value of a disclosed entry (the runner's checks read types, codes and counts). The reference oracle has no HCP provider: the ceremonies have no oracle and `HCP-REST-001` skips against it; `test/vti-hcp.test.ts` runs the scenarios against a small in-memory stand-in (test only, not an oracle of the specifications) to show they are playable and that a provider that ignores a revocation, or sends no notice, ends FC-HCP-004 or FC-HCP-005 `failed`. The fixed-message `permissionDenied` rule (one message whatever the reason) needs two provider states and has no vector or oracle rule yet.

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
