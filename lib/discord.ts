import { ChannelType, Client, GatewayIntentBits, Options, PermissionFlagsBits, Routes, type APIGuildMember, type Guild, type GuildMember } from "discord.js";
import { guildConfig, operatorIds } from "./config";
import { log, type Operator } from "./db";
import { HttpError } from "./http";

type BotRuntime = { client: Client; retryAt: number; started: boolean };
const shared = globalThis as typeof globalThis & { aegisBot?: BotRuntime; aegisDirectory?: Map<string, Directory> };
const configuredToken = () => process.env.DISCORD_BOT_TOKEN?.trim();

export function bootBot() {
  const token = configuredToken();
  if (!token) return;
  if (!shared.aegisBot) {
    const client = new Client({
      intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMembers],
      makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, GuildMemberManager: {
        maxSize: 0,
        keepOverLimit: (member: { id: string; client: { user?: { id: string } | null } }) =>
          member.id === member.client.user?.id,
      } }),
      rest: { timeout: 7000, retries: 0 },
    });
    client.on("clientReady", () => log("bot", "bot_online", "Aegis conectado ao gateway."));
    client.on("shardDisconnect", (event) => log("bot", "bot_desconectado", `Gateway desconectado (${event.code}).`));
    client.on("shardResume", () => log("bot", "bot_reconectado", "Conexão com o gateway restabelecida."));
    client.on("shardError", () => log("error", "gateway_erro", "Falha no gateway do Discord."));
    client.on("error", () => log("error", "bot_erro", "Falha no cliente Aegis."));
    shared.aegisBot = { client, retryAt: 0, started: false };
  }
  const runtime = shared.aegisBot;
  if (!runtime.started && runtime.retryAt < Date.now()) {
    runtime.started = true;
    void runtime.client.login(token).catch(() => {
      runtime.started = false;
      runtime.retryAt = Date.now() + 60_000;
      log("error", "bot_login_falhou", "O bot não conseguiu entrar no Discord. Verifique o token e a conexão.");
    });
  }
  return runtime.client;
}

export function botStatus() {
  const client = bootBot();
  return {
    state: client?.isReady() ? "online" : client ? "offline" : "pendente",
    latency: client?.isReady() && client.ws.ping >= 0 ? client.ws.ping : null,
    uptime: client?.isReady() ? client.uptime : null,
    name: client?.user?.username ?? "Aegis",
  };
}

export type GuildAccess = { guild: Guild; member: GuildMember | null; target: ReturnType<typeof guildConfig>[number] };

export async function operatorGuilds(actor: Operator) {
  const client = bootBot();
  if (!client?.isReady()) return [];
  // Operador autorizado do painel (AUTHORIZED_DISCORD_IDS) enxerga os
  // servidores configurados onde o BOT está, mesmo se ele saiu do
  // servidor: quem tem a permissão lá é o Gael. (Yuri saiu do
  // Ꝭĝatum em 2026-12-20 e o servidor sumiu do painel.)
  void actor;
  const results = await Promise.all(guildConfig().map(async (target): Promise<GuildAccess | null> => {
    const guild = client.guilds.cache.get(target.id);
    if (!guild?.available) return null;
    const member = await guild.members.fetch({ user: actor.id, force: true, cache: false })
      .catch(() => null);
    return { guild, member, target };
  }));
  return results.filter((entry) => entry !== null);
}

export function selectGuild(allowed: GuildAccess[], id: string | null) {
  const match = allowed.find(({ guild }) => guild.id === id);
  if (!match) throw new HttpError(403, "Servidor indisponível ou sem autorização.");
  return match;
}

export async function writableChannels({ guild, target }: GuildAccess) {
  if (!guild.client.user) return [];
  const bot = await guild.members.fetch({ user: guild.client.user.id, force: true, cache: false });
  // Sem lista configurada, mostra TODOS os chats de texto onde o
  // Gael consegue ver e enviar (pedido do Yuri: aba Mensagens com
  // todos os chats disponíveis). Com lista, respeita a lista.
  const fetched = target.channels.length
    ? await Promise.all(target.channels.map((id) =>
        guild.channels.fetch(id, { force: true, cache: false }).catch(() => null)))
    : [...(await guild.channels.fetch()).values()];
  return fetched.flatMap((channel) => {
    if (!channel || channel.guildId !== guild.id || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) return [];
    const required = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages];
    const botPermissions = channel.permissionsFor(bot);
    if (!botPermissions.has(required)) return [];
    return [{ channel, embed: botPermissions.has(PermissionFlagsBits.EmbedLinks) }];
  }).sort((a, b) =>
    (a.channel.parent?.position ?? 0) - (b.channel.parent?.position ?? 0)
    || a.channel.position - b.channel.position);
}

