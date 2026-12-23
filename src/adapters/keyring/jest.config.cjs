// SPDX-License-Identifier: Apache-2.0
// jest configuration for the keyring adapter host: openvti-keyring's own jest configuration (so its babel, module mapping and setup apply to its
// code), re-rooted at its core package and pointed at the host file in this folder. KR_ROOT is a read-only EXPORT of the keyring ref with its
// dependencies installed (see launcher.ts); nothing is written there: the jest cache goes to KR_JEST_CACHE.
const path = require("node:path");
const krRoot = process.env.KR_ROOT;
if (!krRoot) throw new Error("KR_ROOT is not set (an export of the openvti-keyring ref with its dependencies installed)");
const core = path.join(krRoot, "packages/core");
const base = require(path.join(core, "jest.config.js"));
module.exports = {
  ...base,
  rootDir: core,
  roots: [__dirname, core],
  testRegex: "keyring-host\\.jest\\.ts$",
  testPathIgnorePatterns: [],
  testTimeout: 6 * 60 * 60 * 1000,
  modulePaths: [path.join(core, "node_modules"), path.join(krRoot, "node_modules")],
  cacheDirectory: process.env.KR_JEST_CACHE || path.join(require("node:os").tmpdir(), "kr-adapter", "jest-cache"),
};
