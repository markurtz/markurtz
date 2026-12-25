// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The egress proxy act's job containers go through (.mise/tasks/repo/lib/act.ts): it lets
 * through the hosts in .github/egress-hosts.txt, as the firewall does on GitHub, and refuses
 * any other with a 403, writing the host to a log, one per line.
 *
 * It tunnels `CONNECT host:port` and forwards plain `http://` requests; it never looks inside
 * TLS. act runs each job with spawnSync, which blocks act.ts's event loop, so the proxy runs as
 * a process of its own: it prints its port once it listens, and exits when its stdin closes.
 *
 * Usage: `node .mise/tasks/repo/lib/egress-proxy.ts <hosts-file> <log>`
 *
 * @module
 */

import { appendFileSync } from "node:fs";
import { createServer, request, type IncomingMessage, type Server } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  covering,
  groupHosts,
  HOSTS_FILE,
  readHosts,
  RUNNER,
  UNNEEDED,
} from "../../../../.github/scripts/egress.mjs";

/** Headers meant for the proxy alone, never passed on. */
const HOP = new Set(["proxy-connection", "proxy-authorization", "connection", "keep-alive"]);

/** A list entry, as egress.mjs reads it. */
type Entry = { readonly group: string; readonly host: string };

/**
 * The patterns act's jobs may reach: every group but unneeded and runner. act can't tell which job turns
 * on `site` or `cloudflare` through the setup action, so every job gets them all.
 */
const allowedHosts = (entries: readonly Entry[]): string[] => {
  const groups = [...new Set(entries.map((e) => e.group))].filter(
    (g) => g !== UNNEEDED && g !== RUNNER,
  );
  return groupHosts(entries, groups);
};

/** The unneeded and runner groups' patterns: refused, but never reported. */
export const unneededHosts = (entries: readonly Entry[]): string[] =>
  groupHosts(entries, [UNNEEDED, RUNNER]);

/**
 * A host and port from `host[:port]`, and nothing else: no path, no user name. IPv6 loses its
 * brackets, and a port that is written is the one used, 80 included.
 *
 * @throws When the text is anything but a host and an optional port.
 */
const target = (authority: string, port = 443): { host: string; port: number } => {
  const m = /^(?:\[([0-9a-f:.]+)\]|([a-z0-9._-]+))(?::(\d{1,5}))?$/i.exec(authority);
  const to = m?.[3] === undefined ? port : Number(m[3]);
  if (!m || to < 1 || to > 65_535) throw new Error(`not a host and port: ${authority}`);
  return { host: (m[1] ?? m[2] ?? "").toLowerCase(), port: to };
};

/** The 403 body for a refused host. */
const refusal = (host: string): string => `egress proxy: ${host} is not in ${HOSTS_FILE}\n`;

/** What the proxy lets through and where it tells of what it refused. */
type Options = {
  /** The hosts file's entries: it lets through every group's but unneeded's and runner's. */
  readonly entries: readonly Entry[];
  /** Called with each refused host. */
  readonly refused: (host: string) => void;
};

/** A proxy server, not yet listening. */
export const proxy = ({ entries, refused }: Options): Server => {
  const allowed = allowedHosts(entries);
  const allows = (host: string): boolean => covering(host, allowed) !== undefined;
  const server = createServer((req, res) => {
    let url: URL;
    try {
      url = new URL(req.url ?? "");
    } catch {
      res
        .writeHead(400, { "content-type": "text/plain" })
        .end("egress proxy: not a proxy request\n");
      return;
    }
    const { host } = target(url.host, 80);
    if (url.protocol !== "http:" || !allows(host)) {
      refused(host);
      res.writeHead(403, { "content-type": "text/plain" }).end(refusal(host));
      return;
    }
    const headers = Object.fromEntries(
      Object.entries(req.headers).filter(([name]) => !HOP.has(name)),
    );
    const upstream = request(
      { host, port: url.port || 80, method: req.method, path: url.pathname + url.search, headers },
      (reply: IncomingMessage) => {
        res.writeHead(reply.statusCode ?? 502, reply.headers);
        reply.pipe(res);
      },
    );
    upstream.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
      res.end();
    });
    // A client that goes away takes its request upstream with it.
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  });
  server.on("connect", (req: IncomingMessage, client: Socket, head: Buffer) => {
    client.on("error", () => client.destroy());
    let host: string;
    let port: number;
    try {
      ({ host, port } = target(req.url ?? ""));
    } catch {
      // Not a host and port: answered, never a crash that takes every job's network down.
      client.end("HTTP/1.1 400 Bad Request\r\nconnection: close\r\n\r\n");
      return;
    }
    if (!allows(host)) {
      refused(host);
      const body = refusal(host);
      client.end(
        `HTTP/1.1 403 Forbidden\r\ncontent-type: text/plain\r\ncontent-length: ${Buffer.byteLength(body)}\r\nconnection: close\r\n\r\n${body}`,
      );
      return;
    }
    let open = false;
    const upstream = connect(port, host, () => {
      open = true;
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on("error", () => {
      if (open) client.destroy();
      else client.end("HTTP/1.1 502 Bad Gateway\r\nconnection: close\r\n\r\n");
    });
    client.on("close", () => upstream.destroy());
  });
  server.on("clientError", (_error, socket: Socket) => socket.destroy());
  return server;
};

/**
 * Starts the proxy on one address, the one act's containers reach (act.ts's bindAddress), never
 * on every interface: another machine on the network has no use for it. Resolves to its port.
 */
export const listen = (server: Server, host: string): Promise<number> =>
  new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(0, host, () => done((server.address() as AddressInfo).port));
  });

/* v8 ignore start -- runs only as act.ts's child process */
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file = HOSTS_FILE, log, address] = process.argv.slice(2);
  if (!log || !address) {
    console.error("usage: egress-proxy.ts <hosts-file> <log> <address>");
    process.exit(2);
  }
  const server = proxy({
    entries: readHosts(file),
    refused: (host) => appendFileSync(log, `${host}\n`),
  });
  console.log(await listen(server, address));
  process.stdin.on("data", () => {});
  process.stdin.on("end", () => process.exit(0));
}
/* v8 ignore stop */
