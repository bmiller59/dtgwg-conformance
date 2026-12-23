// SPDX-License-Identifier: Apache-2.0
// Authoring source of the behavioural HCP group BH-HCP, tranche 5 (docs/46): export, export/initiate, import (0.1 and 0.2), import/initiate, import/finalize and the three transfer tasks
// (get-chunk, put-chunk, end), BH-HCP-116 onward. A sibling of the four earlier ceremony-hcp-*.ts files: their helpers build the scenario, this file's scenarios continue the numbering, and
// scripts/generate-bh-hcp.ts writes all five into vectors/bh-hcp/bh-hcp.json. Same method: a Context Client `C` (TSP), the person's Management Client `K` (DIDComm) and a provider `P`; a
// scenario outcome, never a conformance count. The chunks a scenario retrieves are checked by the runner's `transfer` check the way the specification has a client check them (manifest, digest of
// each chunk, whole digest, one JSON text). The scenarios that need delegations/list SKIP where a provider offers none (reach, never failure).
import type { Check, Scenario, ScenarioFile, ScenarioStep } from "../src/ceremony/scenario.ts";
import { hcpSource } from "../src/hcp/source.ts";
import { granted, setup } from "./ceremony-hcp.ts";
import { ERR, PENDING, T, act, err, got, scenario, step } from "./ceremony-hcp-behavioural.ts";
import { bhFileAll as bhFileT4 } from "./ceremony-hcp-governance.ts";

const S = "https://trusttasks.org/spec/";
const PROFILE = "ceremony-scenarios";
const VER: Record<string, string> = { import: "0.2" };
const X = (slug: string, v?: string): string => `${S}hcp/${slug}/${v ?? VER[slug] ?? "0.1"}`;
const R = (slug: string, v?: string): string => `${X(slug, v)}#response`;
const sx = (slug: string, v?: string) => hcpSource(`hcp/${slug}`, v ?? VER[slug] ?? "0.1", PROFILE);
const sg = (slug: string) => hcpSource(`hcp/${slug}`, "0.1", PROFILE);
const KIND: Record<string, string> = { "export": "export", "export/initiate": "export-initiate", "import": "import", "import/initiate": "import-initiate", "import/finalize": "import-finalize", "transfer/get-chunk": "transfer-get-chunk", "transfer/put-chunk": "transfer-put-chunk", "transfer/end": "transfer-end" };
const needs = (...slugs: string[]): string[] => slugs.map((s) => X(s));
const TASKS = ["export", "export/initiate", "import", "import/initiate", "import/finalize", "transfer/get-chunk", "transfer/put-chunk", "transfer/end"];

const E1 = "urn:uuid:13462b18-de39-4fcc-b94d-56b776184381", E2 = "urn:uuid:fa146974-0465-4023-9ec4-1c36ee8341f8", E3 = "urn:uuid:9f752f44-cf3e-469a-9def-a7253e13c969";
const RULE = { ruleId: "urn:uuid:712a4602-9af5-401f-b0bf-8f631dd82a5b", effect: "deny", operators: ["ads.example"], categories: ["health_context"], setBy: "context-subject", createdAt: "2026-09-01T00:00:00Z" };
const BAD_RULE = { ruleId: "urn:uuid:712a4602-9af5-401f-b0bf-8f631dd82a5c", effect: "deny", setBy: "context-subject", createdAt: "2026-09-01T00:00:00Z" };
const DIRECTIVE = { directiveId: "urn:uuid:a71d3e09-2c4b-4d8f-9e15-b6f0c8a2d473", action: "share", effect: "deny", text: "Never pass my context to another agent.", setBy: "context-subject", createdAt: "2026-09-01T00:00:00Z" };
const DELEGATION = { delegationId: "urn:uuid:2e4a6c8d-0f1b-4d3e-b5a7-9c1e3a5c7e08", subject: { id: "did:web:person.example" }, delegate: { id: "did:web:delegate.example", name: "Casey" }, relationship: "caregiver", basis: { method: "appointed", description: "Appointed.", establishedBy: "https://auth.example", establishedAt: "2026-01-01T00:00:00Z" }, scope: { categories: ["preferences"], actions: ["read"] }, term: { endsAt: "2030-01-01T00:00:00Z", atMajority: false } };
const ENTRY_ID = { $received: { at: "K", type: `${S}hcp/entries/create/0.1#response`, thread: "e", member: "entry.id" } };
const LONG = 20000;

type Test = { equals?: unknown; present?: boolean; absent?: boolean; length?: number; includes?: unknown; excludes?: unknown; lacks?: string; oneOf?: unknown[] };
const pl = (at: string, thread: string, type: string, member: string, test: Test): Check => ({ at, thread, payload: { type, member, ...test } });
const agree = (a: { at: string; thread: string; type: string }, b: { at: string; thread: string; type: string }, member: string, memberB?: string): Check => ({ agree: { a, b, member, ...(memberB === undefined ? {} : { memberB }) } });
const completed = (thread: string, at: string, ...assert: Check[]): { thread: string; assert: Check[] } => ({ thread, assert: [{ at, thread, ceremony: "completed" } as Check, ...assert] });
const refused = (thread: string, at: string, ...assert: Check[]): { thread: string; assert: Check[] } => ({ thread, assert: [{ at, thread, ceremony: "refused" } as Check, ...assert] });
/** The reassembled bytes of the export (or import result) retrieved on `thread`, checked the way the specification has a client check them; with `member` and one test, a member of the document too. */
const tr = (thread: string, kind: "export" | "result" = "export", member?: string, test?: Test): Check => ({ at: "K", thread, transfer: { kind, ...(member === undefined ? {} : { member, ...test }) } as never });

/** One task's document, built as the scenario names it, with the checks on the answer. */
const tx = (id: string, slug: string, by: "C" | "K", cap: string, payload: Record<string, unknown>, expect: Check[], o: { v?: string; thread?: string; extra?: Record<string, unknown> } = {}): ScenarioStep =>
  act(id, sx(slug, o.v), by, KIND[slug]!, cap, { payload, ...(o.v === undefined ? {} : { version: o.v }), ...(o.extra ?? {}) }, expect, o.thread);
const ok = (slug: string, cap: string, by: "C" | "K" = "K", v?: string): Check => got(R(slug, v), cap, by);
const denied = (cap: string, by: "C" | "K" = "K"): Check => err("permissionDenied", cap, by);
const code = (slug: string, local: string, cap: string, by: "C" | "K" = "K"): Check => err(`hcp/${slug}:${local}`, cap, by);
/** The task's own refusal, or `permissionDenied` from the host's access gate when it refuses a sender it does not admit before the task runs: the second is a labelled difference (docs/46 section 4), not a failure. */
const codeOrGate = (slug: string, local: string, cap: string, by: "C" | "K" = "K"): Check => { const c = err(`hcp/${slug}:${local}|permissionDenied`, cap, by); return { ...c, received: { ...c.received!, difference: ["permissionDenied"] } }; };
const oneOfCodes = (cap: string, ...codes: string[]): Check => pl("K", cap, ERR, "code", { oneOf: codes });
const BUNDLE = (thread = "x", slug = "export/initiate", member = "descriptor.bundleId") => ({ $received: { at: "K", type: R(slug), thread, member } });
const BUNDLE_I = (thread = "u") => BUNDLE(thread, "import/initiate", "bundleId");

