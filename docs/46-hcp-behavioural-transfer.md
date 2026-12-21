# 46. HCP behavioural scenarios: export, import and the chunked transfer (group BH-HCP, BH-HCP-116 to 152)

> **Status: draft proposal.** This is a draft proposal for discussion and review by the DTGWG (Trust over IP Decentralized Trust Graph Working Group). It is not an adopted or endorsed standard or test suite.

The fifth tranche of group BH-HCP ([42](42-hcp-behavioural-grants.md), [43](43-hcp-behavioural-entries.md), [44](44-hcp-behavioural-audit.md), [45](45-hcp-behavioural-governance.md)) covers the tasks that move a person's whole context: `export`, `export/initiate`, `import` (0.1 and 0.2), `import/initiate`, `import/finalize` and the three transfer tasks `transfer/get-chunk`, `transfer/put-chunk` and `transfer/end`. Each is a task only the person's Management Client may call. The scenarios are scenario outcomes, never conformance counts, and a SKIP is reach, not failure.

The harness actors build the document and the bytes the scenario describes (`kind` `export`, `export-initiate`, `import`, `import-initiate`, `import-finalize`, `transfer-get-chunk`, `transfer-put-chunk`, `transfer-end`). An import carries an export the actor spells from a fixture, or one retrieved earlier on another thread; an upload's manifest is the one its bytes make, unless the scenario names one defect (a wrong whole digest, a wrong chunk count, too few digests, a flipped or short chunk). The actors never decide who may call what. The runner has a `transfer` check that reads a staged export (or an import result) the way the specification has a client read it: the manifest is consistent (chunkCount is ceil(size / chunkSize), one digest per chunk, chunk size 16384 to 262144, at most 4096 chunks), every chunk was retrieved, each chunk's digest and bytes agree with the manifest, every chunk but the last is exactly chunkSize, and the reassembled bytes match the committed size and sha256 and are one JSON text. A DigestMultibase is read in either spelling the framework allows (`z` base58btc or `u` base64url). The `payload` check gained `lacks` and `oneOf`.

## 1. The scenarios

