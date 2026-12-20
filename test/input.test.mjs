import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { cell, publicationInput } from "../lib/input.ts";
import { parseIds } from "../lib/config.ts";
import { db, log, rate, transaction } from "../lib/db.ts";

process.env.DATABASE_PATH = ":memory:";

const guild = "123456789012345678";
const channel = "223456789012345678";
const payload = { requestId: randomUUID(), guildId: guild, channelId: channel, content: "Olá", embed: null };

test("validates messages, IDs, embeds, and Discord size limits", () => {
  assert.equal(publicationInput.safeParse(payload).success, true);
  assert.equal(publicationInput.safeParse({ ...payload, content: " " }).success, false);
  assert.equal(publicationInput.safeParse({ ...payload, requestId: "arbitrary" }).success, false);
  assert.equal(publicationInput.safeParse({ ...payload, channelId: "123" }).success, false);
  assert.equal(publicationInput.safeParse({ ...payload, content: "a".repeat(2001) }).success, false);
  const embed = { title: "Teste", color: "#ffffff", image: "https://example.com/image.png" };
  assert.equal(publicationInput.safeParse({ ...payload, content: "", embed }).success, true);
  assert.equal(publicationInput.safeParse({ ...payload, embed: { ...embed, image: "javascript:alert(1)" } }).success, false);
  assert.equal(publicationInput.safeParse({ ...payload, embed: { ...embed, description: "x".repeat(4096), footer: "x".repeat(2048) } }).success, false);
});

test("parses only explicit operator IDs and escapes spreadsheet formulas", () => {
  assert.deepEqual(parseIds(` ${guild},${guild}, ${channel}`), [guild, channel]);
  assert.throws(() => parseIds("admin"));
  assert.equal(cell("  =SUM(A1)"), "\"'  =SUM(A1)\"");
  assert.equal(cell('Bob "2"'), '"Bob ""2"""');
});

test("SQLite audit transactions roll back and rate limits are enforced", () => {
  assert.throws(() => transaction(() => { log("auth", "teste_reverter", "rollback"); throw new Error("expected"); }));
  assert.equal(db().prepare("SELECT count(*) AS count FROM logs").get().count, 0);
  transaction(() => log("auth", "teste_confirmar", "commit"));
  assert.equal(db().prepare("SELECT count(*) AS count FROM logs").get().count, 1);
  assert.equal(rate("teste_rate", 2), true);
  assert.equal(rate("teste_rate", 2), true);
  assert.equal(rate("teste_rate", 2), false);
});
