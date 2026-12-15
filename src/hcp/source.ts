// SPDX-License-Identifier: Apache-2.0
// The `source` (pin and hashes) of an HCP task version read from the vendored task-force text (vectors/imported/hcp), shared by the HCP vectors that are not
// schema-tier (src/hcp/rest.ts) and the HCP ceremony scenarios (scripts/ceremony-hcp.ts).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { jsonHashOfText, specHashOfText } from "../vectors/spec-hash.ts";
import type { VectorSource } from "../vectors/source.ts";
import { HCP_DIR, hcpTaskFor } from "./catalog.ts";

export function hcpSource(slug: string, version: string, profile?: string): VectorSource {
  const t = hcpTaskFor(`https://trusttasks.org/spec/${slug}/${version}`);
  if (t === undefined) throw new Error(`${slug} ${version} is not among the vendored HCP tasks`);
  const commit = (JSON.parse(readFileSync(join(HCP_DIR, "PROVENANCE.json"), "utf8")) as { commit: string }).commit;
  const specPath = `specs/hcp/${t.slug.slice(4)}/${t.version}/spec.md`;
  const specText = readFileSync(join(HCP_DIR, t.dir, "spec.md"), "utf8");
  const schemaText = readFileSync(join(HCP_DIR, t.dir, "payload.schema.json"), "utf8");
  return {
    slug: t.slug, version: t.version, channel: profile === undefined ? "registry" : "proposed",
    ...(profile === undefined ? {} : { profile, note: "Ceremony scenario step (docs/40): the task is a Trust Tasks specification (tfRef, status draft); the choreography around it is a suite proposal and advisory. The result of running it is evidence of kind complete-ceremony, never a conformance result." }),
    ref: `suite:vectors/imported/hcp/${specPath}`,
    pinnedDigest: `sha256:${createHash("sha256").update(specText).digest("hex")}`,
    tfRef: { repoPath: specPath, commit, status: "draft" },
    tfCommit: commit, specHash: specHashOfText(specText), schemaHash: jsonHashOfText(schemaText),
  } as VectorSource;
}
