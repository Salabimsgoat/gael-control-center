import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const origin = "http://127.0.0.1:3518";
const path = await mkdtemp(join(tmpdir(), "aegis-test-"));
const server = spawn(process.execPath, ["--import", "./test/oauth-fixture.mjs", "./node_modules/next/dist/bin/next", "start", "--hostname", "127.0.0.1", "--port", "3518"], {
  env: { ...process.env, APP_URL: origin, DATABASE_PATH: join(path, "test.sqlite"),
    AUTHORIZED_DISCORD_IDS: "123456789012345678", DISCORD_CLIENT_ID: "323456789012345678",
    DISCORD_CLIENT_SECRET: "", DISCORD_BOT_TOKEN: "", LEGATUM_GUILD_ID: "", AEGIS_GUILD_ID: "",
    LEGATUM_CHANNEL_IDS: "", AEGIS_CHANNEL_IDS: "" },
  stdio: "inherit",
});
const request = (url, init) => fetch(origin + url, { ...init, redirect: "manual" });
const post = (url, cookie, body) => request(url, { method: "POST", headers: { Origin: origin, Cookie: cookie ?? "", ...(body ? { "Content-Type": "application/json" } : {}) }, body });
function getCookie(response, name) {
  return response.headers.getSetCookie().find((value) => value.startsWith(name + "="))?.split(";")[0];
}
async function login(code) {
  const start = await post("/api/oauth/start");
  assert.equal(start.status, 303);
  const state = new URL(start.headers.get("location")).searchParams.get("state");
  const cookie = getCookie(start, "aegis-state");
  assert.ok(cookie);
  const callback = "/api/oauth/callback?" + new URLSearchParams({ code, state });
  const result = await request(callback, { headers: { Cookie: cookie } });
  return { result, callback, cookie };
}
try {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (server.exitCode !== null) throw new Error("Servidor de teste encerrou.");
    if (await request("/").then((r) => r.ok).catch(() => false)) break;
    await wait(150);
  }
  assert.equal((await request("/painel")).status, 307);
  assert.equal((await request("/api/account")).status, 401);
  assert.equal((await request("/api/oauth/start", { method: "POST", headers: { Origin: "https://example.com" } })).status, 403);
  // Navegadores que omitem o Origin num POST de formulário same-origin:
  assert.equal((await request("/api/oauth/start", { method: "POST", headers: { "Sec-Fetch-Site": "same-origin" } })).status, 303);
  assert.equal((await request("/api/oauth/start", { method: "POST", headers: { Origin: "null", "Sec-Fetch-Site": "same-origin" } })).status, 303);
  assert.equal((await request("/api/oauth/start", { method: "POST", headers: { "Sec-Fetch-Site": "cross-site" } })).status, 403);
  assert.equal((await request("/api/oauth/start", { method: "POST" })).status, 403);
  const denied = await login("denied");
  assert.equal(denied.result.headers.get("location"), origin + "/?error=negado");
  const accepted = await login("allowed");
  assert.equal(accepted.result.headers.get("location"), origin + "/painel");
  assert.match(accepted.result.headers.getSetCookie().join(" "), /aegis-session=.*HttpOnly/i);
  const sid = getCookie(accepted.result, "aegis-session");
  assert.ok(sid);
  const headers = { Cookie: sid };
  assert.equal((await request(accepted.callback, { headers: { Cookie: accepted.cookie } })).headers.get("location"), origin + "/?error=state");
  for (const slug of ["", "/servidores", "/membros", "/mensagens", "/rankings", "/logs", "/autenticacao", "/historico", "/integracoes", "/configuracoes", "/conta"]) {
    assert.equal((await request("/painel" + slug, { headers })).status, 200, slug);
  }
  const overview = await (await request("/api/overview", { headers })).json();
  assert.equal(overview.sessionCount, 1);
  assert.equal(overview.bot.state, "pendente");
  assert.equal((await request("/api/members?guild=123456789012345678", { headers })).status, 403);
  assert.equal((await post("/api/publish", sid, "{}")).status, 400);
  const logs = await (await request("/api/logs?group=auth", { headers })).json();
  assert.equal(logs.rows.length, 3);
  const csv = await post("/api/export?group=auth", sid);
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  assert.match(await csv.text(), /login_realizado/);
  assert.equal((await post("/api/logout", sid)).status, 303);
  assert.equal((await request("/api/account", { headers })).status, 401);
  console.log("Fluxo HTTP validado com OAuth2 simulado e SQLite real.");
} finally {
  if (server.exitCode === null) {
    const stopped = new Promise((resolve) => server.once("exit", resolve));
    server.kill();
    await stopped;
  }
  await rm(path, { recursive: true, force: true });
}