// ---- the person's context the scenarios work on ----------------------------------------------------------------------------------------------------------------------------------
const create = (cap = "e", value = "Prefers a window seat", pad?: number): ScenarioStep => act(`create-${cap}-${value.slice(0, 6)}`, sg("entries/create"), "K", "entries-create", cap, { value, ...(pad === undefined ? {} : { pad }) }, [got(R("entries/create"), cap, "K")]);
const entryTask = (id: string, kind: string, slug: string, cap: string, version = "0.1", entry: unknown = ENTRY_ID, extra: Record<string, unknown> = {}): ScenarioStep =>
  act(id, hcpSource(`hcp/entries/${slug}`, version, PROFILE), "K", kind, cap, { entryId: entry, ...(version === "0.1" ? {} : { version }), ...extra }, [got(R(`entries/${slug}`, version), cap, "K")]);
const exp = (id: string, cap: string, payload: Record<string, unknown> = {}): ScenarioStep => tx(id, "export", "K", cap, payload, [ok("export", cap)]);
const exi = (id: string, cap: string, payload: Record<string, unknown> = {}): ScenarioStep => tx(id, "export/initiate", "K", cap, payload, [ok("export/initiate", cap)]);
const getChunk = (id: string, index: number, thread = "x", bundle: unknown = BUNDLE(), expect: Check[] = []): ScenarioStep => tx(id, "transfer/get-chunk", "K", thread, { bundleId: bundle, index }, expect, { thread });
const imp = (id: string, cap: string, fixture: Record<string, unknown>, payload: Record<string, unknown> = {}, v?: string, expect?: Check[]): ScenarioStep =>
  tx(id, "import", "K", cap, payload, expect ?? [ok("import", cap, "K", v)], { ...(v === undefined ? {} : { v }), extra: { fixture } });
const auditCount = (id: string, cap: string, eventType: string): ScenarioStep => act(id, sg("audit/read"), "K", "audit-read", cap, { eventType }, [got(R("audit/read"), cap, "K")]);
const events = (cap: string, n: number): Check => pl("K", cap, R("audit/read"), "events", { length: n });
const EN = (id: string, value: string, more: Record<string, unknown> = {}): Record<string, unknown> => ({ id, value, ...more });
/** The export as it stands after the steps so far, read back by the Management Client. */
const readBack = (id = "export-after", cap = "z"): ScenarioStep => exp(id, cap);
const entriesAfter = (n: number, cap = "z"): Check => pl("K", cap, R("export"), "export.entries", { length: n });
const q = (s: string): string => s;
const q19 = PENDING + " (question 19: which refusal a later task gets after the transfer was ended: terminalState, as the specification says of an ended transfer, or notFound, as for a transfer the provider no longer remembers)";
const q20 = PENDING + " (question 20: a categoryMap for a category the provider holds)";
const q21 = PENDING + " (question 21: what an export of a person with no rule, directive or delegation carries)";

// ---- (a) who may call --------------------------------------------------------------------------------------------------------------------------------------------------------------
const s116 = scenario(116, {
  doc: "46", census: "EXP-01, EXI-01, IMP-01, IMI-01, X-09", title: "a Context Client that is not the enrolled Management Client sends export, export/initiate, import and import/initiate with no token: each is refused with permissionDenied, and the Management Client's export still answers",
  spec: [T("export/0.1/spec.md:128 (Authorization: any other caller is permissionDenied)"), T("export/initiate/0.1/spec.md:92 (Authorization)"), T("import/0.2/spec.md:126 (Authorization)"), T("import/initiate/0.1/spec.md:90 (Authorization)")],
  source: sx("export"), requires: needs(...TASKS),
  steps: [...setup, tx("export-by-client", "export", "C", "a1", {}, [denied("a1", "C")]), tx("initiate-by-client", "export/initiate", "C", "a2", {}, [denied("a2", "C")]),
    act("import-by-client", sx("import"), "C", "import", "a3", { payload: {}, fixture: { entries: [EN(E1, "alpha")] } }, [denied("a3", "C")]),
    tx("import-initiate-by-client", "import/initiate", "C", "a4", {}, [denied("a4", "C")], { extra: { fixture: { entries: [EN(E1, "alpha")] } } }), readBack("export-by-manager", "a5")],
  terminal: "completed", reads: ["K"], completion: completed("a5", "K", pl("K", "a5", R("export"), "export.entries", { length: 0 })),
});
const s117 = scenario(117, {
  doc: "46", census: "EXP-01, IMP-01, X-09", title: "a Context Client that presents its grant's token on export, on export/initiate and on import is refused with permissionDenied: a grant never authorizes them, and nothing was imported",
  spec: [T("export/0.1/spec.md:128 (a grant held by a Context Client never authorizes it)"), T("export/initiate/0.1/spec.md:92"), T("import/0.2/spec.md:126")],
  source: sx("export"), requires: needs(...TASKS),
  steps: [...granted, tx("export-with-token", "export", "C", "a1", {}, [denied("a1", "C")], { extra: { token: { $received: { at: "C", type: `${S}hcp/grants/request/0.1#response`, thread: "g", member: "accessToken" } } } }),
    tx("initiate-with-token", "export/initiate", "C", "a2", {}, [denied("a2", "C")], { extra: { token: { $received: { at: "C", type: `${S}hcp/grants/request/0.1#response`, thread: "g", member: "accessToken" } } } }),
    act("import-with-token", sx("import"), "C", "import", "a3", { payload: {}, fixture: { entries: [EN(E1, "alpha")] }, token: { $received: { at: "C", type: `${S}hcp/grants/request/0.1#response`, thread: "g", member: "accessToken" } } }, [denied("a3", "C")]), readBack("export-by-manager", "a4")],
  terminal: "completed", reads: ["K"], completion: completed("a4", "K", entriesAfter(0, "a4")),
});

