import { db, type Log, type LogType } from "./db";
import { HttpError } from "./http";
import { isSnowflake } from "./config";
import { cell } from "./input";

export const categories: LogType[] = ["auth", "admin", "publication", "bot", "activity", "error"];
export const pagesize = 20;
export const pageOf = (query: URLSearchParams) => {
  const value = Number(query.get("page") ?? 1);
  return Number.isSafeInteger(value) && value > 0 ? Math.min(value, 100000) : 1;
};
export const slots = (values: readonly unknown[]) => values.length ? values.map(() => "?").join(",") : "NULL";

export function records(query: URLSearchParams, guildIds: string[], exporting = false) {
  const params: (string | number)[] = [...guildIds];
  const where = [`(guild_id IS NULL OR guild_id IN (${slots(guildIds)}))`];
  const group = query.get("group");
  const category = query.get("category");
  if (group === "auth") where.push("category = 'auth'");
  if (group === "admin") where.push("category IN ('admin', 'publication', 'activity')");
  if (category) {
    if (!categories.includes(category as LogType)) throw new HttpError(400, "Categoria inválida.");
    where.push("category = ?");
    params.push(category);
  }
  const event = query.get("event")?.trim().slice(0, 100);
  if (event) {
    where.push("event = ?");
    params.push(event);
  }
  const actor = query.get("actor")?.trim().slice(0, 100);
  if (actor) {
    where.push(isSnowflake(actor) ? "actor_id = ?" : "instr(lower(actor_name),lower(?)) > 0");
    params.push(actor);
  }
  const pattern = query.get("q")?.trim().slice(0, 100);
  if (pattern) {
    where.push("instr(lower(event || ' ' || detail || ' ' || coalesce(actor_name,'')),lower(?)) > 0");
    params.push(pattern);
  }
  for (const key of ["from", "to"]) {
    const date = query.get(key);
    if (!date) continue;
    const time = Date.parse(date);
    if (!/^\d{4}-\d{2}-\d{2}T/.test(date) || !Number.isFinite(time)) throw new HttpError(400, "Período inválido.");
    where.push(key === "from" ? "at >= ?" : "at <= ?");
    params.push(time);
  }
  const condition = "WHERE " + where.join(" AND ");
  const total = Number(db().prepare(`SELECT count(*) AS total FROM logs ${condition}`).get(...params)?.total);
  const page = Math.min(pageOf(query), Math.ceil(total / pagesize) || 1);
  const rows = db().prepare(`SELECT * FROM logs ${condition} ORDER BY at DESC,id DESC LIMIT ? OFFSET ?`)
    .all(...params, exporting ? 10000 : pagesize, exporting ? 0 : (page - 1) * pagesize) as Log[];
  return { rows, total, page, pageSize: pagesize };
}

export function csv(rows: Log[]) {
  return "\uFEFF" + [
    ["data_utc","categoria","evento","operador","discord_id","avatar","servidor","detalhe"],
    ...rows.map((row) => [new Date(row.at).toISOString(), row.category, row.event, row.actor_name,
      row.actor_id, row.avatar, row.guild_id, row.detail]),
  ].map((row) => row.map(cell).join(",")).join("\r\n");
}
