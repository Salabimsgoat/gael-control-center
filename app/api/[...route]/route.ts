import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { botStatus, discordLogs, memberDirectory, channelMessages, moderateMember, sendDirectMessage, serverInvite, voiceInvite, voiceMove, voiceState, operatorGuilds, selectGuild, writableChannels } from "@/lib/discord";
import { musicControl, musicState } from "@/lib/music";
import { activityMusicControl, activityMusicState, activityToken } from "@/lib/activity";
import { searchMusic } from "@/lib/search";
import { endSession, finishLogin, session, startLogin } from "@/lib/auth";
import { db, log, rate, transaction } from "@/lib/db";
import { appUrl, guildConfig, oauthReady, operatorIds } from "@/lib/config";
import { csv, pageOf, pagesize, records, slots } from "@/lib/records";
import { publicationInput, rankingInput } from "@/lib/input";
import { HttpError, json, originCheck, readJson } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ route: string[] }> };
async function dispatch(request: NextRequest, { params }: Context) {
  const target = (await params).route.join("/");
  const query = request.nextUrl.searchParams;
  const post = request.method === "POST";
  // Rotas da Activity autenticam por token Bearer, não por cookie.
  if (post && !target.startsWith("activity-")) originCheck(request);
  if (post && target === "activity-token") {
    return json(await activityToken(await readJson(request)));
  }
  if (!post && target === "activity-search") {
    return json(await searchMusic(query.get("q") ?? "",
      Number(query.get("offset") ?? 0)));
  }
  if (!post && target === "activity-music") {
    return json(await activityMusicState(request));
  }
  if (post && target === "activity-music") {
    return json(await activityMusicControl(request, await readJson(request)));
  }
  if (post && target === "oauth/start") return startLogin();
  if (!post && target === "oauth/callback") return finishLogin(request as NextRequest);
  const current = await session();
  if (!current) throw new HttpError(401, "Entre novamente com Discord.");
  const { actor } = current;
  if (!rate("api:" + actor.id, 150)) throw new HttpError(429, "Muitas requisições. Aguarde um minuto.");
  if (post && target === "logout") return endSession();
  if (!post && target === "account") return json(actor);
  if (!post && target === "integrations") return json({
    oauth: oauthReady(), bot: botStatus(),
    redirectUri: new URL("/api/oauth/callback", appUrl()).href,
    servers: ["Ꝭĝatum", "Aegis"].map((name) => ({
      name,
      configured: guildConfig().some((item) => item.name === name),
    })),
  });
  const allowed = await operatorGuilds(actor);
  const guildIds = allowed.map(({ guild }) => guild.id);
  const servers = allowed.map(({ guild }) => ({
    id: guild.id, name: guild.name, icon: guild.iconURL({ size: 128 }),
    memberCount: guild.memberCount, created: guild.createdTimestamp,
    roles: guild.roles.cache.size - 1,
  }));

  if (!post && target === "servers") return json({ servers, bot: botStatus() });
  if (!post && target === "overview") {
    const ids = operatorIds();
    const sessionCount = db().prepare(`SELECT count(*) AS total FROM sessions WHERE expires > ? AND user_id IN (${slots(ids)})`).get(Date.now(), ...ids)?.total;
    const sent = db().prepare(`SELECT count(*) AS total FROM publications WHERE state = 'sent' AND guild_id IN (${slots(guildIds)})`).get(...guildIds)?.total;
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    const day = 86400000;
    const series = Array.from({ length: 7 }, (_, index) => {
      const at = start.valueOf() - day * (6 - index);
      const count = Number(db().prepare(`SELECT count(*) AS total FROM logs WHERE category = 'publication' AND event = 'mensagem_publicada' AND guild_id IN (${slots(guildIds)}) AND at >= ? AND at < ?`).get(...guildIds, at, at + day)?.total);
      return { date: new Date(at).toISOString().slice(0, 10), count };
    });
    return json({ servers, bot: botStatus(), sessionCount, sent, series, recent: records(new URLSearchParams(), guildIds).rows.slice(0, 6) });
  }
  if ((!post && target === "logs") || (post && target === "export")) {
    if (target === "export") {
      if (!rate("export:" + actor.id, 8)) throw new HttpError(429, "Limite de exportações atingido.");
      const { rows, total } = records(query, guildIds, true);
      if (total > 10000) throw new HttpError(422, "Use um período menor para exportar até 10.000 registros.");
      log("admin", "registros_exportados", `${rows.length} registros exportados.`, actor);
      return new Response(csv(rows), { headers: {
        "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=aegis-registros.csv",
        "Cache-Control": "private, no-store",
      } });
    }
    return json(records(query, guildIds));
  }

  if (post && target === "moderate") {
    if (!rate("moderate:" + actor.id, 20)) throw new HttpError(429, "Muitas ações de moderação. Aguarde um minuto.");
    const body = await readJson(request) as Record<string, unknown>;
    return json(await moderateMember(actor,
      String(body.guildId ?? ""), String(body.userId ?? ""),
      String(body.action ?? ""), String(body.reason ?? ""),
      Number(body.minutes ?? 60)));
  }
  if (!post && target === "music") return json(await musicState());
  if (!post && target === "music-search") {
    return json(await searchMusic(query.get("q") ?? "",
      Number(query.get("offset") ?? 0)));
  }
  if (post && target === "music") {
    return json(await musicControl(actor.id, await readJson(request)));
  }
  if (!post && target === "voice") {
    return json(await voiceState(query.get("guild") ?? ""));
  }
  if (post && target === "voice-move") {
    if (!rate("voice:" + actor.id, 30)) throw new HttpError(429, "Muitas ações de call. Aguarde um minuto.");
    const body = await readJson(request) as Record<string, unknown>;
    return json(await voiceMove(actor, String(body.guildId ?? ""),
      String(body.userId ?? ""),
      body.channelId ? String(body.channelId) : null));
  }
  if (post && target === "voice-invite") {
    if (!rate("voice-invite:" + actor.id, 20)) throw new HttpError(429, "Muitos convites. Aguarde um minuto.");
    const body = await readJson(request) as Record<string, unknown>;
    return json(await voiceInvite(actor, String(body.guildId ?? ""),
      String(body.userId ?? ""), String(body.channelId ?? "")));
  }
  if (post && target === "server-invite") {
    if (!rate("invite:" + actor.id, 10)) throw new HttpError(429, "Muitos convites. Aguarde um minuto.");
    const body = await readJson(request) as Record<string, unknown>;
    return json(await serverInvite(actor, String(body.guildId ?? "")));
  }
  if (post && target === "dm") {
    if (!rate("dm:" + actor.id, 20)) throw new HttpError(429, "Muitas DMs. Aguarde um minuto.");
    const body = await readJson(request) as Record<string, unknown>;
    return json(await sendDirectMessage(actor,
      String(body.userId ?? ""), String(body.content ?? "")));
  }
  if (!post && target === "channel-messages") {
    return json(await channelMessages(query.get("guild") ?? "",
      query.get("channel") ?? "", query.get("before")));
  }
  if (!post && target === "discord-logs") {
    return json(await discordLogs(actor, query.get("guild"), query.get("before")));
  }
  if (!post && target === "members") {
    const { guild } = selectGuild(allowed, query.get("guild"));
    const roles = guild.roles.cache.filter((role) => role.id !== guild.id);
    const q = query.get("q")?.trim().toLocaleLowerCase("pt-BR").slice(0, 100) ?? "";
    const kind = query.get("kind");
    const role = query.get("role");
    const directory = await memberDirectory(guild);
    const filtered = directory.filter(({ user, nick, roles: assigned }) => user &&
      (!q || [user.username, user.global_name, nick, user.id].some((value) => value?.toLocaleLowerCase("pt-BR").includes(q))) &&
      (kind !== "bot" || user.bot) && (kind !== "human" || !user.bot) && (!role || assigned.includes(role)));
    const page = Math.min(pageOf(query), Math.ceil(filtered.length / pagesize) || 1);
    const rows = filtered.slice((page - 1) * pagesize, page * pagesize).map(({ user, nick, avatar, roles: assigned }) => {
      const u = user!;
      return { id: u.id, name: u.username, nickname: nick, bot: Boolean(u.bot),
        avatar: avatar ? `https://cdn.discordapp.com/guilds/${guild.id}/users/${u.id}/avatars/${avatar}.png?size=64`
          : u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=64` : null,
        roles: assigned.flatMap((id) => roles.get(id) ? [roles.get(id)!.name] : []) };
    });
    return json({ rows, total: filtered.length, page, pageSize: pagesize, roles: roles.map(({ id, name }) => ({ id, name })) });
  }
  if (!post && target === "messages") {
    const access = selectGuild(allowed, query.get("guild"));
    const writable = await writableChannels(access);
    const channels = writable.map(({ channel, embed }) => ({
      id: channel.id, embed,
      name: channel.parent ? `${channel.parent.name} / ${channel.name}` : channel.name,
    }));
    const channelIds = channels.map(({ id }) => id);
    const filter = `WHERE guild_id = ? AND channel_id IN (${slots(channelIds)})`;
    const parameters = [access.guild.id, ...channelIds];
    const total = Number(db().prepare(`SELECT count(*) AS total FROM publications ${filter}`).get(...parameters)?.total);
    const page = Math.min(pageOf(query), Math.ceil(total / pagesize) || 1);
    const rows = db().prepare(`SELECT actor_id,actor_name,channel_id,channel_name,message_id,state,at FROM publications ${filter} ORDER BY at DESC LIMIT ? OFFSET ?`)
      .all(...parameters, pagesize, (page - 1) * pagesize);
    return json({ channels, rows, total, page, pageSize: pagesize });
  }
  if (post && target === "publish") {
    if (!rate("publish:" + actor.id, 8)) throw new HttpError(429, "Limite de publicações atingido.");
    const parsed = publicationInput.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message || "Mensagem inválida.");
    const { guildId, channelId, requestId, content, embed } = parsed.data;
    const access = selectGuild(allowed, guildId);
    const destination = (await writableChannels(access)).find(({ channel }) => channel.id === channelId);
    if (!destination || (embed && !destination.embed)) {
      log("admin", "publicacao_recusada", "Permissão de publicação insuficiente.", actor, guildId);
      throw new HttpError(403, "Canal ou embed fora das permissões autorizadas.");
    }
    const inserted = db().prepare(`
      INSERT OR IGNORE INTO publications (request_id,actor_id,actor_name,guild_id,channel_id,channel_name,state,at)
      VALUES (?,?,?,?,?,?,'pending',?)
    `).run(requestId, actor.id, actor.name, guildId, channelId, destination.channel.name, Date.now());
    if (!inserted.changes) {
      const previous = db().prepare("SELECT state,message_id FROM publications WHERE request_id = ? AND actor_id = ? AND guild_id = ? AND channel_id = ?")
        .get(requestId, actor.id, guildId, channelId);
      if (previous?.state === "sent") return json({ messageId: previous.message_id });
      throw new HttpError(409, "Esse envio já foi processado. Confira o histórico antes de republicar.");
    }
    let messageId: string;
    try {
      const message = await destination.channel.send({
        content: content || undefined,
        embeds: embed ? [{
          title: embed.title || undefined, description: embed.description || undefined,
          color: Number.parseInt(embed.color.slice(1), 16),
          image: embed.image ? { url: embed.image } : undefined,
          footer: embed.footer ? { text: embed.footer } : undefined,
          fields: embed.fields,
        }] : undefined,
        allowedMentions: { parse: [], repliedUser: false },
        nonce: createHash("sha256").update(requestId).digest("hex").slice(0, 24),
        enforceNonce: true,
      });
      messageId = message.id;
    } catch (error) {
      const status = (error as { status?: number }).status;
      const state = status && status >= 400 && status < 500 ? "failed" : "unknown";
      transaction(() => {
        db().prepare("UPDATE publications SET state = ? WHERE request_id = ?").run(state, requestId);
        log("error", "envio_falhou", state === "failed" ? "O Discord recusou a publicação." : "A confirmação do Discord não chegou.", actor, guildId);
      });
      throw new HttpError(502, state === "failed" ? "O Discord recusou a mensagem." : "Entrega incerta. Verifique o Discord e o histórico antes de enviar novamente.");
    }
    transaction(() => {
      db().prepare("UPDATE publications SET state = 'sent',message_id = ? WHERE request_id = ?").run(messageId, requestId);
      log("publication", "mensagem_publicada", embed ? "Publicação com embed enviada." : "Mensagem enviada.", actor, guildId);
    });
    return json({ messageId }, 201);
  }
  if (!post && target === "ranking") {
    const { guild } = selectGuild(allowed, query.get("guild"));
    const now = new Date();
    const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    const optedIn = Boolean(db().prepare("SELECT 1 FROM ranking_opt_in WHERE actor_id = ? AND guild_id = ?").get(actor.id, guild.id));
    const ids = operatorIds();
    const rows = db().prepare(`
      SELECT p.actor_id AS id, max(p.actor_name) AS name, count(*) AS total
      FROM publications p JOIN ranking_opt_in o ON o.guild_id = p.guild_id AND o.actor_id = p.actor_id
      WHERE p.guild_id = ? AND p.state = 'sent' AND p.at >= max(?,o.since) AND p.actor_id IN (${slots(ids)})
      GROUP BY p.actor_id ORDER BY total DESC, id LIMIT 100
    `).all(guild.id, start, ...ids);
    return json({ rows, optedIn, start });
  }
  if (post && target === "ranking") {
    const parsed = rankingInput.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, "Preferência inválida.");
    const { enabled, guildId } = parsed.data;
    selectGuild(allowed, guildId);
    transaction(() => {
      const changed = enabled
        ? db().prepare("INSERT OR IGNORE INTO ranking_opt_in VALUES (?,?,?)").run(actor.id, guildId, Date.now())
        : db().prepare("DELETE FROM ranking_opt_in WHERE actor_id = ? AND guild_id = ?").run(actor.id, guildId);
      if (changed.changes) log("activity", "ranking_preferencia", enabled ? "Participação voluntária ativada." : "Participação voluntária encerrada.", actor, guildId);
    });
    return json({ enabled });
  }
  throw new HttpError(404, "Rota não encontrada.");
}

async function handle(request: NextRequest, context: Context) {
  try {
    return await dispatch(request, context);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    try { log("error", "painel_erro", "Uma operação do painel falhou."); } catch { /* A base pode estar indisponível. */ }
    return json({ error: "A operação falhou. Confira os registros do sistema." }, 500);
  }
}

export const GET = handle;
export const POST = handle;
