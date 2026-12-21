// SPDX-License-Identifier: Apache-2.0
// Reading a member of a received document's payload by a path (the `payload` and `agree` checks and `$received` of the ceremony runner, docs/43 and docs/44).
// A path is dotted segments (`entry.classification.categories.0`; an array element by its index, a negative index counting from the end). A segment in square brackets selects from an array by a member's value:
// `[eventType=grant.issued]` is the first element whose `eventType` is the string `grant.issued` (the value may itself contain dots), and `[*eventType=grant.issued]` is the
// array of every element that matches, so a check can count them (`length`). A segment that finds nothing leaves the whole path absent (undefined).

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The segments of a path: split on dots outside square brackets. */
export function pathSegments(path: string): string[] {
  const out: string[] = [];
  let cur = "", depth = 0;
  for (const ch of path) {
    if (ch === "[") depth++;
    if (ch === "]") depth = Math.max(0, depth - 1);
    if (ch === "." && depth === 0) { out.push(cur); cur = ""; continue; }
    cur += ch;
  }
  out.push(cur);
  return out;
}

const SELECT = /^\[(\*?)([^=\]]+)=(.*)\]$/s;

/** The value at `path` under `root`, or undefined where any segment finds nothing. */
export function readPath(root: unknown, path: string): unknown {
  let cur: unknown = root;
  for (const seg of pathSegments(path)) {
    if (cur === undefined) return undefined;
    const sel = SELECT.exec(seg);
    if (sel !== null) {
      if (!Array.isArray(cur)) return undefined;
      const hits = cur.filter((e) => isObj(e) && String(e[sel[2]!]) === sel[3]);
      cur = sel[1] === "*" ? hits : hits[0];
    } else if (Array.isArray(cur) && /^-\d+$/.test(seg)) cur = cur[cur.length + Number(seg)]; // a negative index counts from the end: -1 is the last element
    else cur = typeof cur === "object" && cur !== null ? (cur as Record<string, unknown>)[seg] : undefined;
  }
  return cur;
}

/** Does the array hold `value`: an element equal to it, or an object element whose `type` is it (the shape of a discovery answer's `supportedTypes`)? */
export function arrayIncludes(arr: unknown, value: unknown): boolean {
  return Array.isArray(arr) && arr.some((e) => JSON.stringify(e) === JSON.stringify(value) || (isObj(e) && JSON.stringify(e.type) === JSON.stringify(value)));
}