// ---- (b) what an export carries ----------------------------------------------------------------------------------------------------------------------------------------------------
const s118 = scenario(118, {
  doc: "46", census: "EXP-02, EXP-03", title: "a default export carries every entry, the withdrawn one with status deleted included, states includeVersions and includeAudit as false, and carries no versions and no audit",
  spec: [T("export/0.1/spec.md:334 (Rules carried from HCP, Default content: every status, deleted included)"), T("export/0.1/spec.md:208 (Response: options is required and carries includeVersions and includeAudit, true or false; versions and audit only where asked)")],
  source: sx("export"), requires: needs("export", "entries/withdraw"),
  steps: [...setup, create("e", "Prefers a window seat"), create("e2", "Likes quiet hotels"), entryTask("withdraw", "entries-withdraw", "withdraw", "w", "0.2"), exp("export", "x")],
  terminal: "completed", reads: ["K"], completion: completed("x", "K", pl("K", "x", R("export"), "export.entries", { length: 2 }), pl("K", "x", R("export"), "export.options.includeVersions", { equals: false }), pl("K", "x", R("export"), "export.options.includeAudit", { equals: false }),
    pl("K", "x", R("export"), "export.versions", { absent: true }), pl("K", "x", R("export"), "export.audit", { absent: true }), pl("K", "x", R("export"), "export.entries.0.record.status", { oneOf: ["deleted", "active"] })),
});
const s119 = scenario(119, {
  doc: "46", census: "EXP-03", title: "an export that asks for excludeDeleted leaves the withdrawn entry out",
  spec: [T("export/0.1/spec.md:172 (Request: excludeDeleted omits the entries whose status is deleted)")],
  source: sx("export"), requires: needs("export", "entries/withdraw"),
  steps: [...setup, create("e", "Prefers a window seat"), create("e2", "Likes quiet hotels"), entryTask("withdraw", "entries-withdraw", "withdraw", "w", "0.2"), exp("export", "x", { excludeDeleted: true })],
  terminal: "completed", reads: ["K"], completion: completed("x", "K", pl("K", "x", R("export"), "export.entries", { length: 1 })),
});
const s120 = scenario(120, {
  doc: "46", census: "EXP-04", title: "a hard-deleted entry is in no export, whatever the options (versions and audit asked for): its content is nowhere in the document",
  spec: [T("export/0.1/spec.md:334 (Rules carried from HCP, Hard-deleted entries: unrecoverable, MUST NOT be returned under any option)")],
  source: sx("export"), requires: needs("export", "entries/hard-delete"),
  steps: [...setup, create("e", "Erase me please"), create("e2", "Likes quiet hotels"), entryTask("hard-delete", "entries-hard-delete", "hard-delete", "h"), exp("export", "x", { includeVersions: true, includeAudit: true })],
  terminal: "completed", reads: ["K"], completion: completed("x", "K", pl("K", "x", R("export"), "export", { lacks: "Erase me please" }), pl("K", "x", R("export"), "export.entries", { length: 1 })),
});
const s121 = scenario(121, {
  doc: "46", census: "EXP-05", title: "an export carries the person's standing rules and directives, and delegations as a list (empty where none was made)",
  spec: [T("export/0.1/spec.md:208 (Response: rules, directives and delegations are the Context Subject's)"), T("export/0.1/spec.md:334 (Rules carried from HCP, Default content: the standing rules; Delegations: ended ones included, exported as a record)")],
  clarify: q21, source: sx("export"), requires: needs("export", "rules/set", "directives/set"),
  steps: [...setup, act("rule", sg("rules/set"), "K", "rules-set", "r", { payload: { operators: ["ads.example"], categories: ["health_context"] } }, [got(R("rules/set"), "r", "K")]),
    act("directive", sg("directives/set"), "K", "directives-set", "d", { payload: { action: "share", effect: "deny", text: "Never pass my context to another agent." } }, [got(R("directives/set"), "d", "K")]), exp("export", "x")],
  terminal: "completed", reads: ["K"], completion: completed("x", "K", pl("K", "x", R("export"), "export.rules", { length: 1 }), pl("K", "x", R("export"), "export.directives", { length: 1 }), pl("K", "x", R("export"), "export.delegations", { equals: [] })),
});
const s122 = scenario(122, {
  doc: "46", census: "EXP-06", title: "an export that asks for includeVersions carries the superseded version of a revised entry, and states includeVersions true",
  spec: [T("export/0.1/spec.md:172 (Request: includeVersions also returns the superseded versions of each entry)")],
  source: sx("export"), requires: needs("export", "entries/revise"),
  steps: [...setup, create("e", "Prefers a window seat"), entryTask("revise", "entries-revise", "revise", "v", "0.2", ENTRY_ID, { value: "Prefers an aisle seat" }), exp("export", "x", { includeVersions: true })],
  terminal: "completed", reads: ["K"], completion: completed("x", "K", pl("K", "x", R("export"), "export.versions", { length: 1 }), pl("K", "x", R("export"), "export.options.includeVersions", { equals: true }), pl("K", "x", R("export"), "export.entries", { length: 1 })),
});
const s123 = scenario(123, {
  doc: "46", census: "EXP-07", title: "an export that asks for includeAudit carries the audit log and states includeAudit true",
  spec: [T("export/0.1/spec.md:172 (Request: includeAudit also returns the audit log)")],
  source: sx("export"), requires: needs("export"),
  steps: [...setup, create("e", "Prefers a window seat"), exp("export", "x", { includeAudit: true })],
  terminal: "completed", reads: ["K"], completion: completed("x", "K", pl("K", "x", R("export"), "export.audit", { present: true }), pl("K", "x", R("export"), "export.options.includeAudit", { equals: true })),
});
const s124 = scenario(124, {
  doc: "46", census: "EXP-08", title: "each export appends one context.exported event to the audit log, and the log holds exactly two after two exports",
  spec: [T("export/0.1/spec.md:334 (Rules carried from HCP, Audit: a context.exported event for every export)")],
  source: sx("export"), requires: needs("export", "audit/read"),
  steps: [...setup, create("e", "Prefers a window seat"), exp("export-one", "x"), auditCount("audit-one", "a1", "context.exported"), exp("export-two", "y"), auditCount("audit-two", "a2", "context.exported")],
  terminal: "completed", reads: ["K"], completion: completed("a2", "K", events("a1", 1), events("a2", 2)),
});