type Directory = { expires: number; members: Promise<APIGuildMember[]> };

export async function memberDirectory(guild: Guild) {
  const directories = shared.aegisDirectory ??= new Map<string, Directory>();
  const cached = directories.get(guild.id);
  if (cached && cached.expires > Date.now()) return cached.members;
  const members = (async () => {
    const all: APIGuildMember[] = [];
    let after = "0";
    for (;;) {
      const page = await guild.client.rest.get(Routes.guildMembers(guild.id), {
        query: new URLSearchParams({ limit: "1000", after }),
      }) as APIGuildMember[];
      all.push(...page);
      if (page.length < 1000) return all;
      const cursor = page[page.length - 1]?.user?.id;
      if (!cursor || BigInt(cursor) <= BigInt(after)) throw new Error("Paginação inválida na lista de membros.");
      after = cursor;
    }
  })();
  const directory = { expires: Date.now() + 45_000, members };
  directories.set(guild.id, directory);
  const expire = setTimeout(() => {
    if (directories.get(guild.id) === directory) directories.delete(guild.id);
  }, 45_000);
  expire.unref();
  try {
    return await members;
  } catch {
    if (directories.get(guild.id) === directory) directories.delete(guild.id);
    log("error", "diretorio_indisponivel", "Falha ao listar membros. Verifique o Server Members Intent.", undefined, guild.id);
    throw new HttpError(502, "O Discord não liberou a listagem. Confira o Server Members Intent.");
  }
}


// Troca menções cruas (<@id>, <@&id>, <#id>) pelo nome legível,
// para o @ aparecer como usuário/cargo/canal no painel.
function readableContent(message: {
  content: string;
  mentions: {
    users: Map<string, { username: string }>;
    members?: Map<string, { displayName: string }> | null;
    roles: Map<string, { name: string }>;
    channels: Map<string, unknown>;
  };
}) {
  return message.content
    .replace(/<@!?(\d+)>/g, (raw, id: string) => {
      const name = message.mentions.members?.get(id)?.displayName
        ?? message.mentions.users.get(id)?.username;
      return name ? `@${name}` : raw;
    })
    .replace(/<@&(\d+)>/g, (raw, id: string) => {
      const name = message.mentions.roles.get(id)?.name;
      return name ? `@${name}` : raw;
    })
    .replace(/<#(\d+)>/g, (raw, id: string) => {
      const name = (message.mentions.channels.get(id) as { name?: string } | undefined)?.name;
      return name ? `#${name}` : raw;
    })
    .replace(/<a?:(\w+):\d+>/g, ":$1:");
}

export type DiscordLog = {
  id: string; at: number;
  author: { name: string; avatar: string | null; bot: boolean };
  content: string;
  embeds: { title: string | null; description: string | null; color: string | null;
    fields: { name: string; value: string }[]; footer: string | null;
    image: string | null; thumbnail: string | null }[];
  attachments: { name: string; url: string; size: number }[];
};

