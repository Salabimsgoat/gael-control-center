import { z } from "zod";

export const snowflake = z.string().regex(/^[1-9][0-9]{16,19}$/);
export const isSnowflake = (value: unknown): value is string => snowflake.safeParse(value).success;
export function parseIds(raw?: string) {
  const ids = (raw ?? "").split(",").map((id) => id.trim()).filter(Boolean);
  if (ids.some((id) => !isSnowflake(id))) throw new Error("Há um ID inválido na configuração do Discord.");
  return [...new Set(ids)];
}

export function appUrl() {
  const local = process.env.CODESPACE_NAME && process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN
    ? `https://${process.env.CODESPACE_NAME}-3000.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}`
    : "http://localhost:3000";
  const url = new URL(process.env.APP_URL || local);
  if (url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) {
    throw new Error("APP_URL deve ser uma origem HTTPS ou loopback HTTP.");
  }
  return url;
}

export function guildConfig() {
  const targets = [
    { name: "Ꝭĝatum", id: process.env.LEGATUM_GUILD_ID?.trim(), channels: parseIds(process.env.LEGATUM_CHANNEL_IDS),
      logChannel: process.env.LEGATUM_LOG_CHANNEL_ID?.trim() || "1583283343032844288" },
    { name: "Aegis", id: process.env.AEGIS_GUILD_ID?.trim(), channels: parseIds(process.env.AEGIS_CHANNEL_IDS),
      logChannel: process.env.AEGIS_LOG_CHANNEL_ID?.trim() || "1583959463994335446" },
  ];
  if (targets.some(({ id, channels, logChannel }) => (id ? !isSnowflake(id) || !isSnowflake(logChannel) : channels.length > 0)) ||
      (targets[0].id && targets[0].id === targets[1].id)) throw new Error("Configuração de servidores inválida.");
  return targets.filter((target): target is typeof target & { id: string } => Boolean(target.id));
}

export const operatorIds = () => parseIds(process.env.AUTHORIZED_DISCORD_IDS);
export const oauthReady = () => Boolean(isSnowflake(process.env.DISCORD_CLIENT_ID) && operatorIds().length);