// ---- (c) the staged export and its chunks ------------------------------------------------------------------------------------------------------------------------------------------
const bigExport = (more: ScenarioStep[] = []): ScenarioStep[] => [...setup, create("e", "Prefers a window seat", LONG), ...more];
const s125 = scenario(125, {
  doc: "46", census: "EXI-01, EXI-02, BTS-01", title: "export/initiate stages an export in chunks of the size the client names; the client retrieves each chunk, every digest and the whole digest check out, the bytes are one export document, and the log holds one context.exported event (not one per chunk)",
  spec: [T("export/initiate/0.1/spec.md:104 (Request: maxChunkSize)"), T("export/initiate/0.1/spec.md:133 (Response: the descriptor commits the provider to the staged bytes)"), T("export/initiate/0.1/spec.md:186 (Chunked transfer, the algorithm reused: chunkCount is ceil(size / chunkSize), one digest per chunk)"), T("export/initiate/0.1/spec.md:216 (Audit: one context.exported event; retrieving chunks appends nothing)")],
  source: sx("export/initiate"), requires: needs("export/initiate", "transfer/get-chunk", "audit/read"),
  steps: [...bigExport([exi("initiate", "x", { maxChunkSize: 16384 }), getChunk("chunk-0", 0), getChunk("chunk-1", 1), auditCount("audit", "a1", "context.exported")])],
  terminal: "completed", reads: ["K"], completion: completed("a1", "K", tr("x"), pl("K", "x", R("export/initiate"), "descriptor.chunks.chunkSize", { equals: 16384 }), pl("K", "x", R("export/initiate"), "descriptor.chunks.chunkCount", { equals: 2 }), events("a1", 1)),
});
const s126 = scenario(126, {
  doc: "46", census: "GCH-01, GCH-02, GCH-03", title: "chunks may be retrieved in any order and again: a repeated request for an index is answered the same (retrieval does not consume), an index at or past chunkCount is refused with chunkOutOfRange, and the chunks still reassemble to the whole",
  spec: [T("transfer/get-chunk/0.1/spec.md:122 (Response: digestMultibase restated from the manifest)"), T("transfer/get-chunk/0.1/spec.md:164 (Repeated requests: retrieval is non-consuming)"), T("transfer/get-chunk/0.1/spec.md:154 (Errors: chunkOutOfRange)")],
  source: sx("transfer/get-chunk"), requires: needs("export/initiate", "transfer/get-chunk"),
  steps: [...bigExport([exi("initiate", "x", { maxChunkSize: 16384 }), getChunk("chunk-1", 1), getChunk("chunk-0", 0), getChunk("chunk-1-again", 1, "x", BUNDLE(), [got(R("transfer/get-chunk"), "x", "K", 3)]),
    tx("chunk-past-end", "transfer/get-chunk", "K", "o", { bundleId: BUNDLE(), index: 2 }, [code("transfer/get-chunk", "chunkOutOfRange", "o")])])],
  terminal: "completed", reads: ["K"], completion: completed("x", "K", tr("x"), pl("K", "x", R("transfer/get-chunk"), "index", { equals: 1 })),
});
const s127 = scenario(127, {
  doc: "46", census: "EXI-03, GCH-04", title: "a bundleId nobody holds and a put-chunk for a staged export are each notFound with the one message, and the owner still retrieves the chunks",
  spec: [T("export/initiate/0.1/spec.md:204 (Binding: an unknown bundleId or one of the wrong kind for the task is notFound, with one message so that a caller cannot learn which transfers exist)"), T("transfer/get-chunk/0.1/spec.md:83 (Authorization)")],
  source: sx("transfer/get-chunk"), requires: needs("export/initiate", "transfer/get-chunk", "transfer/end", "transfer/put-chunk"),
  steps: [...bigExport([exi("initiate", "x", { maxChunkSize: 16384 }),
    tx("get-unknown", "transfer/get-chunk", "K", "b2", { bundleId: "5f0e4c1a-8b2d-4e6f-9a3c-7d1b2e4f6aff", index: 0 }, [code("transfer/get-chunk", "notFound", "b2")]),
    tx("end-unknown", "transfer/end", "K", "b3", { bundleId: "5f0e4c1a-8b2d-4e6f-9a3c-7d1b2e4f6aff" }, [code("transfer/end", "notFound", "b3")]),
    act("put-to-export", sx("transfer/put-chunk"), "K", "transfer-put-chunk", "b4", { index: 0, bundleId: BUNDLE(), text: "hello" }, [code("transfer/put-chunk", "notFound", "b4")]),
    getChunk("chunk-0", 0), getChunk("chunk-1", 1)])],
  terminal: "completed", reads: ["K"], completion: completed("x", "K", tr("x"), agree({ at: "K", thread: "b2", type: ERR }, { at: "K", thread: "b4", type: ERR }, "message")),
});
const s128 = scenario(128, {
  doc: "46", census: "END-01, END-03", title: "after the client ends a transfer the provider has discarded it: ended is true and a later get-chunk is refused (terminalState, or notFound for a transfer it no longer remembers)",
  spec: [T("transfer/end/0.1/spec.md:106 (Response: ended true once the provider has discarded the transfer)"), T("export/initiate/0.1/spec.md:210 (Life and cleanup: an ended transfer is terminalState)")],
  clarify: q19, source: sx("transfer/end"), requires: needs("export/initiate", "transfer/get-chunk", "transfer/end"),
  steps: [...bigExport([exi("initiate", "x", { maxChunkSize: 16384 }), getChunk("chunk-0", 0), tx("end", "transfer/end", "K", "n", { bundleId: BUNDLE() }, [ok("transfer/end", "n")]),
    tx("get-after-end", "transfer/get-chunk", "K", "a", { bundleId: BUNDLE(), index: 1 }, [got(ERR, "a", "K")])])],
  terminal: "refused", reads: ["K"], completion: refused("a", "K", pl("K", "n", R("transfer/end"), "ended", { equals: true }), oneOfCodes("a", "hcp/transfer/get-chunk:terminalState", "hcp/transfer/get-chunk:notFound")),
});
const s129 = scenario(129, {
  doc: "46", census: "EXI-04", title: "a hard deletion ends a live staged export that holds the erased entry: the next get-chunk is refused",
  spec: [T("export/initiate/0.1/spec.md:210 (Life and cleanup: the provider MUST end every live transfer whose bytes include an entry a hard deletion has erased)")],
  clarify: q19, source: sx("transfer/get-chunk"), requires: needs("export/initiate", "transfer/get-chunk", "entries/hard-delete"),
  steps: [...setup, create("e", "Prefers a window seat", LONG), exi("initiate", "x", { maxChunkSize: 16384 }), entryTask("hard-delete", "entries-hard-delete", "hard-delete", "h"),
    tx("get-after-delete", "transfer/get-chunk", "K", "a", { bundleId: BUNDLE(), index: 0 }, [got(ERR, "a", "K")])],
  terminal: "refused", reads: ["K"], completion: refused("a", "K", oneOfCodes("a", "hcp/transfer/get-chunk:terminalState", "hcp/transfer/get-chunk:notFound")),
});
const s130 = scenario(130, {
  doc: "46", census: "EXI-05", title: "when the Management Client that opened a transfer is no longer the enrolled one, its later get-chunk is refused with terminalState",
  spec: [T("transfer/get-chunk/0.1/spec.md:87 (the provider MUST end the transfer, and refuse this task with terminalState, once the authority that started it has ended)"), T("export/initiate/0.1/spec.md:204 (Binding)")],
  source: sx("transfer/get-chunk"), requires: needs("export/initiate", "transfer/get-chunk"),
  steps: [...setup, create("e", "Prefers a window seat", LONG), exi("initiate", "x", { maxChunkSize: 16384 }),
    step({ id: "reconfigure", do: { decide: { by: "P", action: "hcp.configure", args: { managementClient: "$C", contextSources: true } } } }),
    tx("get-after-change", "transfer/get-chunk", "K", "a", { bundleId: BUNDLE(), index: 0 }, [code("transfer/get-chunk", "terminalState", "a")])],
  terminal: "refused", reads: ["K"], completion: refused("a", "K", err("hcp/transfer/get-chunk:terminalState", "a", "K")),
});
const s131 = scenario(131, {
  doc: "46", census: "EXI-06", title: "a task of a transfer that carries an accessToken is refused with malformedRequest: only the first task of a transfer carries one, and the later payloads are closed",
  spec: [T("export/initiate/0.1/spec.md:204 (Binding: no task after the first carries an access token; the payloads are closed, malformedRequest)")],
  source: sx("transfer/get-chunk"), requires: needs("export/initiate", "transfer/get-chunk", "transfer/end"),
  steps: [...setup, create("e", "Prefers a window seat"), exi("initiate", "x"),
    act("get-with-token", sx("transfer/get-chunk"), "K", "transfer-get-chunk", "t1", { payload: { bundleId: BUNDLE(), index: 0 }, token: "not-a-token" }, [err("malformedRequest", "t1", "K")]),
    act("end-with-token", sx("transfer/end"), "K", "transfer-end", "t2", { payload: { bundleId: BUNDLE() }, token: "not-a-token" }, [err("malformedRequest", "t2", "K")]), getChunk("chunk-0", 0)],
  terminal: "completed", reads: ["K"], completion: completed("x", "K", tr("x")),
});