// Visualização dos logs: lê as mensagens recentes do canal de log de
// cada servidor (Ꝭĝatum: Aurora + Gael; Aegis: repasse recebido).
export async function discordLogs(actor: Operator, guildId: string | null, before: string | null) {
  // Logs não exigem Gerenciar servidor: basta ser operador autorizado
  // do painel, membro do servidor e conseguir ver o canal de logs.
  // (Antes exigia ManageGuild e o Aegis sumia para quem não é adm lá.)
  const client = bootBot();
  if (!client?.isReady()) throw new HttpError(502, "Bot offline no momento.");
  void actor;
  const accesses = (await Promise.all(guildConfig().map(async (target) => {
    const guild = client.guilds.cache.get(target.id);
    if (!guild?.available) return null;
    const member = await guild.members.fetch({ user: actor.id, force: true, cache: false }).catch(() => null);
    return { guild, member, target };
  }))).filter((entry) => entry !== null);
  const access = guildId
    ? accesses.find(({ guild }) => guild.id === guildId)
    : accesses[0];
  if (!access) throw new HttpError(403, "Servidor indisponível ou sem autorização.");
  const { guild, member, target } = access;
  const channel = await guild.channels.fetch(target.logChannel, { force: true, cache: false }).catch(() => null);
  if (!channel?.isTextBased() || channel.guildId !== guild.id) {
    throw new HttpError(502, "Canal de logs não encontrado neste servidor.");
  }
  const bot = guild.client.user
    ? await guild.members.fetch({ user: guild.client.user.id, force: true, cache: false }).catch(() => null)
    : null;
  const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory];
  if ((member && !channel.permissionsFor(member)?.has(needed)) || !bot || !channel.permissionsFor(bot)?.has(needed)) {
    throw new HttpError(403, "Sem permissão para ler o canal de logs deste servidor.");
  }
  const messages = await channel.messages.fetch({
    limit: 50, cache: false,
    ...(before && /^[1-9][0-9]{16,19}$/.test(before) ? { before } : {}),
  }).catch(() => null);
  if (!messages) throw new HttpError(502, "O Discord não liberou as mensagens do canal de logs.");
  const rows: DiscordLog[] = [...messages.values()].map((message) => ({
    id: message.id,
    at: message.createdTimestamp,
    author: {
      name: message.author.username,
      avatar: message.author.displayAvatarURL({ size: 64 }),
      bot: message.author.bot,
    },
    content: readableContent(message),
    embeds: message.embeds.map((embed) => ({
      title: embed.title, description: embed.description,
      color: embed.hexColor, fields: embed.fields.map(({ name, value }) => ({ name, value })),
      footer: embed.footer?.text ?? null,
      image: embed.image?.url ?? null, thumbnail: embed.thumbnail?.url ?? null,
    })),
    attachments: [...message.attachments.values()].map(({ name, url, size }) => ({ name, url, size })),
  }));
  return {
    guild: { id: guild.id, name: guild.name },
    guilds: accesses.map(({ guild: item }) => ({ id: item.id, name: item.name })),
    channel: { id: channel.id, name: "name" in channel ? channel.name : "logs" },
    rows,
    nextBefore: rows.length === 50 ? rows[rows.length - 1].id : null,
  };
}

