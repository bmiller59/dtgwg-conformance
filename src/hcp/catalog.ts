// SPDX-License-Identifier: Apache-2.0
// The HCP task versions vendored under vectors/imported/hcp (see vectors/imported/hcp/PROVENANCE.json and scripts/import-hcp.ts): for each,
// its payload schemas (request, and the response sub-schema), its invalid examples, and the valid example documents extracted from its spec.md.
//
// Extraction rule (deterministic): in spec.md, every fenced block whose info string is exactly `json` that lies under a level-2 heading whose text
// is exactly `Request` or `Response` (sub-headings stay in that section) and whose content parses to an object with a string `type` and an
// object `payload` is a valid example document if its `type` is this task's `#request` or `#response`, or this task's bare type URI under `Request` (a one-way push); other blocks (error documents) are listed as uncollected. Its role is the fragment of its `type`. Blocks under any other
// level-2 heading (errors, security, and so on) are not examples and are not collected.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readInvalidExamples, type InvalidExampleEntry } from "../plain/invalid-examples.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
/**
 * Task families whose type an implementation may leave unserved altogether (VTI's specification crates hold no task for them): the vectors of these
 * name the type in `requires`, so an adapter's `notOffered` entry for the type makes them a SKIP (reach, with the cited evidence) and not a FAIL.
 */
export const TYPE_GATED_SLUGS: readonly string[] = ["hcp/delegations/end", "hcp/delegations/list"];

export const HCP_DIR = join(root, "vectors", "imported", "hcp");

type J = Record<string, unknown>;
const isObj = (v: unknown): v is J => typeof v === "object" && v !== null && !Array.isArray(v);

export interface ExampleDoc {
  /** 1-based line of the opening fence in spec.md */
  line: number;
  /** the heading the block lies under */
  section: "Request" | "Response";
  document: J;
  role: "request" | "response";
}
export interface HcpTask {
  /** `hcp/grants/request` */
  slug: string;
  version: string;
  /** `https://trusttasks.org/spec/hcp/grants/request/0.3` */
  typeUri: string;
  /** path of the version directory inside vectors/imported/hcp, for example `specs/hcp/grants/request/0.3` */
  dir: string;
  schema: J;
  invalid: InvalidExampleEntry[];
  examples: ExampleDoc[];
  /** every fenced json block under Request/Response that was not collected, with the reason */
  uncollected: { line: number; section: string; reason: string }[];
}

/** The fenced `json` blocks of a spec.md under its `## Request` and `## Response` headings. */
export function extractExamples(md: string, typeUri: string): { examples: ExampleDoc[]; uncollected: HcpTask["uncollected"] } {
  const examples: ExampleDoc[] = [];
  const uncollected: HcpTask["uncollected"] = [];
  const lines = md.split("\n");
  let section = "";
  let inFence = false;
  let fenceInfo = "";
  let start = 0;
  let buf: string[] = [];
  lines.forEach((ln, i) => {
    if (!inFence) {
      const h = /^## (.*?)\s*$/.exec(ln);
      if (h !== null) { section = h[1]!; return; }
      const f = /^```(.*)$/.exec(ln);
      if (f !== null) { inFence = true; fenceInfo = f[1]!.trim(); start = i + 1; buf = []; }
      return;
    }
    if (/^```\s*$/.test(ln)) {
      inFence = false;
      if (fenceInfo !== "json" || (section !== "Request" && section !== "Response")) return;
      try {
        const doc: unknown = JSON.parse(buf.join("\n"));
        const type = isObj(doc) ? doc["type"] : undefined;
        // a one-way task (a push) carries the bare type URI, with no fragment, and is a request
        const role = typeof type === "string" && (type.endsWith("#request") || (type === typeUri && section === "Request")) ? "request" : typeof type === "string" && type.endsWith("#response") ? "response" : undefined;
        if (!isObj(doc) || role === undefined || !isObj(doc["payload"])) uncollected.push({ line: start, section, reason: "not a document of this task (type is not this task's #request, #response or bare one-way type), for example an error document" });
        else examples.push({ line: start, section, document: doc, role });
      } catch (e) {
        uncollected.push({ line: start, section, reason: `does not parse as JSON (${(e as Error).message})` });
      }
      return;
    }
    buf.push(ln);
  });
  return { examples, uncollected };
}

/** The task version whose type URI (no fragment) is `typeUri`, or undefined. */
export function hcpTaskFor(typeUri: string): HcpTask | undefined {
  return loadHcpTasks().find((t) => t.typeUri === typeUri);
}

let cache: HcpTask[] | undefined;
/** Every vendored HCP task version, sorted by slug then version. */
export function loadHcpTasks(dir = HCP_DIR): HcpTask[] {
  if (dir === HCP_DIR && cache !== undefined) return cache;
  const base = join(dir, "specs", "hcp");
  const out: HcpTask[] = [];
  const walk = (rel: string): void => {
    for (const e of readdirSync(join(base, rel), { withFileTypes: true })) {
      if (e.isDirectory()) { if (!e.name.startsWith("_")) walk(posix.join(rel, e.name)); continue; }
      if (e.name !== "payload.schema.json") continue;
      const verDir = rel;
      const slug = `hcp/${posix.dirname(verDir)}`;
      const version = posix.basename(verDir);
      const d = join(base, verDir);
      const md = readFileSync(join(d, "spec.md"), "utf8");
      const { examples, uncollected } = extractExamples(md, `https://trusttasks.org/spec/${slug}/${version}`);
      out.push({
        slug, version, typeUri: `https://trusttasks.org/spec/${slug}/${version}`, dir: posix.join("specs/hcp", verDir),
        schema: JSON.parse(readFileSync(join(d, "payload.schema.json"), "utf8")) as J,
        invalid: readInvalidExamples(JSON.parse(readFileSync(join(d, "payload.invalid-examples.json"), "utf8"))),
        examples, uncollected,
      });
    }
  };
  walk("");
  out.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : Number(a.version.split(".")[1]) - Number(b.version.split(".")[1])));
  if (dir === HCP_DIR) cache = out;
  return out;
}
