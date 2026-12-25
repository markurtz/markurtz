// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The one host list CI jobs may reach: how it reads, how a host matches a `*.` entry, and the
// job's hosts the setup action hands the firewall and the network report.
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  covering,
  groupHosts,
  HOSTS_FILE,
  jobHosts,
  lineFor,
  lookup,
  main,
  matches,
  parseHosts,
  readHosts,
  SETUP_GROUPS,
} from "../../../scripts/egress.mjs";
import { captureConsole } from "@markurtz/testing/console";
import { readIn, tempDir } from "@markurtz/testing/fs";

const LIST = `# a comment

[github]
github.com     Checkout and the API
[tools]
*.ubuntu.com   Ubuntu's mirrors
[site]
markurtz.com   The site
`;

describe("parseHosts", { tags: ["sanity"] }, () => {
  test("reads each host with its group, reason and line", () => {
    expect(parseHosts(LIST)).toEqual([
      { group: "github", host: "github.com", reason: "Checkout and the API", line: 4 },
      { group: "tools", host: "*.ubuntu.com", reason: "Ubuntu's mirrors", line: 6 },
      { group: "site", host: "markurtz.com", reason: "The site", line: 8 },
    ]);
  });

  test("refuses a host outside a group, with no reason, malformed, or listed twice", () => {
    expect(() => parseHosts("github.com x")).toThrow(
      `${HOSTS_FILE}:1: github.com comes before any [group]`,
    );
    expect(() => parseHosts("[a]\ngithub.com")).toThrow("github.com needs a reason after it");
    expect(() => parseHosts("[a]\nhttps://x.com why")).toThrow(
      '"https://x.com" is not a host name',
    );
    expect(() => parseHosts("[a]\nx.com why\n[b]\nx.com again")).toThrow(
      "x.com is already listed on line 2",
    );
  });

  test("the repo's own list reads, and holds the setup groups", () => {
    const groups = new Set(readHosts().map((e) => e.group));
    for (const group of SETUP_GROUPS) expect(groups).toContain(group);
  });
});

describe("matching", { tags: ["sanity"] }, () => {
  test("a name matches itself, case and a trailing dot aside", () => {
    expect(matches("GitHub.com.", "github.com")).toBe(true);
    expect(matches("api.github.com", "github.com")).toBe(false);
  });

  test("a `*.` entry covers subdomains, not the bare domain or a look-alike", () => {
    expect(matches("archive.ubuntu.com", "*.ubuntu.com")).toBe(true);
    expect(matches("ubuntu.com", "*.ubuntu.com")).toBe(false);
    expect(matches("notubuntu.com", "*.ubuntu.com")).toBe(false);
  });

  test("covering and lookup find the first entry that covers a host", () => {
    const entries = parseHosts(LIST);
    expect(covering("a.ubuntu.com", ["github.com", "*.ubuntu.com"])).toBe("*.ubuntu.com");
    expect(covering("x.org", ["github.com"])).toBeUndefined();
    expect(lookup("markurtz.com", entries)?.group).toBe("site");
    expect(groupHosts(entries, ["github", "site"])).toEqual(["github.com", "markurtz.com"]);
  });

  test("lineFor pads the host and puts a reason after it", () => {
    expect(lineFor("x.org")).toMatch(/^x\.org {27}<why the job needs it>$/);
    expect(lineFor("x.org", "Because")).toMatch(/ Because$/);
  });
});

describe("jobHosts", { tags: ["sanity"] }, () => {
  const entries = parseHosts(
    "[github]\ngithub.com a\n[tools]\nnpmjs.org b\n[site]\nmarkurtz.com c\n",
  );

  test("the setup groups, site's with `site`, then `allow`'s lines without blanks", () => {
    expect(jobHosts(entries, "false", "")).toEqual(["github.com", "npmjs.org"]);
    expect(jobHosts(entries, "true", "  api.cloudflare.com \n\n*.r2.x.com\n")).toEqual([
      "github.com",
      "npmjs.org",
      "markurtz.com",
      "api.cloudflare.com",
      "*.r2.x.com",
    ]);
  });
});

describe("main", { tags: ["sanity"] }, () => {
  test("job writes the hosts and mode for the network report, and prints the hosts", () => {
    const dir = tempDir({ "hosts.txt": LIST });
    const out = join(dir, "egress");
    const printed = captureConsole();
    expect(main(["job", out, "audit", "true", "extra.org\n"], join(dir, "hosts.txt"))).toBe(0);
    expect(readIn(out, "allowed")).toBe("github.com\n*.ubuntu.com\nmarkurtz.com\nextra.org\n");
    expect(readIn(out, "mode")).toBe("audit\n");
    expect(printed.log).toEqual(["github.com", "*.ubuntu.com", "markurtz.com", "extra.org"]);
  });

  test("job lets through only the groups it names, and refuses one the list doesn't have", () => {
    const dir = tempDir({ "hosts.txt": LIST });
    const printed = captureConsole();
    const hosts = join(dir, "hosts.txt");
    expect(main(["job", join(dir, "a"), "block", "false", "", "github"], hosts)).toBe(0);
    expect(readIn(join(dir, "a"), "allowed")).toBe("github.com\n");
    expect(main(["job", join(dir, "b"), "block", "true", "", "github"], hosts)).toBe(0);
    expect(readIn(join(dir, "b"), "allowed")).toBe("github.com\nmarkurtz.com\n");
    expect(main(["job", join(dir, "c"), "block", "false", "", "github", "nope"], hosts)).toBe(2);
    expect(printed.error.join("\n")).toContain("no such group");
  });

  test("job refuses a mode other than block or audit", () => {
    const printed = captureConsole();
    expect(main(["job", tempDir(), "log", "false", ""])).toBe(2);
    expect(printed.error.join("\n")).toContain("egress must be block or audit, not log");
  });

  test("hosts prints the named groups' hosts, and refuses an unknown group or none", () => {
    const dir = tempDir({ "hosts.txt": LIST });
    const printed = captureConsole();
    expect(main(["hosts", "site", "github"], join(dir, "hosts.txt"))).toBe(0);
    expect(printed.log).toEqual(["github.com", "markurtz.com"]);
    expect(main(["hosts", "nope"], join(dir, "hosts.txt"))).toBe(2);
    expect(main(["hosts"])).toBe(2);
    expect(main([])).toBe(2);
    expect(printed.error.join("\n")).toContain("no such group");
  });
});
