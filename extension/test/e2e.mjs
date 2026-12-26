// End-to-end check: loads a copy of the extension that points at local
// stand-ins for Lidl, Allegro and MetaMCP, then logs in to both shops.
// Run: NODE_PATH=$(npm root -g) node extension/test/e2e.mjs
import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { findTool, parseReply, toolOutput } from "../mcp.js";

const { chromium } = createRequire(import.meta.url)("playwright");
const source = path.resolve(import.meta.dirname, "..");

assert.equal(parseReply("text/event-stream", 'event: message\ndata: {"id":7,"result":1}\n\n', 7).result, 1);
assert.equal(findTool([{ name: "x" }, { name: "receipts__receipts_login" }], "receipts_login"), "receipts__receipts_login");
assert.throws(() => toolOutput({ isError: true, content: [{ text: "boom" }] }), /boom/);

const calls = [];
const keys = new Set();
const server = http.createServer(async (req, res) => {
  const base = `http://127.0.0.1:${server.address().port}`;
  const { pathname } = new URL(req.url, base);
  if (pathname === "/lidl/login") {
    res.setHeader("Content-Type", "text/html");
    res.setHeader("Content-Security-Policy", "sandbox allow-forms allow-scripts allow-same-origin");
    return res.end('<form method="post" action="/lidl/callback"><button>Log in</button></form>');
  }
  if (pathname === "/lidl/callback") {
    res.writeHead(302, { Location: "com.lidlplus.app://callback?code=CODE-1&scope=openid" });
    return res.end();
  }
  if (pathname === "/allegro") {
    res.setHeader("Set-Cookie", ["QXLSESSID=s1; HttpOnly; Path=/", "wdctx=w1; Path=/", "other=private; Path=/"]);
    return res.end("allegro");
  }
  if (pathname !== "/metamcp/life/mcp") return res.writeHead(404).end();

  keys.add(req.headers["x-api-key"]);
  if (req.method === "DELETE") return res.writeHead(200).end();
  let body = "";
  for await (const chunk of req) body += chunk;
  const message = JSON.parse(body);
  if (message.id === undefined) return res.writeHead(202).end();
  const answer = (result) => {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Mcp-Session-Id": "sess" });
    res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: message.id, result })}\n\n`);
  };
  if (message.method === "initialize") return answer({ protocolVersion: "2025-06-18", capabilities: {} });
  if (message.method === "tools/list") return answer({ tools: [{ name: "receipts__receipts_login" }] });
  const args = message.params.arguments;
  calls.push(args);
  const done = args.fields.code || args.fields.cookie;
  return answer({
    structuredContent: done
      ? { ok: true, message: `${args.provider} connected` }
      : { ok: false, connect: { status: "redirect", redirect: { url: `${base}/lidl/login` }, next: { continuation: "lidl:abc" } } },
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const work = await mkdtemp(path.join(os.tmpdir(), "receipts-ext-"));
const extension = path.join(work, "extension");
await cp(source, extension, { recursive: true });
const manifest = JSON.parse(await readFile(path.join(extension, "manifest.json"), "utf8"));
// A permission prompt cannot be answered from a test, so grant it up front.
manifest.host_permissions = ["http://127.0.0.1/*"];
await writeFile(path.join(extension, "manifest.json"), JSON.stringify(manifest));
const config = await readFile(path.join(extension, "config.js"), "utf8");
await writeFile(path.join(extension, "config.js"), config
  .replace("https://accounts.lidl.com/*", "http://127.0.0.1/lidl/*")
  .replace('"https://allegro.pl/", "https://api.allegro.pl/"', `"${base}/"`)
  .replace("https://allegro.pl/logowanie", `${base}/allegro`));

const context = await chromium.launchPersistentContext(path.join(work, "profile"), {
  channel: "chromium",
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const root = `chrome-extension://${new URL(worker.url()).host}`;

  const options = await context.newPage();
  await options.goto(`${root}/options.html`);
  await options.fill("[name=endpoint]", `${base}/metamcp/life/mcp`);
  await options.fill("[name=apiKey]", "test-key");
  await options.click("button");
  await options.getByText("Сохранено").waitFor();

  const popup = await context.newPage();
  await popup.goto(`${root}/popup.html`);

  // Lidl: the whole login, started from the popup.
  const opened = context.waitForEvent("page");
  await popup.click("[data-shop=lidl]");
  const lidl = await opened;
  await lidl.getByRole("button", { name: "Log in" }).click();
  await lidl.getByText("lidl connected").waitFor();
  assert.deepEqual(calls.at(-1), { provider: "lidl", fields: { code: "CODE-1" }, continuation: "lidl:abc" });

  // Lidl: a login started elsewhere shows the code instead of sending it.
  const before = calls.length;
  const manual = await context.newPage();
  await manual.goto(`${base}/lidl/login`);
  await manual.getByRole("button").click();
  await manual.getByText("Скопировать код").waitFor();
  assert.equal(calls.length, before);

  // Allegro: signed out opens the login; signed in sends only two cookies.
  const login = context.waitForEvent("page");
  await popup.click("[data-shop=allegro]");
  await (await login).waitForLoadState();
  assert.equal(calls.length, before);
  await popup.click("[data-shop=allegro]");
  await popup.getByText("allegro connected").waitFor();
  assert.deepEqual(calls.at(-1), { provider: "allegro", fields: { cookie: "QXLSESSID=s1; wdctx=w1" } });
  assert.deepEqual([...keys], ["test-key"]);
  await popup.screenshot({ path: path.join(os.tmpdir(), "receipts-popup.png") });
  console.log("extension e2e: ok");
} finally {
  await context.close();
  server.close();
  await rm(work, { recursive: true, force: true });
}
