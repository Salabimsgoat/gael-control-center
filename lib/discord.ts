import { ChannelType, Client, GatewayIntentBits, Options, PermissionFlagsBits, Routes, type APIGuildMember, type Guild, type GuildMember } from "discord.js";
import { guildConfig } from "./config";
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
      intents: [GatewayIntentBits.Guilds],
      makeCache: Options.cacheWithLimits({ ...Options.DefaultMakeCacheSettings, GuildMemberManager: 0 }),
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

export async function writableChannels({ guild, member, target }: GuildAccess) {
  if (!target.channels.length || !guild.client.user) return [];
  const bot = await guild.members.fetch({ user: guild.client.user.id, force: true, cache: false });
  const channels = await Promise.all(target.channels.map((id) =>
    guild.channels.fetch(id, { force: true, cache: false }).catch(() => null)));
  return channels.flatMap((channel) => {
    if (!channel || channel.guildId !== guild.id || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) return [];
    const required = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages];
    const operatorPermissions = member ? channel.permissionsFor(member) : null;
    const botPermissions = channel.permissionsFor(bot);
    if (!botPermissions.has(required)) return [];
    if (operatorPermissions && !operatorPermissions.has(required)) return [];
    return [{ channel, embed: botPermissions.has(PermissionFlagsBits.EmbedLinks)
      && (operatorPermissions?.has(PermissionFlagsBits.EmbedLinks) ?? true) }];
  });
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
    content: message.content,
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
