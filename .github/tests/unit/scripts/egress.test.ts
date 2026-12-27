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
  lineFor,
  lookup,
  main,
  matches,
  readHosts,
} from "../../../scripts/egress.mjs";
import { asCommand } from "../../helpers/script";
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

/** A list file holding this text, read as the scripts read the repo's. */
const parseHosts = (text: string) => readHosts(join(tempDir({ "hosts.txt": text }), "hosts.txt"));

describe("readHosts", { tags: ["sanity"] }, () => {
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
    const entries = readHosts();
    const setup = ["github", "github-files", "mise", "tools"];
    for (const group of setup) expect(entries.map((e) => e.group)).toContain(group);
    // A job that names no group gets exactly theirs.
    captureConsole();
    const dir = tempDir();
    expect(main(["job", dir, "block", "false", ""])).toBe(0);
    expect(readIn(dir, "allowed")).toBe(`${groupHosts(entries, setup).join("\n")}\n`);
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

describe("main", { tags: ["sanity"] }, () => {
  test("runs its command line when node runs it as a script", async () => {
    const { code, error } = await asCommand("egress.mjs");
    expect(code).toBe(2);
    expect(error).toHaveLength(1);
  });

  test("job writes the hosts and mode for the network report, and prints the hosts", () => {
    const dir = tempDir({ "hosts.txt": LIST });
    const out = join(dir, "egress");
    const printed = captureConsole();
    // The setup groups, the site's with `site`, then `allow`'s lines without blanks or spaces.
    const allow = "  extra.org \n\n*.r2.x.com\n";
    expect(main(["job", out, "audit", "true", allow], join(dir, "hosts.txt"))).toBe(0);
    expect(readIn(out, "allowed")).toBe(
      "github.com\n*.ubuntu.com\nmarkurtz.com\nextra.org\n*.r2.x.com\n",
    );
    expect(readIn(out, "mode")).toBe("audit\n");
    expect(printed.log).toEqual([
      "github.com",
      "*.ubuntu.com",
      "markurtz.com",
      "extra.org",
      "*.r2.x.com",
    ]);
    // Without `site` and with nothing allowed, only the setup groups' hosts.
    const plain = join(dir, "plain");
    expect(main(["job", plain, "block", "false", ""], join(dir, "hosts.txt"))).toBe(0);
    expect(readIn(plain, "allowed")).toBe("github.com\n*.ubuntu.com\n");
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
