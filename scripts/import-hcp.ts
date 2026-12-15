// SPDX-License-Identifier: Apache-2.0
// Copies the HCP trust task specifications (specs/hcp/<task>/<version>/{spec.md, payload.schema.json, payload.invalid-examples.json}) and every
// schema file their payload schemas reference (specs/hcp/_shared, _framework) from a git revision of the task-force repository into
// vectors/imported/hcp/, unchanged and under the same relative paths (so the relative $refs keep working), and records provenance.
//   node --experimental-strip-types scripts/import-hcp.ts <path to a dtgwg-trust-tasks-tf clone> [revision, default origin/main]
// The clone is read with `git show` and `git rev-parse` only: nothing is checked out or modified there.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dest = resolve(here, "../vectors/imported/hcp");
const repo = process.argv[2];
const rev = process.argv[3] ?? "origin/main";
if (repo === undefined) {
  console.error("usage: import-hcp.ts <tf-clone> [revision]");
  process.exit(2);
}
const git = (...a: string[]): string => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", maxBuffer: 1 << 28 });
const commit = git("rev-parse", `${rev}^{commit}`).trim();
const commitDate = git("show", "-s", "--format=%cs", commit).trim();
const all = git("ls-tree", "-r", "--name-only", commit, "specs/hcp").split("\n").filter((x) => x !== "");
const versions = [...new Set(all.filter((p) => p.endsWith("/spec.md") && !p.startsWith("specs/hcp/_shared/")).map((p) => posix.dirname(p)))].sort();
const want = new Set<string>();
for (const d of versions) for (const n of ["spec.md", "payload.schema.json", "payload.invalid-examples.json"]) want.add(`${d}/${n}`);
// the transitive closure of relative $ref targets (files outside the version directory)
const queue = [...want].filter((p) => p.endsWith("payload.schema.json"));
const seen = new Set<string>();
while (queue.length > 0) {
  const p = queue.pop()!;
  if (seen.has(p)) continue;
  seen.add(p);
  const text = git("show", `${commit}:${p}`);
  for (const m of text.matchAll(/"\$ref"\s*:\s*"([^"#][^"#]*)(#[^"]*)?"/g)) {
    const target = posix.normalize(posix.join(posix.dirname(p), m[1]!));
    if (!want.has(target)) want.add(target);
    queue.push(target);
  }
}
rmSync(dest, { recursive: true, force: true });
const files: { path: string; sha256: string }[] = [];
for (const p of [...want].sort()) {
  const bytes = execFileSync("git", ["-C", repo, "show", `${commit}:${p}`], { maxBuffer: 1 << 28 });
  mkdirSync(join(dest, dirname(p)), { recursive: true });
  writeFileSync(join(dest, p), bytes);
  files.push({ path: p, sha256: createHash("sha256").update(bytes).digest("hex") });
}
const provenance = {
  source: "dtgwg-trust-tasks-tf, specs/hcp/<task>/<version>/ (spec.md, payload.schema.json, payload.invalid-examples.json) and the schema files those schemas reference (specs/hcp/_shared, specs/_framework), unchanged, at the same relative paths",
  revision: rev,
  commit,
  commitDate,
  taskVersions: versions.length,
  importedOn: new Date().toISOString().slice(0, 10),
  files,
};
writeFileSync(join(dest, "PROVENANCE.json"), JSON.stringify(provenance, null, 2) + "\n");
console.log(`imported ${files.length} files (${versions.length} task versions) from ${commit}`);
