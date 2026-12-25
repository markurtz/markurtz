// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The proxy act's job containers go through: it lets through the listed hosts, plain HTTP and
// CONNECT tunnels alike, and refuses the rest with a 403 it logs. Each test runs it for real on
// 127.0.0.1 against a local server; nothing reaches the internet.
import { once } from "node:events";
import { createServer as createHttpServer, request, type Server } from "node:http";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { afterAll, beforeAll, describe, expect, onTestFinished, test } from "vitest";
import { readHosts } from "../../../../../.github/scripts/egress.mjs";
import { listen, proxy, unneededHosts } from "../../../../tasks/repo/lib/egress-proxy";
import { server as mocks } from "@markurtz/testing/setup-node";

// The mock server answers raw sockets too, so it would stand in for these local servers.
beforeAll(() => mocks.close());
afterAll(() => mocks.listen({ onUnhandledFrame: "error" }));

/** Listens on 127.0.0.1 until the test ends; resolves to the port. */
const serve = async (server: Server | ReturnType<typeof createServer>): Promise<number> => {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  onTestFinished(() => void server.close());
  return (server.address() as AddressInfo).port;
};

type Entries = Parameters<typeof proxy>[0]["entries"];

/** A proxy on 127.0.0.1 for a hosts file's entries; its port and the hosts it refused. */
const startWith = async (entries: Entries): Promise<{ port: number; refused: string[] }> => {
  const refused: string[] = [];
  const server = proxy({ entries, refused: (host) => void refused.push(host) });
  const port = await listen(server, "127.0.0.1");
  onTestFinished(() => {
    server.closeAllConnections();
    server.close();
  });
  return { port, refused };
};

/** A proxy on 127.0.0.1 that lets through `allowed`; its port and the hosts it refused. */
const start = (allowed: string[]): Promise<{ port: number; refused: string[] }> =>
  startWith(allowed.map((host) => ({ group: "node", host })));

