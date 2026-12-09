#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project
//MISE description="Fail on a runtime dependency licence outside the allowlist"
//MISE hide=true
//USAGE arg "[dir]" help="The package folder" default="."
//
// Reads `pnpm licenses list --prod --json` in the package folder and fails on any
// licence expression the allowlist below does not satisfy. CommonJS, so it runs
// as is under the root package.json's "type": "module".
const { execFileSync } = require("child_process");
const allowedSet = new Set([
	"apache-2.0",
	"apache-2.0 with llvm-exception",
	"mit",
	"bsd-2-clause",
	"bsd-3-clause",
	"isc",
	"unicode-3.0",
	"unicode-dfs-2016",
	"cc0-1.0",
	"zlib",
	"mpl-2.0",
	"ofl-1.1",
]);
function isAllowed(expr) {
	const s = String(expr || "").trim();
	if (!s) return false;
	let pos = 0;
	function skipWs() {
		while (pos < s.length && /\s/.test(s[pos])) pos += 1;
	}
	function matchOp(op) {
		const sub = s.slice(pos);
		const m = op === "OR" ? /^OR(?=\s|\(|\)|$)/.exec(sub) : /^AND(?=\s|\(|\)|$)/.exec(sub);
		if (!m) return false;
		pos += m[0].length;
		return true;
	}
	function parseOr() {
		let val = parseAnd();
		if (val === null) return null;
		while (true) {
			const saved = pos;
			skipWs();
			if (!matchOp("OR")) {
				pos = saved;
				break;
			}
			const rhs = parseAnd();
			if (rhs === null) return null;
			val = val || rhs;
		}
		return val;
	}
	function parseAnd() {
		let val = parsePrimary();
		if (val === null) return null;
		while (true) {
			const saved = pos;
			skipWs();
			if (!matchOp("AND")) {
				pos = saved;
				break;
			}
			const rhs = parsePrimary();
			if (rhs === null) return null;
			val = val && rhs;
		}
		return val;
	}
	function parsePrimary() {
		skipWs();
		if (pos >= s.length) return null;
		if (s[pos] === "(") {
			pos += 1;
			const val = parseOr();
			if (val === null) return null;
			skipWs();
			if (s[pos] !== ")") return null;
			pos += 1;
			return val;
		}
		if (matchOp("OR") || matchOp("AND")) return null;
		const start = pos;
		let depth = 0;
		while (pos < s.length) {
			const ch = s[pos];
			if (ch === "(") {
				depth += 1;
				pos += 1;
			} else if (ch === ")") {
				if (depth === 0) break;
				depth -= 1;
				pos += 1;
			} else if (depth === 0 && /^\s+(?:OR|AND)(?=\s|\(|\)|$)/.test(s.slice(pos))) {
				break;
			} else {
				pos += 1;
			}
		}
		if (depth !== 0) return null;
		const atom = s.slice(start, pos).trim().toLowerCase();
		return atom ? allowedSet.has(atom) : null;
	}
	const res = parseOr();
	skipWs();
	return res === true && pos === s.length;
}
const raw =
	execFileSync("pnpm", ["licenses", "list", "--prod", "--json"], {
		cwd: process.env.usage_dir || ".",
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024,
	}).trim() || "{}";
const data = JSON.parse(raw);
let checked = 0;
let failures = 0;
for (const [lic, entries] of Object.entries(data)) {
	const list = Array.isArray(entries) ? entries : [];
	checked += list.length;
	if (!isAllowed(lic)) {
		for (const pkg of list) {
			failures += 1;
			const ver = Array.isArray(pkg.versions) ? pkg.versions.join(",") : pkg.version || "";
			const msg = `node:scan: ${pkg.name}@${ver} uses non-allowlisted license ${JSON.stringify(lic)}`;
			console.error(`error: ${msg}`);
			if (process.env.CI === "true") console.log(`::error::${msg}`);
		}
	}
}
console.log(`-- node: checked ${checked} runtime packages (${failures} outside the allowlist)`);
if (failures > 0) process.exit(1);