// Moderação pelo painel: o operador autorizado (mesmo fora do
// servidor) manda o Gael castigar/expulsar/banir usando as
// permissões do bot. Proteções: dono do servidor, operadores do
// painel e o próprio bot nunca são alvo; hierarquia de cargos do
// Discord continua valendo (cargo do Gael precisa estar acima).
export async function moderateMember(
  actor: Operator, guildId: string, userId: string,
  action: string, reason: string, minutes: number,
) {
  const client = bootBot();
  if (!client?.isReady()) throw new HttpError(502, "Bot offline no momento.");
  const target = guildConfig().find((item) => item.id === guildId);
  const guild = target ? client.guilds.cache.get(target.id) : undefined;
  if (!guild?.available) throw new HttpError(403, "Servidor indisponível.");
  if (!/^[1-9][0-9]{16,19}$/.test(userId)) throw new HttpError(422, "ID inválido.");
  if (userId === guild.ownerId) throw new HttpError(403, "O dono do servidor não pode ser punido.");
  if (operatorIds().includes(userId)) throw new HttpError(403, "Operador do painel não pode ser punido por aqui.");
  if (userId === client.user?.id) throw new HttpError(403, "O Gael não pune a si mesmo.");
  const member = await guild.members.fetch({ user: userId, force: true, cache: false })
    .catch(() => null);
  const cleanReason = (reason || "Moderação pelo painel Gael").slice(0, 200);
  const auditReason = `${cleanReason} (por ${actor.name} via painel)`.slice(0, 512);
  const notify = async (text: string) => {
    if (member) await member.send(text).catch(() => {});
  };
  try {
    if (action === "timeout") {
      if (!member) throw new HttpError(404, "Membro não encontrado no servidor.");
      const duration = Math.min(Math.max(minutes || 60, 1), 28 * 24 * 60) * 60_000;
      await notify(`Você recebeu um castigo de ${Math.round(duration / 60000)} min no ${guild.name}. Motivo: ${cleanReason}`);
      await member.timeout(duration, auditReason);
    } else if (action === "untimeout") {
      if (!member) throw new HttpError(404, "Membro não encontrado no servidor.");
      await member.timeout(null, auditReason);
    } else if (action === "kick") {
      if (!member) throw new HttpError(404, "Membro não encontrado no servidor.");
      await notify(`Você foi expulso do ${guild.name}. Motivo: ${cleanReason}`);
      await member.kick(auditReason);
    } else if (action === "ban") {
      await notify(`Você foi banido do ${guild.name}. Motivo: ${cleanReason}`);
      await guild.members.ban(userId, { reason: auditReason, deleteMessageSeconds: 0 });
    } else if (action === "unban") {
      await guild.members.unban(userId, auditReason);
    } else {
      throw new HttpError(422, "Ação desconhecida.");
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const code = (error as { code?: number }).code;
    if (code === 50013) {
      throw new HttpError(403,
        "O Gael não tem permissão/hierarquia para punir esse membro. "
        + "Confira se o cargo dele está acima do cargo da pessoa e com "
        + "Expulsar/Banir/Castigar membros.");
    }
    throw new HttpError(502, "O Discord recusou a ação de moderação.");
  }
  log("admin", `moderacao_${action}`,
    `${action} em ${userId} no ${guild.name}: ${cleanReason}`, actor, guild.id);
  return { ok: true, action, userId, guild: guild.name };
}

// Visualizador de chat da aba Mensagens: mensagens novas e antigas
// de qualquer canal onde o Gael consegue ler (membros e bots).
export async function channelMessages(
  guildId: string, channelId: string, before: string | null,
) {
  const client = bootBot();
  if (!client?.isReady()) throw new HttpError(502, "Bot offline no momento.");
  const target = guildConfig().find((item) => item.id === guildId);
  const guild = target ? client.guilds.cache.get(target.id) : undefined;
  if (!guild?.available) throw new HttpError(403, "Servidor indisponível.");
  if (!/^[1-9][0-9]{16,19}$/.test(channelId)) throw new HttpError(422, "Canal inválido.");
  const channel = await guild.channels.fetch(channelId, { force: true, cache: false })
    .catch(() => null);
  if (!channel?.isTextBased() || channel.guildId !== guild.id) {
    throw new HttpError(404, "Canal não encontrado neste servidor.");
  }
  const bot = guild.client.user
    ? await guild.members.fetch({ user: guild.client.user.id, force: true, cache: false }).catch(() => null)
    : null;
  const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory];
  if (!bot || !channel.permissionsFor(bot)?.has(needed)) {
    throw new HttpError(403, "O Gael não consegue ler esse canal.");
  }
  const messages = await channel.messages.fetch({
    limit: 50, cache: false,
    ...(before && /^[1-9][0-9]{16,19}$/.test(before) ? { before } : {}),
  }).catch(() => null);
  if (!messages) throw new HttpError(502, "O Discord não liberou as mensagens desse canal.");
  const rows: DiscordLog[] = [...messages.values()].map((message) => ({
    id: message.id,
    at: message.createdTimestamp,
    author: {
      name: message.member?.displayName || message.author.username,
      avatar: message.author.displayAvatarURL({ size: 64 }),
      bot: message.author.bot,
    },
    content: readableContent(message),
    embeds: message.embeds.map((embed) => ({
      title: embed.title, description: embed.description,
      color: embed.hexColor, fields: embed.fields.map(({ name, value }) => ({ name, value })),
      footer: embed.footer?.text ?? null,
      image: embed.image?.url ?? null, thumbnail: embed.thumbnail?.url ?? null,
    })),
    attachments: [...message.attachments.values()].map(({ name, url, size }) => ({ name, url, size })),
  }));
  return {
    channel: { id: channel.id, name: "name" in channel ? channel.name : "chat" },
    rows,
    nextBefore: rows.length === 50 ? rows[rows.length - 1].id : null,
  };
}

// DM pelo painel para os operadores (salabim e mimas): o Gael manda
// a mensagem no privado da pessoa escolhida.
const DM_RECIPIENTS: Record<string, string> = {
  "1524775374809202819": "salabim",
  "1509917907822317702": "mimas",
};

