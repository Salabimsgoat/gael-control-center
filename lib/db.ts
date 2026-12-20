import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

export type Operator = { id: string; name: string; avatar: string | null };
export type LogType = "auth" | "admin" | "publication" | "bot" | "activity" | "error";
export type Log = { id: number; category: LogType; event: string; detail: string; at: number; actor_id: string | null; actor_name: string | null; avatar: string | null; guild_id: string | null };

const shared = globalThis as typeof globalThis & { aegisDb?: DatabaseSync };

export function db() {
  if (shared.aegisDb) return shared.aegisDb;
  const path = process.env.DATABASE_PATH === ":memory:" ? ":memory:" : resolve(/*turbopackIgnore: true*/ process.env.DATABASE_PATH || "./data/aegis.sqlite");
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const connection = new DatabaseSync(path);
  connection.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, avatar TEXT, expires INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);
    CREATE TABLE IF NOT EXISTS oauth_states (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS limits (key TEXT NOT NULL, window INTEGER NOT NULL, used INTEGER NOT NULL, PRIMARY KEY(key, window));
    CREATE INDEX IF NOT EXISTS limits_window ON limits(window);
    CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY, category TEXT NOT NULL, event TEXT NOT NULL, detail TEXT NOT NULL, at INTEGER NOT NULL, actor_id TEXT, actor_name TEXT, avatar TEXT, guild_id TEXT);
    CREATE INDEX IF NOT EXISTS log_categories ON logs(category, at DESC);
    CREATE TABLE IF NOT EXISTS publications (request_id TEXT PRIMARY KEY, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, guild_id TEXT NOT NULL, channel_id TEXT NOT NULL, channel_name TEXT NOT NULL, message_id TEXT, state TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS publications_scope ON publications(guild_id, at DESC);
    CREATE TABLE IF NOT EXISTS ranking_opt_in (actor_id TEXT NOT NULL, guild_id TEXT NOT NULL, since INTEGER NOT NULL, PRIMARY KEY(actor_id, guild_id));
    UPDATE publications SET state = 'unknown' WHERE state = 'pending';
  `);
  return shared.aegisDb = connection;
}

export function transaction<T>(operation: () => T) {
  const connection = db();
  connection.exec("BEGIN IMMEDIATE");
  try {
    const result = operation();
    connection.exec("COMMIT");
    return result;
  } catch (error) {
    connection.exec("ROLLBACK");
    throw error;
  }
}

export function log(category: LogType, event: string, detail: string, actor?: Operator, guild?: string) {
  db().prepare("INSERT INTO logs (category,event,detail,at,actor_id,actor_name,avatar,guild_id) VALUES (?,?,?,?,?,?,?,?)")
    .run(category, event, detail, Date.now(), actor?.id ?? null, actor?.name ?? null, actor?.avatar ?? null, guild ?? null);
}

export function rate(key: string, cap: number, minutes = 1) {
  const now = Math.floor(Date.now() / 60_000);
  const window = now - now % minutes;
  const connection = db();
  connection.prepare("DELETE FROM limits WHERE window < ?").run(now - 60);
  const row = connection.prepare(`
    INSERT INTO limits (key,window,used) VALUES (?,?,1)
    ON CONFLICT(key,window) DO UPDATE SET used = used + 1 RETURNING used
  `).get(key, window) as { used: number };
  return row.used <= cap;
}
