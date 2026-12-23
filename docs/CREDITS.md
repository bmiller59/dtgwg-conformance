# Credits

> **Status: draft proposal.** This is a draft proposal for discussion and review by the DTGWG (Trust over IP Decentralized Trust Graph Working Group). It is not an adopted or endorsed standard or test suite.

This conformance suite exists because of other people's work, and this page says whose.

## The layer model

The layer model in [01-layer-model.md](01-layer-model.md) and the way the suite is organised by layer were proposed by Brendan A. Miller (the layer model used in the orientation diagram). They build on the standard Trust over IP model (its layer numbering), with added detail.

## M. Kolpondinos: the interoperability / interworking / meta-layer-roles deck

The vocabulary in [12-interoperability-interworking-meta-layer.md](12-interoperability-interworking-meta-layer.md) (the three questions, their definitions and the comparison between them) comes from a working-draft slide deck, used with credit:

- M. Kolpondinos (Kosma Connect, Trust Stackers, DTG), *Interoperability, Interworking, Meta-layer Roles — or something else? Making sure we are talking about the same thing*, Interopathon, CA, 9 Nov 2026. Working draft for discussion (9 slides). The byline is quoted as printed on the deck.

The deck is a working draft for discussion. It is not copied into this repository; docs/12 summarises it. Where docs/12 applies the vocabulary to this suite, that is this repository's reading, not the deck's. This page credits the deck and nothing else.

## The vector record: contributors in DTGWG discussion 35

The fields in [38-vector-record.md](38-vector-record.md) took shape in the public discussion of the interoperability framework (Part 1, trustoverip/dtgwg-general discussion 35). Credited for the specific ideas, which are the contributors' own:

- **Brad Stewart** (bradstewartmusic): the split between the determined result and the surfaced result, from his audio case, which gave `surfaced_result` and its three check states.
- **Nicky Hickman**: the claim ceiling (`claim_ceiling`) and the split between what a fixture can check and what only evidence from people can show (`human_evidence_note`). Her three proposed outcome rows (understanding what I am approving before I approve it; declining or contesting a decision without being penalised; preventing someone acting for me beyond what I authorised) are credited to her where the outcome table is kept, in the framework note.
- **sankarshanmukhopadhyay**: the field list for the record, the naming of the modes (the fourth mode is named Coordinate on this exchange), and the indeterminate result.

The suite's reading of these ideas is its own; crediting a contribution does not mean the contributor endorses the suite.

## Contributors in DTGWG discussions 914 and 1367

Ideas from the public discussions of the roadmap to Trust Task conformance (trustoverip/dtgwg-trust-tasks-tf discussion 914) and of the interoperability and conformance testing framework and approach (discussion 1367). Credited for the specific ideas, which are the contributors' own:

- **Nicky Hickman**: the user-perceived degree of interoperability (marked as not measured, assessed by evidence), the harm framing, and the suggestion of a shared map.
- **Sankarshan Mukhopadhyay**: the community separation scenario idea and the durable-claims invariant.

The suite's reading of these ideas is its own; crediting a contribution does not mean the contributor endorses the suite.

## Other sources the suite uses

- The Trust Tasks framework and task specifications, and the task-force conformance fixtures reused unchanged under `vectors/imported/` (see `vectors/imported/PROVENANCE.json` and the licence note in `NOTICE`).
- The implementations the suite is measured against: VTI (verifiable-trust-infrastructure) and openvti-keyring, and truststackers, which the suite cannot yet reach. Their maintainers' work is what the suite exists to help; the results are offered to them in that spirit.
- The `@openvtc/trust-tasks` runtime (Apache-2.0), on which the reference adapter is built.

## Contributors

The suite is copyright "the Contributors to the Trust Tasks Conformance Suite project" (see `NOTICE`). Contributors add themselves here, with the contribution described in their own words and agreed with them.