// ---- (d) the import ----------------------------------------------------------------------------------------------------------------------------------------------------------------
const s132 = scenario(132, {
  doc: "46", census: "IMP-02, IMP-08", title: "an import (0.2) answers one outcome for each entry in the export, keeps each entry's id, loads them, and appends one context.imported event",
  spec: [T("import/0.2/spec.md:446 (Response: one outcome for each entry in the export)"), T("import/0.2/spec.md:558 (Rules carried from HCP, Audit: one context.imported event for each import other than a dry run)")],
  source: sx("import"), requires: needs("import", "export", "audit/read"),
  steps: [...setup, imp("import", "i", { entries: [EN(E1, "alpha"), EN(E2, "beta", { categories: ["travel"] })] }), readBack(), auditCount("audit", "a1", "context.imported")],
  terminal: "completed", reads: ["K"], completion: completed("a1", "K", pl("K", "i", R("import"), "outcomes", { length: 2 }), pl("K", "i", R("import"), "outcomes.0.outcome", { equals: "imported" }), pl("K", "i", R("import"), "outcomes.0.id", { equals: E1 }), entriesAfter(2), events("a1", 1)),
});
const s133 = scenario(133, {
  doc: "46", census: "IMP-03", title: "an imported entry keeps its provenance (who asserted it, when, and the provider that recorded it) and its declarationType, as the exporting provider recorded them",
  spec: [T("import/0.2/spec.md:558 (Rules carried from HCP, Provenance is preserved; HCP 3.11 invariant 15)")],
  source: sx("import"), requires: needs("import", "export"),
  steps: [...setup, imp("import", "i", { entries: [EN(E1, "alpha", { declarationType: "person-declared" })] }), readBack()],
  terminal: "completed", reads: ["K"], completion: completed("z", "K", pl("K", "z", R("export"), "export.entries.0.assertion.declarationType", { equals: "person-declared" }), pl("K", "z", R("export"), "export.entries.0.record.provenance.recordedByProvider", { equals: "https://other.provider.example" }), pl("K", "z", R("export"), "export.entries.0.id", { equals: E1 })),
});
const s134 = scenario(134, {
  doc: "46", census: "IMP-04", title: "a dry run answers each entry's outcome, states dryRun, and changes nothing: the person's context is as before and the log holds no context.imported event",
  spec: [T("import/0.2/spec.md:166 (Request, dryRun: asks for the outcome for each entry and changes nothing)"), T("import/0.2/spec.md:558 (Rules carried from HCP, Audit: a dry run appends none)")],
  source: sx("import"), requires: needs("import", "export", "audit/read"),
  steps: [...setup, imp("import", "i", { entries: [EN(E1, "alpha")] }, { dryRun: true }), readBack(), auditCount("audit", "a1", "context.imported")],
  terminal: "completed", reads: ["K"], completion: completed("a1", "K", pl("K", "i", R("import"), "outcomes.0.outcome", { equals: "imported" }), pl("K", "i", R("import"), "dryRun", { equals: true }), entriesAfter(0), events("a1", 0)),
});
const s135 = scenario(135, {
  doc: "46", census: "IMP-05", title: "an entry whose id the provider holds with different content is rejected, nothing is overwritten, and the reason does not disclose what is held",
  spec: [T("import/0.2/spec.md:558 (Rules carried from HCP, Nothing is overwritten)"), T("import/0.2/spec.md:527 (Outcomes, rejected: a reason MUST NOT disclose anything the condition forbids)")],
  source: sx("import"), requires: needs("import", "export"),
  steps: [...setup, create("e", "Prefers a window seat"), imp("import", "i", { entries: [EN(ENTRY_ID as never, "A different note")] }), readBack()],
  terminal: "completed", reads: ["K"], completion: completed("z", "K", pl("K", "i", R("import"), "outcomes.0.outcome", { equals: "rejected" }), pl("K", "i", R("import"), "outcomes.0.reason", { lacks: "window seat" }), pl("K", "z", R("export"), "export.entries.0.content.value", { equals: "Prefers a window seat" }), entriesAfter(1)),
});
const s136 = scenario(136, {
  doc: "46", census: "IMP-06, XFR-13", title: "an export imported back into the provider that wrote it is skipped entry for entry (an exact duplicate), and the person's context is unchanged",
  spec: [T("import/0.2/spec.md:527 (Outcomes, skipped: an exact duplicate of an entry it holds)")],
  source: sx("import"), requires: needs("import", "export"),
  steps: [...setup, create("e", "Prefers a window seat"), exp("export", "x"),
    tx("import-back", "import", "K", "i", { export: { $received: { at: "K", type: R("export"), thread: "x", member: "export" } } }, [ok("import", "i")]), readBack()],
  terminal: "completed", reads: ["K"], completion: completed("z", "K", pl("K", "i", R("import"), "outcomes.0.outcome", { equals: "skipped" }), entriesAfter(1)),
});
const s137 = scenario(137, {
  doc: "46", census: "IMP-07", title: "an entry the export carries as deleted stays deleted: the provider skips it or keeps its status, and never loads it as active",
  spec: [T("import/0.2/spec.md:558 (Rules carried from HCP, Deleted stays deleted)")],
  source: sx("import"), requires: needs("import", "export"),
  steps: [...setup, imp("import", "i", { entries: [EN(E1, "alpha", { status: "deleted" })] }), readBack()],
  terminal: "completed", reads: ["K"], completion: completed("z", "K", pl("K", "i", R("import"), "outcomes.0.outcome", { oneOf: ["skipped", "imported"] }), pl("K", "z", R("export"), "export.entries", { lacks: "\"status\":\"active\"" })),
});
const s138 = scenario(138, {
  doc: "46", census: "IMP-09", title: "a categoryMap replaces the category the export names, the entry is held under the replacement, and the log records the replacement as a context.recategorized event",
  spec: [T("import/0.2/spec.md:166 (Request: categoryMap)"), T("import/0.2/spec.md:558 (Rules carried from HCP, No silent re-categorization)")],
  clarify: q20, source: sx("import"), requires: needs("import", "export", "audit/read"),
  steps: [...setup, imp("import", "i", { entries: [EN(E1, "alpha", { categories: ["https://cats.example/travel"] })] }, { categoryMap: { "https://cats.example/travel": "preferences" } }), readBack(), auditCount("audit", "a1", "context.recategorized")],
  terminal: "completed", reads: ["K"], completion: completed("a1", "K", pl("K", "i", R("import"), "outcomes.0.outcome", { equals: "imported" }), pl("K", "z", R("export"), "export.entries.0.classification.categories", { equals: ["preferences"] }), events("a1", 1)),
});
const s139 = scenario(139, {
  doc: "46", census: "IMP-10", title: "an import applies the standing rules and the directives the export carries as the person's own: a following export holds both",
  spec: [T("import/0.2/spec.md:558 (Rules carried from HCP, Standing rules and delegations: applied as the Context Subject's own)")],
  source: sx("import"), requires: needs("import", "export"),
  steps: [...setup, imp("import", "i", { entries: [EN(E1, "alpha")], rules: [RULE], directives: [DIRECTIVE] }), readBack()],
  terminal: "completed", reads: ["K"], completion: completed("z", "K", pl("K", "z", R("export"), "export.rules", { length: 1 }), pl("K", "z", R("export"), "export.directives", { length: 1 })),
});
const s140 = scenario(140, {
  doc: "46", census: "IMP-11", title: "an import does not establish the delegations the export carries: the provider lists none afterwards",
  spec: [T("import/0.2/spec.md:558 (Rules carried from HCP, Standing rules and delegations: delegations in the export are not established, HCP 17.2)")],
  source: sx("import"), requires: needs("import", "delegations/list"),
  steps: [...setup, imp("import", "i", { entries: [EN(E1, "alpha")], delegations: [DELEGATION] }), act("list", sg("delegations/list"), "K", "delegations-list", "l", { payload: {} }, [got(R("delegations/list"), "l", "K")])],
  terminal: "completed", reads: ["K"], completion: completed("l", "K", pl("K", "l", R("delegations/list"), "delegations", { length: 0 })),
});
const s141 = scenario(141, {
  doc: "46", census: "IMP-12", title: "an export that holds a standing rule with neither operators nor requires is refused as a whole with malformedRequest: none of its entries is loaded",
  spec: [T("import/0.2/spec.md:166 (Request: an export holding a rule with neither is refused, nothing is imported)")],
  source: sx("import"), requires: needs("import", "export"),
  steps: [...setup, imp("import", "i", { entries: [EN(E1, "alpha")], rules: [BAD_RULE] }, {}, undefined, [err("malformedRequest", "i", "K")]), readBack()],
  terminal: "completed", reads: ["K"], completion: completed("z", "K", entriesAfter(0), pl("K", "z", R("export"), "export.rules", { length: 0 })),
});
const s142 = scenario(142, {
  doc: "46", census: "IMP-13, LAD-01", title: "the import ladder: an import at 0.1 loads the entries and records one event, and the same export imported at 0.2 is then skipped as a duplicate",
  spec: [T("import/0.2/spec.md:573 (Changes from 0.1: 0.2 adds the completion form; the import itself is the same)"), T("import/0.2/spec.md:558 (Rules carried from HCP)")],
  source: sx("import", "0.1"), requires: [X("import", "0.1"), X("import", "0.2"), ...needs("audit/read")],
  steps: [...setup, imp("import-0-1", "i", { entries: [EN(E1, "alpha")] }, {}, "0.1"), imp("import-0-2", "j", { entries: [EN(E1, "alpha")] }, {}, "0.2"), auditCount("audit", "a1", "context.imported")],
  terminal: "completed", reads: ["K"], completion: completed("a1", "K", pl("K", "i", R("import", "0.1"), "outcomes.0.outcome", { equals: "imported" }), pl("K", "j", R("import", "0.2"), "outcomes.0.outcome", { equals: "skipped" }), events("a1", 2)),
});