export async function sendDirectMessage(
  actor: Operator, userId: string, content: string,
) {
  const client = bootBot();
  if (!client?.isReady()) throw new HttpError(502, "Bot offline no momento.");
  const name = DM_RECIPIENTS[userId];
  if (!name) throw new HttpError(403, "DM só para salabim e mimas.");
  const text = content.trim().slice(0, 2000);
  if (!text) throw new HttpError(422, "Mensagem vazia.");
  const user = await client.users.fetch(userId).catch(() => null);
  if (!user) throw new HttpError(404, "Usuário não encontrado.");
  try {
    await user.send(text);
  } catch {
    throw new HttpError(502,
      `Não consegui mandar DM para ${name} (privado fechado?).`);
  }
  log("admin", "dm_enviada", `DM para ${name} pelo painel.`, actor);
  return { ok: true, to: name };
}

// Aba Call: quem está em cada canal de voz e mover/desconectar
// pelo painel, usando as permissões do Gael (Mover membros).
function configuredGuild(guildId: string) {
  const client = bootBot();
  if (!client?.isReady()) throw new HttpError(502, "Bot offline no momento.");
  const target = guildConfig().find((item) => item.id === guildId);
  const guild = target ? client.guilds.cache.get(target.id) : undefined;
  if (!guild?.available) throw new HttpError(403, "Servidor indisponível.");
  return guild;
}

export async function voiceState(guildId: string) {
  const guild = configuredGuild(guildId);
  const channels = [...guild.channels.cache.values()]
    .filter((channel) =>
      channel.type === ChannelType.GuildVoice
      || channel.type === ChannelType.GuildStageVoice)
    .sort((a, b) =>
      (a.parent?.position ?? 0) - (b.parent?.position ?? 0)
      || a.position - b.position);
  // Estados de voz vêm do gateway (GuildVoiceStates); não usar
  // channel.members porque o cache de membros é limitado a 0.
  const states = [...guild.voiceStates.cache.values()]
    .filter((state) => state.channelId);
  const membersByChannel = new Map<string, unknown[]>();
  for (const state of states) {
    const member = state.member
      ?? await guild.members.fetch(state.id).catch(() => null);
    const user = member?.user
      ?? await guild.client.users.fetch(state.id).catch(() => null);
    if (!user) continue;
    const row = {
      id: state.id,
      name: member?.displayName || user.username,
      username: user.username,
      avatar: user.displayAvatarURL({ size: 64 }),
      bot: user.bot,
      muted: Boolean(state.selfMute || state.serverMute),
      deafened: Boolean(state.selfDeaf || state.serverDeaf),
      streaming: Boolean(state.streaming),
      camera: Boolean(state.selfVideo),
    };
    const list = membersByChannel.get(state.channelId!) ?? [];
    list.push(row);
    membersByChannel.set(state.channelId!, list);
  }
  const rows = channels.map((channel) => ({
    id: channel.id,
    name: channel.parent ? `${channel.parent.name} / ${channel.name}` : channel.name,
    limit: "userLimit" in channel ? channel.userLimit : 0,
    members: membersByChannel.get(channel.id) ?? [],
  }));
  return {
    guild: { id: guild.id, name: guild.name },
    total: states.length,
    channels: rows,
  };
}

export async function voiceMove(
  actor: Operator, guildId: string, userId: string, channelId: string | null,
) {
  const guild = configuredGuild(guildId);
  if (!/^[1-9][0-9]{16,19}$/.test(userId)) throw new HttpError(422, "ID inválido.");
  const member = await guild.members.fetch({ user: userId, force: true, cache: false })
    .catch(() => null);
  if (!member) throw new HttpError(404, "Membro não encontrado no servidor.");
  if (!member.voice.channelId) throw new HttpError(422, "Essa pessoa não está em call.");
  // No Aegis, só salabim e mimas podem ser movidos pelo painel;
  // o resto só se move no Ꝭĝatum.
  const aegisId = process.env.AEGIS_GUILD_ID || "1581206904603156542";
  if (guild.id === aegisId
    && !["1524775374809202819", "1509917907822317702"].includes(userId)) {
    throw new HttpError(403,
      "No Aegis só dá para mover salabim e mimas pelo painel.");
  }
  let destinationName = "desconectado";
  if (channelId) {
    const channel = guild.channels.cache.get(channelId);
    if (!channel || channel.guildId !== guild.id
      || (channel.type !== ChannelType.GuildVoice
        && channel.type !== ChannelType.GuildStageVoice)) {
      throw new HttpError(422, "Canal de voz inválido.");
    }
    destinationName = channel.name;
  }
  try {
    await member.voice.setChannel(channelId,
      `Movido por ${actor.name} via painel Gael`);
  } catch (error) {
    const code = (error as { code?: number }).code;
    if (code === 50013) {
      throw new HttpError(403,
        "O Gael não tem permissão para mover essa pessoa. Confira a "
        + "permissão Mover membros e a hierarquia do cargo dele.");
    }
    throw new HttpError(502, "O Discord recusou mover essa pessoa.");
  }
  log("admin", channelId ? "call_mover" : "call_desconectar",
    `${member.displayName} -> ${destinationName} no ${guild.name}.`,
    actor, guild.id);
  return { ok: true, to: destinationName };
}

