# The vector record, modes and reaches

> **Status: draft proposal.** This is a draft proposal for discussion and review by the DTGWG (Trust over IP Decentralized Trust Graph Working Group). It is not an adopted or endorsed standard or test suite.

Every vector and every ceremony scenario carries a record of fields beyond its steps. This page defines them, and the mode and reach vocabulary two of them use. The vocabulary comes from the public interoperability framework note (supporting note for the DTGWG discussions 35 and 36, gist 6410a258b208913d4abaaa4f8d1f13ba, file `interop-framework.md`); that note is the source and is where it is discussed. The schemas are `schema/tt-conformance-vectors-0.1.schema.json` and `schema/tt-ceremony-scenarios-0.1.schema.json`; the code is `src/vectors/record.ts`.

## Fields

| Field | Required | Meaning |
|---|---|---|
| `unit` | yes | `operation` (a single validation operation), `exchange` (a Trust Task exchange) or `boundary` (a boundary crossing). Results at a finer unit roll up into a coarser one; the roll-up rule is not written yet. A vector is `operation` and a ceremony scenario is `exchange` unless it says otherwise. |
| `mode` | yes | `move`, `grant`, `sync`, `coordinate` or `unassigned`. |
| `reach` | yes | `pair`, `community`, `federation`, `network` or `unassigned`. |
| `claim_ceiling` | yes | `implemented`, `demonstrated-one-pair` or `needs-human-evidence`. The most a passing result can claim: a fixture cannot show that people can reach or gain from an outcome, which is the third value. Default `implemented`. |
| `expected_result` | yes | `works`, `blocked-technology`, `blocked-policy`, `needs-agreement`, `indeterminate` or `unassigned`: one of the five results. It is derived only where the vector's own expectations map onto a result by wire form: every expected step a success reply is `works`; every one a `trust-task-next-step` is `needs-agreement`. A refusal does not say whether the cause is technology or policy, so every other vector is `unassigned` until someone assigns it. Readers tolerate values they do not know. |
| `blocked_contract` | no | On a blocked result only: the layer and the contract that failed. |
| `marker` | no | A qualifier on the expected result, for example `negotiable` or `bindings-disagree`. |
| `surfaced_result` | no | What a person or downstream system is shown, kept apart from the determined result: `{ "check_state": ... }`, with `checked-failed`, `could-not-check` or `checks-disagree`. Readers tolerate check states they do not know. |
| `human_evidence_note` | no | Where the machine-checkable part of a surfaced result ends and what only evidence from people can show. |

`unassigned` is an explicit value, not a gap: `mode` and `reach` are not derivable from a vector's steps, so they are never guessed. A vector keeps `unassigned` until its mode and reach have been assigned for its ceremony. Every vector in the suite is `unassigned` for both today. `expected_result` is `unassigned` wherever it is not derivable in the way described above.

The suite's validator checks its own files against the listed values. A reader of a record from another producer tolerates enumerated values it does not know.

`whose_outcome` (a person in their circumstances, as distinct from a role) is reserved and not yet defined. It is not a schema field, and the validator rejects it, so no file carries a half-settled meaning for it.

## Modes and reaches

Modes classify interaction behaviour. Reaches classify the governance relationship across which that behaviour is exercised. Layers classify what is agreed. A vector records both its mode and its reach, and any mode can occur at any reach: messaging between two parties that share nothing is Coordinate at Pair reach.

### Reaches

Defined by governance structure, not by count.

- **Pair**: no shared governance between the two parties.
- **Community**: one governance domain; one framework governs both parties.
- **Federation**: mutual recognition between governance domains, with no common superior. Recognition is not transitive, so a federation of three is three pairs.
- **Network**: governance domains under a common superior framework. A member may be listed by several networks.

### Modes

A mode is fixed by two questions asked of the state after the interaction.

1. Who holds authority over what, and how are the holders' states related (a one-time transfer; a copy with the source still authoritative; converging; each authoritative for its own part and referencing the other)?
2. Is the arrangement ongoing?

Authority does not follow the location of a copy.

| Mode | Authority afterwards | Ongoing | What happens |
|---|---|---|---|
| `move` | The destination holds it | No | One-time relocation; the source gives it up. |
| `grant` | The source keeps it | No | A copy, or a single authorization with purpose and expiry. A standing authorization is `coordinate`, not `grant`. |
| `sync` | Both hold it and converge | Yes | Ongoing bilocation. |
| `coordinate` | Each keeps its own and references the other's | Yes | Ongoing live use. |

`coordinate` is a provisional name. It is a mode and is not to be confused with the Federation reach.

An outcome in an ongoing mode (`sync`, `coordinate`) must be able to state how the arrangement ends. What the end condition is stays a governance value.