// ---- (e) the chunked import ---------------------------------------------------------------------------------------------------------------------------------------------------
const upload = (o: { badSha?: boolean; badCount?: boolean; fewDigests?: boolean; payload?: Record<string, unknown>; fixture?: Record<string, unknown> } = {}): ScenarioStep =>
  tx("import-initiate", "import/initiate", "K", "u", o.payload ?? {}, [ok("import/initiate", "u")], { extra: { fixture: o.fixture ?? { entries: [EN(E1, "alpha", { pad: LONG })] }, chunkSize: 16384, ...(o.badSha ? { badSha: true } : {}), ...(o.badCount ? { badCount: true } : {}), ...(o.fewDigests ? { fewDigests: true } : {}) } });
const put = (id: string, index: number, cap = "u", expect: Check[] = [], extra: Record<string, unknown> = {}): ScenarioStep =>
  act(id, sx("transfer/put-chunk"), "K", "transfer-put-chunk", cap, { index, bundleId: BUNDLE_I(), uploadThread: "$thread:u", ...extra }, expect);
const finalize = (id: string, cap: string, expect: Check[], by: "C" | "K" = "K", fresh = true): ScenarioStep => tx(id, "import/finalize", by, cap, { bundleId: BUNDLE_I() }, expect, fresh ? {} : { thread: cap });
const s143 = scenario(143, {
  doc: "46", census: "IMI-01, PCH-01, PCH-02, FIN-01", title: "a chunked import: the client opens the transfer with its manifest, sends the chunks out of order (a repeated chunk is stored:false, remainingCount counts down), finalizes, retrieves the result in chunks, and the import happened once",
  spec: [T("import/initiate/0.1/spec.md:138 (Response: bundleId and expiresAt)"), T("transfer/put-chunk/0.1/spec.md:128 (Response: stored, remainingCount)"), T("transfer/put-chunk/0.1/spec.md:163 (Repeated requests: stored false, nothing changes)"), T("import/finalize/0.1/spec.md:133 (Response: the result staged as a descriptor)")],
  source: sx("import/initiate"), requires: needs(...TASKS, "audit/read"),
  steps: [...setup, upload(), put("put-1", 1, "p1", [ok("transfer/put-chunk", "p1")]), put("put-1-again", 1, "p2", [ok("transfer/put-chunk", "p2")]), put("put-0", 0, "p3", [ok("transfer/put-chunk", "p3")]),
    tx("finalize", "import/finalize", "K", "f", { bundleId: BUNDLE_I() }, [ok("import/finalize", "f")], {}),
    tx("get-result", "transfer/get-chunk", "K", "f", { bundleId: { $received: { at: "K", type: R("import/finalize"), thread: "f", member: "result.bundleId" } }, index: 0 }, [], { thread: "f" }), auditCount("audit", "a1", "context.imported")],
  terminal: "completed", reads: ["K"], completion: completed("a1", "K", pl("K", "p1", R("transfer/put-chunk"), "stored", { equals: true }), pl("K", "p1", R("transfer/put-chunk"), "remainingCount", { equals: 1 }), pl("K", "p2", R("transfer/put-chunk"), "stored", { equals: false }), pl("K", "p3", R("transfer/put-chunk"), "remainingCount", { equals: 0 }),
    tr("f", "result", "outcomes.0.outcome", { equals: "imported" }), events("a1", 1)),
});
const s144 = scenario(144, {
  doc: "46", census: "FIN-02", title: "finalize with a chunk missing is refused with incomplete (not digestMismatch) and the transfer stays open: the missing chunk then arrives and finalize succeeds",
  spec: [T("import/finalize/0.1/spec.md:186 (Rules, Order: the transfer, then that every chunk is held (incomplete), then the digest (digestMismatch), and only then the import)")],
  source: sx("import/finalize"), requires: needs(...TASKS),
  steps: [...setup, upload(), put("put-0", 0, "p1", [ok("transfer/put-chunk", "p1")]), finalize("finalize-early", "f1", [code("import/finalize", "incomplete", "f1")]), put("put-1", 1, "p2", [ok("transfer/put-chunk", "p2")]), finalize("finalize", "f2", [ok("import/finalize", "f2")])],
  terminal: "completed", reads: ["K"], completion: completed("f2", "K", ok("import/finalize", "f2")),
});
const s145 = scenario(145, {
  doc: "46", census: "PCH-03, PCH-04", title: "a chunk whose bytes do not match the manifest's digest is refused with digestMismatch and not stored, and an index at or past chunkCount is refused with chunkOutOfRange; the right chunks then complete the upload",
  spec: [T("transfer/put-chunk/0.1/spec.md:152 (Errors: digestMismatch, the chunk is not stored; chunkOutOfRange)")],
  source: sx("transfer/put-chunk"), requires: needs(...TASKS),
  steps: [...setup, upload(), put("put-flipped", 0, "p1", [code("transfer/put-chunk", "digestMismatch", "p1")], { flip: true }), put("put-past-end", 9, "p2", [code("transfer/put-chunk", "chunkOutOfRange", "p2")], { digestOf: 0 }),
    put("put-0", 0, "p3", [ok("transfer/put-chunk", "p3")]), put("put-1", 1, "p4", [ok("transfer/put-chunk", "p4")]), finalize("finalize", "f", [ok("import/finalize", "f")])],
  terminal: "completed", reads: ["K"], completion: completed("f", "K", pl("K", "p3", R("transfer/put-chunk"), "remainingCount", { equals: 1 }), ok("import/finalize", "f")),
});
const s146 = scenario(146, {
  doc: "46", census: "FIN-03", title: "an upload whose whole digest is not the one the manifest committed to is refused at finalize with digestMismatch, and nothing is imported",
  spec: [T("import/finalize/0.1/spec.md:186 (Rules, Order: the assembled bytes against expectedSizeBytes and expectedSha256, digestMismatch, and only then the import)")],
  source: sx("import/finalize"), requires: needs(...TASKS, "export"),
  steps: [...setup, upload({ badSha: true }), put("put-0", 0, "p1", [ok("transfer/put-chunk", "p1")]), put("put-1", 1, "p2", [ok("transfer/put-chunk", "p2")]), finalize("finalize", "f", [code("import/finalize", "digestMismatch", "f")]), readBack()],
  terminal: "completed", reads: ["K"], completion: completed("z", "K", entriesAfter(0)),
});
const s147 = scenario(147, {
  doc: "46", census: "IMI-02", title: "a manifest whose chunkCount is not ceil(size / chunkSize), or that has fewer digests than chunks, is refused at import/initiate with invalidManifest and no transfer is opened",
  spec: [T("import/initiate/0.1/spec.md:159 (Errors: invalidManifest)")],
  source: sx("import/initiate"), requires: needs("import/initiate"),
  steps: [...setup, tx("initiate-count", "import/initiate", "K", "u1", {}, [code("import/initiate", "invalidManifest", "u1")], { extra: { fixture: { entries: [EN(E1, "alpha", { pad: LONG })] }, chunkSize: 16384, badCount: true } }),
    tx("initiate-digests", "import/initiate", "K", "u2", {}, [code("import/initiate", "invalidManifest", "u2")], { extra: { fixture: { entries: [EN(E1, "alpha", { pad: LONG })] }, chunkSize: 16384, fewDigests: true } })],
  terminal: "refused", reads: ["K"], completion: refused("u2", "K", agree({ at: "K", thread: "u1", type: ERR }, { at: "K", thread: "u2", type: ERR }, "code")),
});
const s148 = scenario(148, {
  doc: "46", census: "FIN-04", title: "a second finalize for a transfer already finalized is refused with terminalState, and the log holds one context.imported event",
  spec: [T("import/finalize/0.1/spec.md:192 (Repeated requests: a new finalize document for a transfer already finalized is terminalState)")],
  source: sx("import/finalize"), requires: needs(...TASKS, "audit/read"),
  steps: [...setup, upload(), put("put-0", 0, "p1", [ok("transfer/put-chunk", "p1")]), put("put-1", 1, "p2", [ok("transfer/put-chunk", "p2")]), finalize("finalize", "f1", [ok("import/finalize", "f1")]), finalize("finalize-again", "f2", [code("import/finalize", "terminalState", "f2")]), auditCount("audit", "a1", "context.imported")],
  terminal: "completed", reads: ["K"], completion: completed("a1", "K", events("a1", 1)),
});
const s149 = scenario(149, {
  doc: "46", census: "IMI-03, FIN-05", title: "a dry run chosen when the transfer is opened holds at finalize: the result says dryRun, the person's context is unchanged and the log holds no context.imported event",
  spec: [T("import/initiate/0.1/spec.md:96 (Definitions: dryRun and categoryMap are fixed at initiation)"), T("import/finalize/0.1/spec.md:186 (Rules, The import is hcp/import/0.2's, with the options fixed at initiation)")],
  source: sx("import/finalize"), requires: needs(...TASKS, "export", "audit/read"),
  steps: [...setup, upload({ payload: { dryRun: true } }), put("put-0", 0, "p1", [ok("transfer/put-chunk", "p1")]), put("put-1", 1, "p2", [ok("transfer/put-chunk", "p2")]),
    tx("finalize", "import/finalize", "K", "f", { bundleId: BUNDLE_I() }, [ok("import/finalize", "f")]),
    tx("get-result", "transfer/get-chunk", "K", "f", { bundleId: { $received: { at: "K", type: R("import/finalize"), thread: "f", member: "result.bundleId" } }, index: 0 }, [], { thread: "f" }), readBack(), auditCount("audit", "a1", "context.imported")],
  terminal: "completed", reads: ["K"], completion: completed("a1", "K", tr("f", "result", "dryRun", { equals: true }), entriesAfter(0), events("a1", 0)),
});
const s150 = scenario(150, {
  doc: "46", census: "IMI-04, EXI-03", title: "a get-chunk for an import transfer's bundleId is notFound (the wrong kind for the task), and the owner finishes the import",
  spec: [T("export/initiate/0.1/spec.md:204 (Binding: a bundleId of the wrong kind for the task is notFound: an import transfer to get-chunk)"), T("transfer/get-chunk/0.1/spec.md:83 (Authorization)")],
  source: sx("transfer/get-chunk"), requires: needs(...TASKS),
  steps: [...setup, upload(), tx("get-from-import", "transfer/get-chunk", "K", "b3", { bundleId: BUNDLE_I(), index: 0 }, [code("transfer/get-chunk", "notFound", "b3")]),
    put("put-0", 0, "p1", [ok("transfer/put-chunk", "p1")]), put("put-1", 1, "p2", [ok("transfer/put-chunk", "p2")]), finalize("finalize", "f", [ok("import/finalize", "f")])],
  terminal: "completed", reads: ["K"], completion: completed("f", "K", ok("import/finalize", "f")),
});
const s151 = scenario(151, {
  doc: "46", census: "FIN-06", title: "an upload whose document the provider refuses as a whole at finalize (a rule with neither operators nor requires) is refused with malformedRequest, nothing is imported, and the transfer is ended",
  spec: [T("import/finalize/0.1/spec.md:186 (Rules, The import: a refusal of the assembled document as a whole ends the transfer)"), T("export/initiate/0.1/spec.md:210 (Life and cleanup)")],
  clarify: q19, source: sx("import/finalize"), requires: needs(...TASKS, "export"),
  steps: [...setup, upload({ fixture: { entries: [EN(E1, "alpha")], rules: [BAD_RULE] } }), put("put-0", 0, "p1", [ok("transfer/put-chunk", "p1")]), finalize("finalize", "f1", [err("malformedRequest", "f1", "K")]),
    finalize("finalize-again", "f2", [got(ERR, "f2", "K")]), readBack()],
  terminal: "completed", reads: ["K"], completion: completed("z", "K", oneOfCodes("f2", "hcp/import/finalize:terminalState", "hcp/import/finalize:notFound"), entriesAfter(0)),
});

