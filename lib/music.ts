import { guildConfig } from "./config";
import { HttpError } from "./http";

// Ponte com o bot Gael (processo separado no Wispbyte): o estado da
// música vive numa mensagem editável no canal de relatórios do Aegis
// e os comandos de controle são mensagens que o bot lê e apaga.
const STATE_CHANNEL = process.env.AEGIS_LOG_CHANNEL_ID?.trim()
  || "1583959463994335446";
const STATE_MARKER = "GAEL_MUSIC_STATE";
const CONTROL_MARKER = "GAEL_MUSIC_CONTROL";

async function discord(path: string, init?: RequestInit) {
  const token = process.env.DISCORD_BOT_TOKEN?.trim();
  if (!token) throw new HttpError(503, "Token do bot não configurado no painel.");
  const response = await fetch(`https://discord.com/api/v10${path}`, {
    ...init,
    headers: {
      Authorization: `Bot ${token}`,
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new HttpError(502, `Discord respondeu ${response.status} ao falar com o bot.`);
  }
  return response.status === 204 ? null : response.json();
}

export type MusicTrack = {
  title: string; url: string; duration: number;
  thumbnail: string | null; uploader: string; requestedBy: string;
};
export type MusicGuildState = {
  guildId: string; voiceChannelId: string | null; paused: boolean;
  volume: number; startedAt: number | null;
  current: MusicTrack | null; queue: MusicTrack[];
};

export async function musicState() {
  const messages = await discord(
    `/channels/${STATE_CHANNEL}/messages?limit=50`) as
    { content: string }[];
  const stateMessage = messages.find((m) => m.content.startsWith(STATE_MARKER));
  let states: MusicGuildState[] = [];
  if (stateMessage) {
    try {
      const json = stateMessage.content
        .replace(STATE_MARKER, "").replace(/```json|```/g, "").trim();
      states = JSON.parse(json);
    } catch { states = []; }
  }
  const guilds = await Promise.all(guildConfig()
    .filter((g) => g.id)
    .map(async (g) => {
      let voiceChannels: { id: string; name: string }[] = [];
      try {
        const channels = await discord(`/guilds/${g.id}/channels`) as
          { id: string; name: string; type: number }[];
        voiceChannels = channels
          .filter((c) => c.type === 2)
          .map((c) => ({ id: c.id, name: c.name }));
      } catch { /* sem canais */ }
      return {
        id: g.id!, name: g.name, voiceChannels,
        state: states.find((s) => s.guildId === g.id) ?? null,
      };
    }));
  return { guilds, botOnline: Boolean(stateMessage) };
}

export async function musicControl(actorId: string, body: unknown) {
  const input = body as {
    action?: string; guildId?: string; query?: string;
    voiceChannelId?: string; volume?: number; index?: number;
  };
  const actions = ["play", "skip", "pause", "resume", "stop", "volume", "remove", "loop"];
  if (!input.action || !actions.includes(input.action)) {
    throw new HttpError(400, "Ação de música inválida.");
  }
  if (!guildConfig().some((g) => g.id === input.guildId)) {
    throw new HttpError(400, "Servidor inválido.");
  }
  if (input.action === "play" && !input.query?.trim()) {
    throw new HttpError(400, "Informe o nome da música ou o link.");
  }
  await discord(`/channels/${STATE_CHANNEL}/messages`, {
    method: "POST",
    body: JSON.stringify({
      content: `${CONTROL_MARKER} ${JSON.stringify({
        action: input.action,
        guildId: input.guildId,
        query: input.query?.trim().slice(0, 300),
        voiceChannelId: input.voiceChannelId,
        volume: input.volume,
        index: input.index,
        requestedBy: actorId,
      })}`,
    }),
  });
  return { ok: true };
}