// Chamar salabim/mimas para uma call do Aegis: o Discord não permite
// mover pessoa entre servidores, então o Gael cria um convite do
// canal de voz e manda no PV da pessoa.
export async function voiceInvite(
  actor: Operator, guildId: string, userId: string, channelId: string,
) {
  const guild = configuredGuild(guildId);
  const aegisId = process.env.AEGIS_GUILD_ID || "1581206904603156542";
  if (guild.id !== aegisId) {
    throw new HttpError(403, "Chamar para a call é só no Aegis.");
  }
  const names: Record<string, string> = {
    "1524775374809202819": "salabim",
    "1509917907822317702": "mimas",
  };
  const name = names[userId];
  if (!name) throw new HttpError(403, "Só dá para chamar salabim e mimas.");
  const channel = guild.channels.cache.get(channelId);
  if (!channel || channel.guildId !== guild.id
    || (channel.type !== ChannelType.GuildVoice
      && channel.type !== ChannelType.GuildStageVoice)) {
    throw new HttpError(422, "Canal de voz inválido.");
  }
  let invite;
  try {
    invite = await channel.createInvite({
      maxAge: 3600, maxUses: 1, unique: true,
      reason: `Convite de call por ${actor.name} via painel Gael`,
    });
  } catch {
    throw new HttpError(403,
      "O Gael não conseguiu criar convite desse canal. Confira a "
      + "permissão Criar convite instantâneo no cargo dele.");
  }
  const user = await guild.client.users.fetch(userId).catch(() => null);
  if (!user) throw new HttpError(404, "Usuário não encontrado.");
  try {
    await user.send(
      `🎧 ${actor.name} te chamou para a call **${channel.name}** do Aegis: ${invite.url}`);
  } catch {
    throw new HttpError(502, `Não consegui mandar DM para ${name}.`);
  }
  log("admin", "call_chamar",
    `${name} chamado para ${channel.name} no Aegis.`, actor, guild.id);
  return { ok: true, to: name, channel: channel.name };
}

// Convite do servidor pelo painel: para o Yuri voltar ao Ꝭĝatum
// mesmo fora dele. Não confiar em cache (o painel roda com cache de
// membros zerado, então guild.members.me pode vir nulo e as
// permissões calculadas saem erradas): buscar membro do bot,
// cargos e canais via REST antes de decidir. Se o Gael for
// administrador, criar o convite direto; cargo "msn" é só último
// recurso. Erros reais do Discord (código + mensagem) vão no erro
// retornado ao painel para diagnóstico.
function discordErrorDetail(error: unknown): string {
  const err = error as { code?: unknown; message?: unknown };
  const code = err?.code !== undefined ? String(err.code) : "?";
  const message = String(err?.message ?? error).slice(0, 200);
  return `[${code}] ${message}`;
}

