import { z } from "zod";
import { snowflake } from "./config.ts";

const text = (max: number) => z.string().trim().max(max).default("");
const image = z.string().trim().max(2048).refine((value) => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch { return false; }
}).default("");

export const publicationInput = z.object({
  requestId: z.uuid(),
  guildId: snowflake,
  channelId: snowflake,
  content: text(2000),
  embed: z.object({
    title: text(256),
    description: text(4096),
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    image,
    footer: text(2048),
    fields: z.array(z.object({
      name: z.string().trim().min(1).max(256),
      value: z.string().trim().min(1).max(1024),
      inline: z.boolean(),
    })).max(25).default([]),
  }).refine((embed) => Boolean(embed.title || embed.description || embed.image || embed.footer || embed.fields.length),
    "Preencha pelo menos um campo do embed.")
    .refine((embed) => embed.title.length + embed.description.length + embed.footer.length +
      embed.fields.reduce((size, field) => size + field.name.length + field.value.length, 0) <= 6000, "O embed excede 6000 caracteres.")
    .nullable(),
}).refine((data) => Boolean(data.content || data.embed), "Digite uma mensagem ou preencha um embed.");

export const rankingInput = z.object({ guildId: snowflake, enabled: z.boolean() });

export function cell(value: unknown) {
  const clean = String(value ?? "");
  const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(clean) ? "'" + clean : clean;
  return '"' + safe.replaceAll('"', '""') + '"';
}