/** A plain HTTP request through the proxy at `port`: its status and body. */
const get = (port: number, url: string): Promise<{ status: number; body: string }> =>
  new Promise((done, fail) => {
    const req = request({
      host: "127.0.0.1",
      port,
      path: url,
      headers: { host: new URL(url).host },
    });
    req.on("response", (res) => {
      let body = "";
      res.setEncoding("utf8").on("data", (chunk: string) => (body += chunk));
      res.on("end", () => done({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", fail).end();
  });

/** Opens a CONNECT tunnel through the proxy at `port`: the reply's head and the socket. */
const tunnel = (port: number, authority: string): Promise<{ head: string; socket: Socket }> =>
  new Promise((done, fail) => {
    const socket = connect(port, "127.0.0.1", () =>
      socket.write(`CONNECT ${authority} HTTP/1.1\r\nhost: ${authority}\r\n\r\n`),
    );
    let head = "";
    const onData = (chunk: Buffer): void => {
      head += chunk.toString("latin1");
      if (!head.includes("\r\n\r\n")) return;
      socket.off("data", onData);
      done({ head, socket });
    };
    socket.on("data", onData).on("error", fail);
  });

describe("the allow list", { tags: ["sanity"] }, () => {
  test("is every listed group but unneeded and runner", async () => {
    const upstream = await serve(createHttpServer((_, res) => res.end("ok")));
    const { port, refused } = await startWith([
      { group: "node", host: "localhost" },
      { group: "site", host: "127.0.0.1" },
      { group: "unneeded", host: "telemetry.example.com" },
      { group: "runner", host: "*.runner.example.com" },
    ]);
    expect((await get(port, `http://localhost:${upstream}/`)).status).toBe(200);
    expect((await get(port, `http://127.0.0.1:${upstream}/`)).status).toBe(200);
    expect((await get(port, "http://telemetry.example.com/")).status).toBe(403);
    expect((await get(port, "http://a.runner.example.com/")).status).toBe(403);
    expect(refused).toEqual(["telemetry.example.com", "a.runner.example.com"]);
  });

  test("lets no GitHub runner host through, though [runner] covers every github.com subdomain", async () => {
    const entries = readHosts();
    const { port, refused } = await startWith(entries);
    expect((await get(port, "http://actions-proxy.github.com/")).status).toBe(403);
    expect((await get(port, "http://glb-1a2b.github.com/")).status).toBe(403);
    expect(refused).toEqual(["actions-proxy.github.com", "glb-1a2b.github.com"]);
    // The hosts the jobs do need are listed outside those two groups.
    const unneeded = unneededHosts(entries);
    for (const host of ["github.com", "api.github.com", "registry.npmjs.org", "markurtz.com"])
      expect(unneeded).not.toContain(host);
  });
});

describe("a tunnel's target", { tags: ["sanity"] }, () => {
  test.each([
    ["example.com:443", "example.com"],
    ["example.com", "example.com"],
    ["[::1]:8080", "::1"],
    ["Example.com:8443", "example.com"],
  ])("%s names the host %s", async (authority, host) => {
    const { port, refused } = await start(["localhost"]);
    const { head, socket } = await tunnel(port, authority);
    onTestFinished(() => void socket.destroy());
    expect(head).toMatch(/^HTTP\/1\.1 403 /);
    expect(refused).toEqual([host]);
  });

  test("a port that is written is the one used", async () => {
    const seen: number[] = [];
    const upstream = await serve(createServer((socket) => void seen.push(socket.localPort ?? 0)));
    const { port } = await start(["127.0.0.1"]);
    const { head, socket } = await tunnel(port, `127.0.0.1:${upstream}`);
    onTestFinished(() => void socket.destroy());
    expect(head).toMatch(/^HTTP\/1\.1 200 /);
    await expect.poll(() => seen).toEqual([upstream]);
  });

  test.each(["user@example.com:443", "example.com:443/x", "example.com:0", "example.com:70000"])(
    "%j is no host and port",
    async (authority) => {
      const { port, refused } = await start(["example.com"]);
      const { head, socket } = await tunnel(port, authority);
      onTestFinished(() => void socket.destroy());
      expect(head).toMatch(/^HTTP\/1\.1 400 /);
      expect(refused).toEqual([]);
    },
  );
});

describe("the proxy", { tags: ["sanity"] }, () => {
  test("forwards a plain request to an allowed host", async () => {
    const seen: string[] = [];
    const upstream = await serve(
      createHttpServer((req, res) => {
        seen.push(`${req.method} ${req.url}`);
        res.end("from upstream");
      }),
    );
    const { port, refused } = await start(["localhost"]);
    const reply = await get(port, `http://localhost:${upstream}/path?q=1`);
    expect(reply).toEqual({ status: 200, body: "from upstream" });
    expect(seen).toEqual(["GET /path?q=1"]);
    expect(refused).toEqual([]);
  });

  test("refuses and logs a plain request to an unlisted host", async () => {
    const { port, refused } = await start(["localhost"]);
    const reply = await get(port, "http://cdn.example.com/x");
    expect(reply).toEqual({
      status: 403,
      body: "egress proxy: cdn.example.com is not in .github/egress-hosts.txt\n",
    });
    expect(reply.body).toContain(".github/egress-hosts.txt");
    expect(refused).toEqual(["cdn.example.com"]);
  });

  test("tunnels bytes to an allowed host", async () => {
    const echo = createServer((socket) => socket.pipe(socket));
    const upstream = await serve(echo);
    const { port, refused } = await start(["127.0.0.1"]);
    const { head, socket } = await tunnel(port, `127.0.0.1:${upstream}`);
    onTestFinished(() => void socket.destroy());
    expect(head).toMatch(/^HTTP\/1\.1 200 /);
    socket.write("ping");
    const [echoed] = (await once(socket, "data")) as [Buffer];
    expect(echoed.toString()).toBe("ping");
    expect(refused).toEqual([]);
  });

  test("refuses and logs a tunnel to an unlisted host, without connecting", async () => {
    const { port, refused } = await start(["127.0.0.1"]);
    const { head, socket } = await tunnel(port, "evil.example.com:443");
    onTestFinished(() => void socket.destroy());
    expect(head).toMatch(/^HTTP\/1\.1 403 /);
    expect(refused).toEqual(["evil.example.com"]);
  });

  test("answers 400 to a tunnel to something that isn't a host and port, and keeps running", async () => {
    const { port, refused } = await start(["127.0.0.1"]);
    const { head, socket } = await tunnel(port, "host:port");
    onTestFinished(() => void socket.destroy());
    expect(head).toMatch(/^HTTP\/1\.1 400 /);
    expect(refused).toEqual([]);
    expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(400);
  });

  test("lets a wildcard cover subdomains only, as the firewall does", async () => {
    const { port, refused } = await start(["*.localhost"]);
    expect((await get(port, "http://localhost/")).status).toBe(403);
    expect(refused).toEqual(["localhost"]);
  });

  test("answers 400 to a request that isn't for a proxy", async () => {
    const { port, refused } = await start(["localhost"]);
    const reply = await fetch(`http://127.0.0.1:${port}/`);
    expect(reply.status).toBe(400);
    expect(refused).toEqual([]);
  });

  test("answers 502 when an allowed host refuses the connection, plain or tunneled", async () => {
    const { port } = await start(["127.0.0.1"]);
    const closed = createServer();
    closed.listen(0, "127.0.0.1");
    await once(closed, "listening");
    const { port: dead } = closed.address() as AddressInfo;
    closed.close();
    await once(closed, "close");
    expect((await get(port, `http://127.0.0.1:${dead}/`)).status).toBe(502);
    expect((await tunnel(port, `127.0.0.1:${dead}`)).head).toMatch(/^HTTP\/1\.1 502 /);
  });

  test("closes a tunnel when either end drops it", async () => {
    const ends: Socket[] = [];
    const upstream = await serve(
      createServer((socket) => void ends.push(socket.on("error", () => {}))),
    );
    const { port } = await start(["127.0.0.1"]);
    const first = await tunnel(port, `127.0.0.1:${upstream}`);
    await expect.poll(() => ends.length).toBe(1);
    const dropped = new Promise((done) => first.socket.on("close", done));
    first.socket.on("error", () => {}).resume();
    ends[0]?.resetAndDestroy();
    await dropped;

    const second = await tunnel(port, `127.0.0.1:${upstream}`);
    await expect.poll(() => ends.length).toBe(2);
    const closed = new Promise((done) => ends[1]?.on("close", done));
    ends[1]?.resume();
    second.socket.resetAndDestroy();
    await closed;
  });

  test("drops a connection that isn't HTTP", async () => {
    const { port } = await start(["localhost"]);
    const socket = connect(port, "127.0.0.1", () => socket.write("not http\r\n\r\n"));
    socket.on("error", () => {}).resume();
    await new Promise((done) => socket.on("close", done));
    expect(socket.destroyed).toBe(true);
  });
});