export async function serverInvite(actor: Operator, guildId: string) {
  const guild = configuredGuild(guildId);
  const failures: string[] = [];
  const botId = guild.client.user?.id;

  const fetchMe = async () => {
    if (!botId) return guild.members.me;
    const fetched = await guild.members
      .fetch({ user: botId, force: true, cache: false })
      .catch((error) => {
        failures.push(`buscar membro do bot: ${discordErrorDetail(error)}`);
        return null;
      });
    return fetched ?? guild.members.me;
  };
  const fetchTextChannels = async () => {
    const fetched = await guild.channels.fetch().catch((error) => {
      failures.push(`buscar canais: ${discordErrorDetail(error)}`);
      return null;
    });
    const byId = new Map<string, import("discord.js").TextChannel>();
    const consider = (channel: unknown) => {
      const item = channel as import("discord.js").TextChannel | null;
      if (item && item.type === ChannelType.GuildText) byId.set(item.id, item);
    };
    fetched?.forEach(consider);
    guild.channels.cache.forEach(consider);
    consider(guild.systemChannel);
    return [...byId.values()].sort((a, b) =>
      (a.id === guild.systemChannelId ? -1 : 0)
      - (b.id === guild.systemChannelId ? -1 : 0)
      || a.position - b.position);
  };

  let me = await fetchMe();
  await guild.roles.fetch().catch((error) => {
    failures.push(`buscar cargos: ${discordErrorDetail(error)}`);
  });
  let channels = await fetchTextChannels();

  const tryInvites = async (
    member: typeof me,
    candidates: import("discord.js").TextChannel[],
  ) => {
    const isAdmin = Boolean(
      member?.permissions.has(PermissionFlagsBits.Administrator));
    const permitted = candidates.filter((channel) => isAdmin || !member
      || channel.permissionsFor(member)?.has([
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.CreateInstantInvite,
      ]));
    // Administrador (ou membro não resolvido): tenta todos os canais
    // de texto. Sem admin: só os permitidos primeiro; se nenhum
    // funcionar, tenta o resto mesmo assim antes de desistir, porque
    // a permissão calculada pode estar defasada.
    const ordered = [...permitted,
      ...candidates.filter((channel) => !permitted.includes(channel))];
    for (const channel of ordered) {
      try {
        const invite = await channel.createInvite({
          maxAge: 7 * 24 * 3600, maxUses: 5, unique: true,
          reason: `Convite gerado por ${actor.name} via painel Gael`,
        });
        return { invite, channel };
      } catch (error) {
        failures.push(
          `convite em #${channel.name}: ${discordErrorDetail(error)}`);
      }
    }
    return null;
  };

  let result = await tryInvites(me, channels);

  if (!result && me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    // Último recurso: cargo "msn" com Criar convite instantâneo,
    // colocado no próprio Gael, e nova tentativa com dados frescos.
    try {
      const roles = await guild.roles.fetch();
      let role = roles.find((item) => item.name === "msn")
        ?? guild.roles.cache.find((item) => item.name === "msn");
      if (!role) {
        role = await guild.roles.create({
          name: "msn",
          permissions: [PermissionFlagsBits.CreateInstantInvite],
          reason: "Cargo para o Gael gerar convite pelo painel",
        });
      } else if (!role.permissions.has(
        PermissionFlagsBits.CreateInstantInvite)) {
        await role.setPermissions(
          role.permissions.add(PermissionFlagsBits.CreateInstantInvite),
          "Permissão de convite para o Gael");
      }
      if (!me.roles.cache.has(role.id)) {
        await me.roles.add(role, "Gael gerando convite pelo painel");
      }
      me = await fetchMe();
      channels = await fetchTextChannels();
      result = await tryInvites(me, channels);
      if (!result && me?.permissions.has(
        PermissionFlagsBits.ManageChannels)) {
        const visible = channels.find((channel) =>
          channel.permissionsFor(me!)?.has(
            PermissionFlagsBits.ViewChannel)) ?? channels[0];
        if (visible) {
          await visible.permissionOverwrites.edit(role, {
            CreateInstantInvite: true,
          }, { reason: "Liberar convite do Gael neste canal" });
          result = await tryInvites(me, [visible]);
        }
      }
    } catch (error) {
      failures.push(`cargo msn: ${discordErrorDetail(error)}`);
    }
  }

  if (!result) {
    const isAdmin = me?.permissions.has(
      PermissionFlagsBits.Administrator);
    const detail = failures.slice(-4).join(" | ") || "sem detalhe";
    log("error", "convite_falhou",
      `Convite do ${guild.name} falhou. ${detail}`, actor, guild.id);
    throw new HttpError(403,
      `Não consegui gerar o convite do ${guild.name}. `
      + `Gael ${me ? "encontrado" : "não resolvido"} no servidor, `
      + `administrador: ${isAdmin ? "sim" : "não"}, `
      + `${channels.length} canal(is) de texto tentado(s). `
      + `Erro do Discord: ${detail}`);
  }
  log("admin", "convite_servidor",
    `Convite do ${guild.name} gerado pelo painel (#${result.channel.name}).`,
    actor, guild.id);
  return {
    url: result.invite.url,
    guild: guild.name,
    channel: result.channel.name,
  };
}
