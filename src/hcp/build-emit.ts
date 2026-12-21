// SPDX-License-Identifier: Apache-2.0
// Group EM-HCP (vectors/hcp-emit/em-hcp.json): the producer class (docs/04 section 11.8) for the HCP task versions vendored under
// vectors/imported/hcp. One vector per task version (54): the implementation is asked to emit the request of that version through its own
// builders, and the harness checks the document against the version's request payload schema and the envelope policy of its front matter
// (src/hcp/emit.ts). A version the implementation does not emit is a SKIP (`emit:<type>` not in its declared `emits`), never a pass, so
// "N of 54 emitted" is read from the run. Content and authority are not checked (docs/02 section 5). The oracle does not emit HCP documents.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { jsonHashOfText, specHashOfText } from "../vectors/spec-hash.ts";
import type { Vector, VectorFile } from "../vectors/types.ts";
import { HCP_DIR, loadHcpTasks, type HcpTask } from "./catalog.ts";
import { hcpEmitPolicy } from "./emit.ts";
import { createHash } from "node:crypto";

const sha = (s: string): string => createHash("sha256").update(s).digest("hex");

export function buildHcpEmit(): { file: VectorFile; count: number } {
  const tasks = loadHcpTasks();
  const commit = (JSON.parse(readFileSync(join(HCP_DIR, "PROVENANCE.json"), "utf8")) as { commit: string }).commit;
  const newest = (t: HcpTask): boolean => !tasks.some((o) => o.slug === t.slug && Number(o.version.split(".")[1]) > Number(t.version.split(".")[1]));
  const vectors: Vector[] = tasks.map((t, i) => {
    const specText = readFileSync(join(HCP_DIR, t.dir, "spec.md"), "utf8");
    const schemaText = readFileSync(join(HCP_DIR, t.dir, "payload.schema.json"), "utf8");
    const specPath = `specs/hcp/${t.slug.slice(4)}/${t.version}/spec.md`;
    const p = hcpEmitPolicy(t);
    return {
      id: `EM-HCP-${String(i + 1).padStart(3, "0")}`,
      title: `${t.slug} ${t.version}: the document the implementation emits for this task conforms to its payload schema and declared policy`,
      tier: 1,
      spec: [
        `payload schema of ${t.typeUri} (dtgwg-trust-tasks-tf ${commit.slice(0, 8)}, ${specPath.replace("spec.md", "payload.schema.json")})`,
        `declared policy (${specPath} front matter): proofRequirement.request REQUIRED=${p.proofRequired}, issuedAtRequirement REQUIRED=${p.issuedAtRequired}, recipient party REQUIRED=${p.recipientRequired}`,
        "SPEC.md:1115 (7.1 item 3: a producer emits a payload that validates against the specification's schema); SPEC.md 7.2 item 8 (a proof with no recipient on a non-bearer task is malformed)",
        "specs/hcp/grants/revoke/0.1/spec.md:120 (a Management Client sends a token only to the provider VID; the suite checks that an emitted document carries no token in ext and none outside the payload's accessToken)",
        "Mechanics only: the suite does not check what the document asks for or whether anyone is authorised to ask (docs/02 section 5)",
      ],
      clarify: null,
      requires: ["optional:emit", `emit:${t.typeUri}`],
      source: {
        slug: t.slug, version: t.version, channel: "registry" as const,
        ref: `suite:vectors/imported/hcp/${specPath}`,
        pinnedDigest: `sha256:${sha(specText)}`,
        tfRef: { repoPath: specPath, commit, status: "draft" as const },
        tfCommit: commit, specHash: specHashOfText(specText), schemaHash: jsonHashOfText(schemaText),
        ...(newest(t) ? {} : { versionRole: "older" as const }),
      },
      steps: [{ emit: { type: t.typeUri, args: { recipient: "$X" } }, expect: { disposition: "emitted", plainType: t.typeUri } }],
    } as Vector;
  });
  return { file: { format: "tt-conformance-vectors/0.1", group: "EM-HCP", family: "emit", clock: { start: "2026-11-12T10:00:00Z" }, vectors }, count: vectors.length };
}