const s152 = scenario(152, {
  doc: "46", census: "EXI-03, END-02, PCH-05, FIN-07", title: "a transfer belongs to the sender that opened it: another VID's get-chunk, end, put-chunk and finalize are each refused (notFound; a permissionDenied from the host's access gate is a labelled difference), that VID gets the same answer for a bundleId it holds none of as for the real one, and the owner still retrieves the chunks",
  spec: [T("export/initiate/0.1/spec.md:204 (Binding: the provider MUST answer every later task of the transfer only for the VID that opened it and refuse any other with the task's notFound)"), T("transfer/end/0.1/spec.md:70 (Authorization: any other VID is notFound)"), T("transfer/put-chunk/0.1/spec.md:87 (Authorization)"), T("import/finalize/0.1/spec.md:95 (Authorization)")],
  clarify: "Labelled difference (docs/46 section 4): a provider whose access gate refuses a sender it does not admit before the task runs answers permissionDenied; this scenario records that as a difference from the task's notFound, not a failure, and checks that the refused sender learns nothing about which transfers exist (the same code and message for the real bundleId and for an unknown one). The text is silent on a sender refused before the task runs; see the draft spec question 22",
  source: sx("transfer/get-chunk"), requires: needs(...TASKS),
  steps: [...bigExport([exi("initiate", "x", { maxChunkSize: 16384 }), upload(),
    tx("get-by-other", "transfer/get-chunk", "C", "b1", { bundleId: BUNDLE(), index: 0 }, [codeOrGate("transfer/get-chunk", "notFound", "b1", "C")]),
    tx("get-unknown-by-other", "transfer/get-chunk", "C", "b2", { bundleId: "5f0e4c1a-8b2d-4e6f-9a3c-7d1b2e4f6aff", index: 0 }, [codeOrGate("transfer/get-chunk", "notFound", "b2", "C")]),
    tx("get-unknown", "transfer/get-chunk", "K", "b7", { bundleId: "5f0e4c1a-8b2d-4e6f-9a3c-7d1b2e4f6aff", index: 0 }, [code("transfer/get-chunk", "notFound", "b7")]),
    tx("end-by-other", "transfer/end", "C", "b3", { bundleId: BUNDLE() }, [codeOrGate("transfer/end", "notFound", "b3", "C")]),
    act("put-by-other", sx("transfer/put-chunk"), "C", "transfer-put-chunk", "b5", { index: 0, bundleId: BUNDLE_I(), text: "hello" }, [codeOrGate("transfer/put-chunk", "notFound", "b5", "C")]),
    finalize("finalize-by-other", "b6", [codeOrGate("import/finalize", "notFound", "b6", "C")], "C"), getChunk("chunk-0", 0), getChunk("chunk-1", 1)])],
  terminal: "completed", reads: ["K"], completion: completed("x", "K", tr("x"), agree({ at: "C", thread: "b1", type: ERR }, { at: "C", thread: "b2", type: ERR }, "message")),
});

