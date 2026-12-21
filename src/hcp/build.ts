// SPDX-License-Identifier: Apache-2.0
// The vectors of group HCP (vectors/hcp/hcp.json): the payload-schema tier of the Human Context Protocol trust tasks (hcp/*), built from the task
// specifications vendored under vectors/imported/hcp (provenance in its PROVENANCE.json). For each task version, up to four vectors, each a list of
// `validatePayload` steps (helper layer, optional capability `payloadValidate`):
//   - invalid request payloads: the entries of payload.invalid-examples.json that the request payload schema refuses;
//   - invalid response payloads: the entries marked `"variant": "response"` that the response payload schema refuses;
//   - valid request documents and valid response documents: the fenced json documents under `## Request` and `## Response` of spec.md.
// An invalid entry that only the `format` keyword refuses goes in its own vector, a CLARIFY (whether a consumer must assert `format` is open). An
// invalid entry its own schema accepts is not generated; it is listed in not-generated.json with the reason, as are the blocks the extraction left out
// and the rules a payload schema cannot state.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { classifyInvalidExample } from "../plain/invalid-examples.ts";
import { jsonHashOfText, specHashOfText } from "../vectors/spec-hash.ts";
import type { Step, Vector, VectorFile } from "../vectors/types.ts";
import { HCP_DIR, loadHcpTasks, TYPE_GATED_SLUGS, type ExampleDoc, type HcpTask } from "./catalog.ts";
import { foldSchemas, HCP_MUTANT_IDS, payloadErrors, type HcpMutant } from "./validate.ts";

type J = Record<string, unknown>;
const hcpProvenance = (): { commit: string } => JSON.parse(readFileSync(join(HCP_DIR, "PROVENANCE.json"), "utf8")) as { commit: string };

const SPEC_CONSUMER = "SPEC.md:1131 (7.2 item 2: a consumer validates the document's payload against the schema of its type), SPEC.md:1417 (malformedRequest: the payload did not validate against the task-specific payload schema)";
const SPEC_PRODUCER = "SPEC.md:1115 (7.1 item 3: a producer emits a payload that validates against the specification's schema)";
const SPEC_RESPONSE = "SPEC.md:1219 (7.3 item 6: the response payload shape is the sub-schema reachable via $anchor \"response\"), SPEC.md:214 (4.4.1 item 6: request payload is the top-level schema, response payload the $anchor \"response\" sub-schema)";
const FORMAT_CLARIFY = "The payload schema constrains this member with `format` alone. The task force's build asserts `format` when it checks the invalid examples, and so does this vector, but the framework does not say that a consumer must (the open question of src/plain/invalid-examples.ts). The oracle asserts it. Not gating.";