| Id | Census rows | What it shows (the provider's answer) |
|---|---|---|
| BH-HCP-116 | EXP-01, EXI-01, IMP-01, IMI-01, X-09 | A Context Client that is not the enrolled Management Client sends export, export/initiate, import and import/initiate with no token: each is refused with permissionDenied, and the Management Client's export still answers. |
| BH-HCP-117 | EXP-01, IMP-01, X-09 | A Context Client that presents its grant's token on export, on export/initiate and on import is refused with permissionDenied: a grant never authorizes them, and nothing was imported. |
| BH-HCP-118 | EXP-02, EXP-03 | A default export carries every entry, the withdrawn one with status deleted included, states includeVersions and includeAudit as false, and carries no versions and no audit. |
| BH-HCP-119 | EXP-03 | An export that asks for excludeDeleted leaves the withdrawn entry out. |
| BH-HCP-120 | EXP-04 | A hard-deleted entry is in no export, whatever the options (versions and audit asked for): its content is nowhere in the document. |
| BH-HCP-121 | EXP-05 | An export carries the person's standing rules and directives, and delegations as a list (empty where none was made). (CLARIFY) |
| BH-HCP-122 | EXP-06 | An export that asks for includeVersions carries the superseded version of a revised entry, and states includeVersions true. |
| BH-HCP-123 | EXP-07 | An export that asks for includeAudit carries the audit log and states includeAudit true. |
| BH-HCP-124 | EXP-08 | Each export appends one context.exported event to the audit log, and the log holds exactly two after two exports. |
| BH-HCP-125 | EXI-01, EXI-02, BTS-01 | Export/initiate stages an export in chunks of the size the client names; the client retrieves each chunk, every digest and the whole digest check out, the bytes are one export document, and the log holds one context.exported event (not one per chunk). |
| BH-HCP-126 | GCH-01, GCH-02, GCH-03 | Chunks may be retrieved in any order and again: a repeated request for an index is answered the same (retrieval does not consume), an index at or past chunkCount is refused with chunkOutOfRange, and the chunks still reassemble to the whole. |
| BH-HCP-127 | EXI-03, GCH-04 | A bundleId nobody holds and a put-chunk for a staged export are each notFound with the one message, and the owner still retrieves the chunks. |
| BH-HCP-128 | END-01, END-03 | After the client ends a transfer the provider has discarded it: ended is true and a later get-chunk is refused (terminalState, or notFound for a transfer it no longer remembers). (CLARIFY) |
| BH-HCP-129 | EXI-04 | A hard deletion ends a live staged export that holds the erased entry: the next get-chunk is refused. (CLARIFY) |
| BH-HCP-130 | EXI-05 | When the Management Client that opened a transfer is no longer the enrolled one, its later get-chunk is refused with terminalState. |
| BH-HCP-131 | EXI-06 | A task of a transfer that carries an accessToken is refused with malformedRequest: only the first task of a transfer carries one, and the later payloads are closed. |
| BH-HCP-132 | IMP-02, IMP-08 | An import (0.2) answers one outcome for each entry in the export, keeps each entry's id, loads them, and appends one context.imported event. |
| BH-HCP-133 | IMP-03 | An imported entry keeps its provenance (who asserted it, when, and the provider that recorded it) and its declarationType, as the exporting provider recorded them. |
| BH-HCP-134 | IMP-04 | A dry run answers each entry's outcome, states dryRun, and changes nothing: the person's context is as before and the log holds no context.imported event. |
| BH-HCP-135 | IMP-05 | An entry whose id the provider holds with different content is rejected, nothing is overwritten, and the reason does not disclose what is held. |
| BH-HCP-136 | IMP-06, XFR-13 | An export imported back into the provider that wrote it is skipped entry for entry (an exact duplicate), and the person's context is unchanged. |
| BH-HCP-137 | IMP-07 | An entry the export carries as deleted stays deleted: the provider skips it or keeps its status, and never loads it as active. |
| BH-HCP-138 | IMP-09 | A categoryMap replaces the category the export names, the entry is held under the replacement, and the log records the replacement as a context.recategorized event. (CLARIFY) |
| BH-HCP-139 | IMP-10 | An import applies the standing rules and the directives the export carries as the person's own: a following export holds both. |
| BH-HCP-140 | IMP-11 | An import does not establish the delegations the export carries: the provider lists none afterwards. |
| BH-HCP-141 | IMP-12 | An export that holds a standing rule with neither operators nor requires is refused as a whole with malformedRequest: none of its entries is loaded. |
| BH-HCP-142 | IMP-13, LAD-01 | The import ladder: an import at 0.1 loads the entries and records one event, and the same export imported at 0.2 is then skipped as a duplicate. |
| BH-HCP-143 | IMI-01, PCH-01, PCH-02, FIN-01 | A chunked import: the client opens the transfer with its manifest, sends the chunks out of order (a repeated chunk is stored:false, remainingCount counts down), finalizes, retrieves the result in chunks, and the import happened once. |
| BH-HCP-144 | FIN-02 | Finalize with a chunk missing is refused with incomplete (not digestMismatch) and the transfer stays open: the missing chunk then arrives and finalize succeeds. |
| BH-HCP-145 | PCH-03, PCH-04 | A chunk whose bytes do not match the manifest's digest is refused with digestMismatch and not stored, and an index at or past chunkCount is refused with chunkOutOfRange; the right chunks then complete the upload. |
| BH-HCP-146 | FIN-03 | An upload whose whole digest is not the one the manifest committed to is refused at finalize with digestMismatch, and nothing is imported. |
| BH-HCP-147 | IMI-02 | A manifest whose chunkCount is not ceil(size / chunkSize), or that has fewer digests than chunks, is refused at import/initiate with invalidManifest and no transfer is opened. |
| BH-HCP-148 | FIN-04 | A second finalize for a transfer already finalized is refused with terminalState, and the log holds one context.imported event. |
| BH-HCP-149 | IMI-03, FIN-05 | A dry run chosen when the transfer is opened holds at finalize: the result says dryRun, the person's context is unchanged and the log holds no context.imported event. |
| BH-HCP-150 | IMI-04, EXI-03 | A get-chunk for an import transfer's bundleId is notFound (the wrong kind for the task), and the owner finishes the import. |
| BH-HCP-151 | FIN-06 | An upload whose document the provider refuses as a whole at finalize (a rule with neither operators nor requires) is refused with malformedRequest, nothing is imported, and the transfer is ended. (CLARIFY) |
| BH-HCP-152 | EXI-03, END-02, PCH-05, FIN-07 | A transfer belongs to the sender that opened it: another VID's get-chunk, end, put-chunk and finalize are each notFound, with the same message as for a bundleId nobody holds, and the owner still retrieves the chunks. |

### Census mapping

The scenarios of this tranche cite finer sub-row ids (the prefixes EXP, EXI, IMP, IMI, FIN, PCH, GCH, END, BTS and LAD) that are defined here and in `scripts/ceremony-hcp-transfer.ts`, not in the HCP rules census, which lists the transfer tasks as XFR-01 to XFR-14. A recount reads the sub-rows against the census rows as follows. This mapping is a reading of each scenario, not a citation in the vectors: XFR-01 from EXP-01, EXI-01, IMP-01, IMI-01; XFR-02 from EXP-02 to 04; XFR-04 from EXI-03 to 05, END-01, END-03; XFR-05 from EXI-06; XFR-06 from GCH-01 to 03; XFR-07 from PCH-03, 04; XFR-08 from FIN-03, IMI-02; XFR-09 from FIN-02, 04, 07; XFR-10 from IMP-03, 05, 07; XFR-11 from IMP-02, 04, FIN-05, IMI-03; XFR-12 from IMP-05; XFR-14 from END-02. XFR-13 is cited directly (BH-HCP-136) and XFR-03 is partial (BH-HCP-125 stages a chunked export; `tooLarge` is not provoked). Several rules the tranche tests have no census row (what an export carries, the single `context.exported` event, `categoryMap`, rules and directives imported as the person's own, delegations not established by import, the import ladder, the chunked import happy path): the census extraction was a keyword scan of the specifications.

## 2. The oracle

`src/adapters/reference/hcp-transfer.ts` (the transfer engine, with no import from `src/adapters/vti-hcp`) serves the eight tasks and holds the staged transfers; `hcp-provider.ts` composes it with the entries, governance and audit engines (which gained the export and import hooks the engine needs: superseded versions, erased entries, loading an imported entry). It stages the export as the specification describes (chunks of the size the client names, within the bounds, a manifest and a whole digest), binds a transfer to the VID that opened it, ends it on `transfer/end`, on a hard deletion of an entry it holds, on a refused finalize, on a finalize, and when the authority that opened it ended, and runs the import with the outcomes `imported`, `skipped` and `rejected`. Its own limits are its own (a 1 MiB cap, a 30 minute life); they are not spec text.

There are 64 mutants, one per rule, each with a probe on a single request in `test/hcp-transfer.test.ts`. Each of the 37 scenarios is paired to the mutants that must end it failed (`HCP_BEHAVIOURAL_WATCH_T5`), and `test/hcp-behavioural-transfer.test.ts` runs every pair. Four mutants have no scenario, only the model probe: `putLengthUnchecked` (a manifest that lies about a chunk's length is not reachable by the harness), `endRepeatFails` (the specification allows either answer to a repeated end), `exportTooLargeStages` and `exportTooLargeEvent` (the size limits are the provider's, class E below).

## 3. What is not covered

Class E rows (not observable from the carrier, or not settled by the text), each recorded here with its reason:

- **Expiry and the sliding window**: the refusal of a task once a transfer's `expiresAt` has passed is covered by [47](47-hcp-behavioural-clock.md) (BH-HCP-162, which moves the provider's clock; skipped where a provider cannot). The sliding window itself (a chunk request that extends `expiresAt` under a ceiling) is in a specification the suite does not vendor (draft spec question 24).
- **The provider's size limits** (`hcp/export:tooLarge` at 14 MiB, `hcp/export/initiate:tooLarge` when the export cannot fit 4096 chunks of the size asked or the provider's own cap, `hcp/import:tooLarge`): the limit is the provider's; the harness cannot build an export past VTI's. The oracle's mutants for it have a model probe only. The bound of 4096 chunks is checked by the `transfer` check where a descriptor states more, but no scenario provokes it.
- **Rate limiting and `unavailable`**: not provokable from the carrier.
- **A delegate as caller** (a scoped export or import, `rulesNotApplied` for a delegate's import): no actor acts for a delegate.
- **The completion form of `hcp/import` 0.2** (a committed import whose result is withheld): the specification marks it pending HCP confirmation; the scenarios use the form that answers the outcomes.
- **Conversion of a version 1 export and re-verification of credentials**: the harness spells version 2 entries only.
- **The categories the provider holds**: rejection of an entry in a category the provider does not hold cannot be provoked on VTI, which holds every well-formed category (draft spec question 20).
- **Which declarationTypes a provider loads**: VTI answers `rejected` for an entry whose declarationType is model-inferred ("this provider loads entry 2.0, person-declared or issuer-attested with a content credential, without relationships"), seen in a first run of the scenario that BH-HCP-133 replaced. A provider may reject an entry it cannot hold; the text does not say which it must load, so the scenario reads provenance back for a person-declared entry.
- **An erased entry offered to an import**: the text is silent; VTI refuses it.
- **The options detail of the `context.exported` event** (draft spec question 14, as in [44](44-hcp-behavioural-audit.md)): the scenarios count the event, not what it records. Whether the export carries its own event in its audit is not asked either.
- **`transfer/end` repeated**: the specification allows `ended` true or `notFound`; no scenario asserts either.
- **Which refusal a later task gets after the transfer ended** (BH-HCP-128, 129, 151): the scenarios accept `terminalState` or `notFound` (draft spec question 19).

## 4. The VTI row

The provider row is "framework behaviour, in-process VTA over TSP/DIDComm" ([40](40-hcp-ceremonies.md)), never "VTI conforms". VTI serves all eight tasks (export 0.1, export/initiate, import 0.1 and 0.2, import/initiate, import/finalize, transfer get-chunk, put-chunk and end); only `delegations/list` and `delegations/end` are not offered, so BH-HCP-140 is skipped (reach). `test/vti-hcp-transfer.test.ts` checks each document the actors build verifies and validates against the vendored payload schemas.

Run `2026-12-20-vti-hcp-bh-tranche5` (VTI main, vta-service 0.110.0, the kept host binary, not rebuilt): BH-HCP-116 to 152 end 31 completed, 4 ended as specified, 1 failed (BH-HCP-152) and 1 skipped (BH-HCP-140); the 152 scenarios together end 112 completed, 28 ended as specified, 5 failed and 7 skipped. The failed one is a difference, read against the specification text first: BH-HCP-152 (a second VID's later tasks of a transfer are refused by VTI's access gate with `permissionDenied` before the task, where the text says the task's `notFound`): suite may over-read the spec (under review), draft spec question 22. Twelve failures in the first run of this tranche were the suite's own and were fixed before the recorded run: the export's `options` is read for `includeVersions` and `includeAudit` as the text states them, the chunk digests are read in either DigestMultibase spelling (VTI writes `z` base58btc), and the fixture entries carry every member HCP 4.2 requires of an entry.

Where VTI's answers agree with the oracle's (not a statement of conformance): the refusals for a Context Client and for a Context Client's grant token; the default, excluded-deleted, versions, audit and hard-deleted exports; the staged export's manifest and chunks, retrieved in any order and again; `terminalState` after `transfer/end`, a hard deletion and a change of Management Client; the import outcomes, the dry run, the duplicate, the held id, the deleted entry, the category map and the event; the chunked import, its refusals (`digestMismatch`, `chunkOutOfRange`, `incomplete`, `invalidManifest`) and its finalize.
