// SPDX-License-Identifier: Apache-2.0
// Validation of an HCP request or response payload against the pinned schemas under vectors/imported/hcp. The payload schemas reference
// shared definitions in other files by relative path; those files are folded into one schema (each under $defs, keyed by its path in the
// vendored tree, with every reference inside it re-pointed) so the suite's small validator (src/plain/schema.ts) can check them. The vendored
// files are never edited: the folded schema exists only in memory.
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { validate } from "../plain/schema.ts";
import { HCP_DIR, type HcpTask } from "./catalog.ts";

type J = Record<string, unknown>;
const isObj = (v: unknown): v is J => typeof v === "object" && v !== null && !Array.isArray(v);
const enc = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

export interface FoldedSchemas { request: J; response: J | undefined }

/** Fold the schema at `dir`/payload.schema.json (a version directory inside the vendored tree) with every file it references. */
export function foldSchemas(task: Pick<HcpTask, "schema" | "dir">, hcpDir = HCP_DIR): FoldedSchemas {
  const taskFile = posix.join(task.dir, "payload.schema.json");
  const defs: J = isObj(task.schema["$defs"]) ? { ...(task.schema["$defs"] as J) } : {};
  const loaded = new Set<string>();
  const rewrite = (node: unknown, file: string, isTask: boolean): unknown => {
    if (Array.isArray(node)) return node.map((x) => rewrite(x, file, isTask));
    if (!isObj(node)) return node;
    const out: J = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === "$ref" && typeof v === "string") {
        const hash = v.indexOf("#");
        const path = hash < 0 ? v : v.slice(0, hash);
        const frag = hash < 0 ? "" : v.slice(hash);
        if (path === "") out[k] = isTask || frag.startsWith("#") && !frag.startsWith("#/") ? v : `#/$defs/${enc(file)}${frag.slice(1)}`;
        else {
          const target = posix.normalize(posix.join(posix.dirname(file), path));
          include(target);
          out[k] = `#/$defs/${enc(target)}${frag.startsWith("#/") ? frag.slice(1) : ""}`;
        }
      } else out[k] = rewrite(v, file, isTask);
    }
    return out;
  };
  const include = (file: string): void => {
    if (loaded.has(file)) return;
    loaded.add(file);
    const s = JSON.parse(readFileSync(join(hcpDir, file), "utf8")) as unknown;
    defs[file] = rewrite(s, file, false);
  };
  const body = rewrite({ ...task.schema, $defs: undefined }, taskFile, true) as J;
  delete body["$defs"];
  const ownDefs = rewrite({ x: task.schema["$defs"] ?? {} }, taskFile, true) as { x: J };
  const request: J = { ...body, $defs: { ...ownDefs.x, ...Object.fromEntries(Object.entries(defs).filter(([k]) => loaded.has(k))) } };
  const hasResponse = isObj(task.schema["$defs"]) && Object.values(task.schema["$defs"] as J).some((d) => isObj(d) && d["$anchor"] === "response");
  const response: J | undefined = hasResponse ? { $defs: request["$defs"], $ref: "#response" } : undefined;
  return { request, response };
}

/**
 * Deliberate mutants of the HCP payload check (the reference oracle's `validatePayload`). Each breaks one thing a payload schema does; a vector
 * names the mutants that make one of its steps give the wrong verdict (the generator computes which, so none is declared by hand).
 */
export const HCP_MUTANTS = {
  hcpNoValidation: "accepts every HCP payload without checking it against the schema",
  hcpRejectAll: "rejects every HCP payload, valid or not",
  hcpOpenPayload: "accepts unknown members where the HCP payload schema is closed (additionalProperties false is ignored)",
  hcpIgnoreRequired: "accepts a payload that lacks a member the HCP payload schema requires",
  hcpLooseValues: "accepts a member whose value breaks a pattern, length, size, enumeration, constant or bound of the HCP payload schema",
  hcpWrongRole: "checks every payload, a response's included, against the request payload schema",
} as const;
export type HcpMutant = keyof typeof HCP_MUTANTS;
export const HCP_MUTANT_IDS = Object.keys(HCP_MUTANTS) as HcpMutant[];

const SCHEMA_MAPS = new Set(["properties", "patternProperties", "$defs", "dependentSchemas"]);
const INSTANCE_DATA = new Set(["examples", "default", "const", "enum"]);
const LOOSE = new Set(["pattern", "minLength", "maxLength", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minItems", "maxItems", "uniqueItems", "enum", "const", "format", "minProperties", "maxProperties"]);
/** A copy of a schema without the keywords `drop` names (at schema positions only: a member called `required` or `pattern` stays). */
function strip(node: unknown, drop: (key: string, value: unknown) => boolean, inMap = false): unknown {
  if (Array.isArray(node)) return node.map((x) => strip(x, drop));
  if (!isObj(node)) return node;
  const out: J = {};
  for (const [k, v] of Object.entries(node)) {
    if (inMap) out[k] = strip(v, drop);
    else if (drop(k, v)) continue;
    else if (INSTANCE_DATA.has(k)) out[k] = v;
    else out[k] = strip(v, drop, SCHEMA_MAPS.has(k));
  }
  return out;
}
const MUTATIONS: Partial<Record<HcpMutant, (k: string, v: unknown) => boolean>> = {
  hcpOpenPayload: (k, v) => k === "additionalProperties" && v === false,
  hcpIgnoreRequired: (k) => k === "required",
  hcpLooseValues: (k) => LOOSE.has(k),
};
const folded = new Map<string, FoldedSchemas>();
const mutated = new Map<string, FoldedSchemas>();

const foldedFor = (task: HcpTask): FoldedSchemas => {
  let f = folded.get(task.dir);
  if (f === undefined) { f = foldSchemas(task); folded.set(task.dir, f); }
  return f;
};
const schemasFor = (task: HcpTask, mutant: HcpMutant | undefined): FoldedSchemas => {
  const f = foldedFor(task);
  const drop = mutant === undefined ? undefined : MUTATIONS[mutant];
  if (drop === undefined) return f;
  const key = `${task.dir}\u0000${mutant}`;
  let m = mutated.get(key);
  if (m === undefined) {
    const request = strip(f.request, drop) as J;
    m = { request, response: f.response === undefined ? undefined : ({ $defs: request["$defs"], $ref: "#response" } as J) };
    mutated.set(key, m);
  }
  return m;
};

/**
 * Errors of `payload` under the task's request or response payload schema; empty when valid. `format` is asserted unless `formats` is false
 * (the task force's build asserts it; whether a consumer must is an open question, see src/plain/invalid-examples.ts). A response with no
 * response payload schema is an error. `mutant` applies one of HCP_MUTANTS.
 */
export function payloadErrors(task: HcpTask, role: "request" | "response", payload: unknown, opts: { formats?: boolean; mutant?: HcpMutant } = {}): string[] {
  const mutant = opts.mutant;
  if (mutant === "hcpNoValidation") return [];
  if (mutant === "hcpRejectAll") return ["rejected by mutant hcpRejectAll"];
  const f = schemasFor(task, mutant);
  const schema = role === "request" || mutant === "hcpWrongRole" ? f.request : f.response;
  if (schema === undefined) return [`${task.slug} ${task.version} has no response payload schema`];
  return validate(schema, payload, { formats: opts.formats !== false });
}