/** The helpers the clock tranche (scripts/ceremony-hcp-clock.ts, docs/47) builds on. */
export { bigExport, exi, getChunk, tx, BUNDLE, oneOfCodes, q19, needs, pl, completed, refused, ok as okT, R as RT, sx as sxT };

export const transferScenarios: Scenario[] = [s116, s117, s118, s119, s120, s121, s122, s123, s124, s125, s126, s127, s128, s129, s130, s131, s132, s133, s134, s135, s136, s137, s138, s139, s140, s141, s142, s143, s144, s145, s146, s147, s148, s149, s150, s151, s152];

/** The whole group BH-HCP: tranches 1 to 4 and tranche 5 (docs/46, export, import and the chunked transfer). */
export const bhFileAll: ScenarioFile = {
  ...bhFileT4,
  ceremony: { ...bhFileT4.ceremony, name: "HCP behaviour: the grant lifecycle, the entries/* tasks, the audit log, the disclosure summary, the version ladders, the governance tasks, and export, import and the chunked transfer (refusal and security paths, state changes, read-back)",
    choreography: `${bhFileT4.ceremony.choreography} Tranche 5 (docs/46-hcp-behavioural-transfer.md): export, export/initiate, import (0.1 and 0.2), import/initiate, import/finalize and transfer get-chunk, put-chunk and end, each driven by the Management Client and read back; the chunks are checked the way the specification has a client check them.` },
  scenarios: [...bhFileT4.scenarios, ...transferScenarios],
};