const sha = (s: string): string => createHash("sha256").update(s).digest("hex");
const uuid = (seed: string): string => { const h = sha(seed); return `urn:uuid:${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };

export interface NotGenerated {
  note: string;
  invalidExamplesTheirSchemaAccepts: { type: string; role: "request" | "response"; entry: number; note: string; reason: string }[];
  blocksNotCollected: { type: string; specLine: number; section: string; reason: string }[];
  rulesNotGenerated: { rule: string; tasks: string[]; reason: string }[];
}

/** The type a request-role document of this task carries: the bare type URI where the task's own request example does (a one-way task), else `#request`. */
const requestTypeOf = (t: HcpTask): string => (t.examples.some((e) => e.role === "request" && e.document["type"] === t.typeUri) ? t.typeUri : `${t.typeUri}#request`);

function wrap(t: HcpTask, role: "request" | "response", payload: unknown, seed: string): J {
  return {
    id: uuid(`${seed}#id`),
    type: role === "request" ? requestTypeOf(t) : `${t.typeUri}#response`,
    issuer: "did:web:conformance-sender.example",
    recipient: "did:web:conformance-receiver.example",
    issuedAt: "2026-11-12T10:00:00Z",
    threadId: uuid(`${seed}#thread`),
    payload,
  };
}

interface Item { document: J; expect: "valid" | "invalid"; cite: string }
const roleOfDoc = (d: J): "request" | "response" => (String(d["type"]).endsWith("#response") ? "response" : "request");

/** The mutants, among HCP_MUTANT_IDS, under which some step of the vector gets the wrong verdict. */
function killedBy(t: HcpTask, items: Item[]): HcpMutant[] {
  return HCP_MUTANT_IDS.filter((m) => items.some((i) => (payloadErrors(t, roleOfDoc(i.document), i.document["payload"], { mutant: m }).length === 0) !== (i.expect === "valid")));
}

export function buildHcp(): { file: VectorFile; notGenerated: NotGenerated; counts: Counts } {
  const tasks = loadHcpTasks();
  const commit = hcpProvenance().commit;
  const vectors: Vector[] = [];
  const notGenerated: NotGenerated = {
    note: "What group HCP does not contain, and why. The invalid examples listed here are accepted by the payload schema of their own variant, so no vector asserts they are refused; the blocks are fenced json under Request or Response that are not task documents; the rules need more than a payload schema.",
    invalidExamplesTheirSchemaAccepts: [], blocksNotCollected: [], rulesNotGenerated: [],
  };
  const counts: Counts = { taskVersions: tasks.length, vectors: 0, steps: 0, invalidRequest: 0, invalidResponse: 0, invalidFormatOnly: 0, validRequest: 0, validResponse: 0, tasksWithInvalidRequest: 0, tasksWithInvalidResponse: 0, tasksWithValidRequest: 0, tasksWithValidResponse: 0, invalidNotGenerated: 0 };
  let n = 1;
  const newest = (t: HcpTask): boolean => !tasks.some((o) => o.slug === t.slug && Number(o.version.split(".")[1]) > Number(t.version.split(".")[1]));

  for (const t of tasks) {
    const specText = readFileSync(join(HCP_DIR, t.dir, "spec.md"), "utf8");
    const schemaText = readFileSync(join(HCP_DIR, t.dir, "payload.schema.json"), "utf8");
    const specPath = `specs/hcp/${t.slug.slice(4)}/${t.version}/spec.md`;
    const source = {
      slug: t.slug, version: t.version, channel: "registry" as const,
      ref: `suite:vectors/imported/hcp/${specPath}`,
      pinnedDigest: `sha256:${sha(specText)}`,
      tfRef: { repoPath: specPath, commit, status: "draft" as const },
      tfCommit: commit, specHash: specHashOfText(specText), schemaHash: jsonHashOfText(schemaText),
      ...(newest(t) ? {} : { versionRole: "older" as const }),
    };
    const schemas = foldSchemas(t);
    const invFile = `specs/hcp/${t.slug.slice(4)}/${t.version}/payload.invalid-examples.json`;
    const groups: { key: string; title: string; spec: string[]; items: Item[]; clarify?: string }[] = [];
    const invalid = { request: [] as Item[], response: [] as Item[], reqFmt: [] as Item[], respFmt: [] as Item[] };
    t.invalid.forEach((e, idx) => {
      const role = e.variant === "response" ? "response" : "request";
      const cls = classifyInvalidExample({ request: schemas.request, ...(schemas.response === undefined ? {} : { response: schemas.response }) }, e);
      const cite = `${invFile} entry ${idx + 1}${role === "response" ? " (variant response)" : ""}: ${e.note}`;
      if (cls.class === "schema-accepted" || cls.class === "no-schema") {
        notGenerated.invalidExamplesTheirSchemaAccepts.push({ type: t.typeUri, role, entry: idx + 1, note: e.note, reason: cls.class === "no-schema" ? `the version has no ${role} payload schema` : "accepted by the payload schema of its own variant: the schema itself says what it does not check" });
        counts.invalidNotGenerated++;
        return;
      }
      const item: Item = { document: wrap(t, role, e.payload, `${t.typeUri}|${idx}|${role}`), expect: "invalid", cite };
      (cls.class === "format-only" ? (role === "request" ? invalid.reqFmt : invalid.respFmt) : (role === "request" ? invalid.request : invalid.response)).push(item);
    });
    const valid = { request: [] as Item[], response: [] as Item[] };
    for (const x of t.examples) valid[x.role].push({ document: x.document, expect: "valid", cite: `${specPath}:${x.line} (example document under ## ${x.section})` });
    for (const u of t.uncollected) notGenerated.blocksNotCollected.push({ type: t.typeUri, specLine: u.line, section: u.section, reason: u.reason });

    const label = `${t.slug} ${t.version}`;
    groups.push(
      { key: "invalid request", title: `${label}: a request payload the specification's invalid examples name is refused by the request payload schema`, spec: [SPEC_CONSUMER, SPEC_PRODUCER], items: invalid.request },
      { key: "invalid request (format only)", title: `${label}: a request payload that only the format keyword refuses`, spec: [SPEC_CONSUMER], items: invalid.reqFmt, clarify: FORMAT_CLARIFY },
      { key: "invalid response", title: `${label}: a response payload the specification's invalid examples name is refused by the response payload schema`, spec: [SPEC_PRODUCER, SPEC_RESPONSE], items: invalid.response },
      { key: "invalid response (format only)", title: `${label}: a response payload that only the format keyword refuses`, spec: [SPEC_PRODUCER, SPEC_RESPONSE], items: invalid.respFmt, clarify: FORMAT_CLARIFY },
      { key: "valid request", title: `${label}: the request documents of the specification's examples have payloads the request payload schema accepts`, spec: [SPEC_CONSUMER], items: valid.request },
      { key: "valid response", title: `${label}: the response documents of the specification's examples have payloads the response payload schema accepts`, spec: [SPEC_PRODUCER, SPEC_RESPONSE], items: valid.response },
    );
    for (const g of groups) {
      if (g.items.length === 0) continue;
      for (const i of g.items) {
        const got = payloadErrors(t, roleOfDoc(i.document), i.document["payload"], { formats: true }).length === 0 ? "valid" : "invalid";
        if (got !== i.expect) throw new Error(`${label} ${g.key}: the oracle gives ${got} for ${i.cite}`);
      }
      const steps: Step[] = g.items.map((i) => ({ validatePayload: { document: i.document, expect: i.expect } }));
      const mutants = g.clarify === undefined ? killedBy(t, g.items) : [];
      if (g.clarify === undefined && g.items[0]!.expect === "invalid" && mutants.length === 0) throw new Error(`${label} ${g.key}: no mutant is caught`);
      vectors.push({
        id: `HCP-${String(n++).padStart(3, "0")}`, title: g.title, tier: 1,
        spec: [...g.spec, ...g.items.map((i) => i.cite), `payload schema of ${t.typeUri} (dtgwg-trust-tasks-tf ${commit.slice(0, 8)}, ${specPath.replace("spec.md", "payload.schema.json")})`],
        clarify: g.clarify ?? null,
        requires: ["optional:payloadValidate", ...(TYPE_GATED_SLUGS.includes(t.slug) ? [t.typeUri] : [])],
        ...(mutants.length === 0 ? {} : { mutants }),
        source, steps,
      } as Vector);
      counts.vectors++;
      counts.steps += steps.length;
      const first = g.items[0]!;
      if (g.key === "invalid request") { counts.invalidRequest += steps.length; counts.tasksWithInvalidRequest++; }
      else if (g.key === "invalid response") { counts.invalidResponse += steps.length; counts.tasksWithInvalidResponse++; }
      else if (g.key.endsWith("(format only)")) counts.invalidFormatOnly += steps.length;
      else if (first.expect === "valid" && g.key === "valid request") { counts.validRequest += steps.length; counts.tasksWithValidRequest++; }
      else { counts.validResponse += steps.length; counts.tasksWithValidResponse++; }
    }
    groups.length = 0;
  }
  notGenerated.rulesNotGenerated = rulesNotGenerated(tasks);
  return { file: { format: "tt-conformance-vectors/0.1", group: "HCP", family: "hcp", clock: { start: "2026-11-12T10:00:00Z" }, vectors }, notGenerated, counts };
}

export interface Counts {
  taskVersions: number; vectors: number; steps: number;
  invalidRequest: number; invalidResponse: number; invalidFormatOnly: number; validRequest: number; validResponse: number;
  tasksWithInvalidRequest: number; tasksWithInvalidResponse: number; tasksWithValidRequest: number; tasksWithValidResponse: number;
  invalidNotGenerated: number;
}

/** Rules the specifications state as testable that a payload schema cannot catch, and why none is a vector yet. The task counts are read from the vendored spec.md files. */
function rulesNotGenerated(tasks: HcpTask[]): NotGenerated["rulesNotGenerated"] {
  const having = (re: RegExp): string[] => tasks.filter((t) => re.test(readFileSync(join(HCP_DIR, t.dir, "spec.md"), "utf8"))).map((t) => `${t.slug} ${t.version}`);
  const reason = (why: string): string => `${why} Needs an HCP Provider reachable over TSP or DIDComm with a configured person, Management Client and grants; no adapter offers that yet, and a vector with no way to run it would be a claim without a check.`;
  return [
    { rule: "permissionDenied is answered with one fixed message whatever the reason (the specification's Errors table; SPEC section 8.2.1)", tasks: having(/one fixed `message`/), reason: reason("The check compares the messages of two refusals for different causes (an unknown grant, a caller without authority), which takes two provider states.") },
    { rule: "a leg-A fetch from a party that is not the Management Client in effect is refused", tasks: having(/not the Management Client in effect/), reason: reason("It depends on which Management Client the provider has in effect.") },
    { rule: "hcp:invalidToken and the other HCP error codes in each task's Errors table", tasks: having(/hcp:invalidToken/), reason: reason("The codes depend on the state of tokens and grants held by the provider.") },
    { rule: "a re-delivered document is absorbed and answered with the original response (Repeated requests)", tasks: having(/## Repeated requests/), reason: "This is the framework's duplicate rule (group DUP), not an HCP rule; HCP adds only that a repeated state change leaves one effect, which needs a provider." },
    { rule: "side-effect, retention and proof requirements of each task (front matter: sideEffects, retention, proofRequirement, issuedAtRequirement)", tasks: having(/^proofRequirement:/m), reason: "Envelope and policy rules, not payload rules. The plain-task family (vectors/plain) tests them for the tasks in the pinned package; HCP is not in that package, and each needs a provider to answer." },
  ];
}
