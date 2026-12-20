"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { DiscordSDK } from "@discord/embedded-app-sdk";
import { Music2, Pause, Play, Search, SkipForward, Square, Volume2 } from "lucide-react";

const CLIENT_ID = "1583845846871703666";

type Track = {
  title: string; url: string; duration: number;
  thumbnail: string | null; uploader: string; requestedBy: string;
};
type GuildMusic = {
  id: string; name: string;
  voiceChannels: { id: string; name: string }[];
  state: {
    voiceChannelId: string | null; paused: boolean; volume: number;
    startedAt: number | null; current: Track | null; queue: Track[];
  } | null;
};

function fmt(seconds: number) {
  if (!seconds) return "ao vivo";
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function GaelHubMusic() {
  const [status, setStatus] = useState("Conectando ao Discord…");
  const [guilds, setGuilds] = useState<GuildMusic[]>([]);
  const [guildId, setGuildId] = useState("");
  const [channelId, setChannelId] = useState("");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(Date.now());
  const tokenRef = useRef("");

  const load = useCallback(async () => {
    if (!tokenRef.current) return;
    const response = await fetch("/api/activity-music", {
      headers: { Authorization: `Bearer ${tokenRef.current}` },
      cache: "no-store",
    });
    if (!response.ok) return;
    const data = await response.json();
    setGuilds(data.guilds ?? []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const sdk = new DiscordSDK(CLIENT_ID);
        await sdk.ready();
        if (sdk.guildId) setGuildId(sdk.guildId);
        if (sdk.channelId) setChannelId(sdk.channelId);
        const verifier = base64Url(
          crypto.getRandomValues(new Uint8Array(48)));
        const digest = await crypto.subtle.digest(
          "SHA-256", new TextEncoder().encode(verifier));
        const challenge = base64Url(new Uint8Array(digest));
        const { code } = await sdk.commands.authorize({
          client_id: CLIENT_ID,
          response_type: "code",
          state: "",
          prompt: "none",
          scope: ["identify", "guilds"],
          code_challenge: challenge,
          code_challenge_method: "S256",
        } as Parameters<typeof sdk.commands.authorize>[0]);
        const tokenResponse = await fetch("/api/activity-token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, codeVerifier: verifier }),
        });
        const tokenData = await tokenResponse.json();
        if (!tokenResponse.ok) {
          throw new Error(tokenData.error || "Falha na autenticação.");
        }
        tokenRef.current = tokenData.accessToken;
        await sdk.commands.authenticate({
          access_token: tokenData.accessToken,
        });
        if (!cancelled) {
          setStatus("");
          await load();
        }
      } catch (error) {
        if (!cancelled) {
          setStatus(error instanceof Error
            ? error.message : "Não consegui abrir o hub.");
        }
      }
    })();
    const poll = setInterval(() => { void load(); }, 4000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { cancelled = true; clearInterval(poll); clearInterval(tick); };
  }, [load]);

  const guild = guilds.find((g) => g.id === guildId) ?? guilds[0];
  const state = guild?.state;
  const current = state?.current;

  async function control(action: string, extra: Record<string, unknown> = {}) {
    if (!guild) return;
    setNotice("");
    const response = await fetch("/api/activity-music", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${tokenRef.current}`,
      },
      body: JSON.stringify({ action, guildId: guild.id, ...extra }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) setNotice(data.error || "Falha ao enviar comando.");
    setTimeout(() => { void load(); }, 1500);
    setTimeout(() => { void load(); }, 4000);
  }

  async function play() {
    if (!search.trim()) return;
    await control("play", {
      query: search.trim(),
      voiceChannelId: channelId || guild?.voiceChannels[0]?.id,
    });
    setNotice("Buscando e tocando…");
    setSearch("");
  }

  const elapsed = current && state?.startedAt && !state.paused
    ? Math.min(current.duration || 0, (now - state.startedAt) / 1000) : 0;
  const progress = current?.duration
    ? Math.min(100, (elapsed / current.duration) * 100) : 0;

  return <main className="hub">
    <header className="hub-head">
      <span className="hub-logo"><Music2 size={22} /></span>
      <div><h1>Gael Hub Music</h1><small>{guild?.name ?? "Discord"}</small></div>
    </header>
    {status && <p className="hub-status">{status}</p>}
    <div className="hub-search">
      <input aria-label="Música ou link"
        placeholder="Nome da música ou link do YouTube…"
        value={search} onChange={(e) => setSearch(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") void play(); }} />
      <button onClick={() => void play()}><Search size={16} /> Tocar</button>
    </div>
    {notice && <p className="hub-notice">{notice}</p>}
    <section className="hub-card">
      <p className="music-label">Tocando agora</p>
      {current ? <>
        <div className="music-now">
          {current.thumbnail &&
            <img src={current.thumbnail} alt="" className="music-thumb" />}
          <div>
            <h2>{current.title}</h2>
            <p className="muted">{current.uploader}</p>
            <p className="mono">{fmt(elapsed)} / {fmt(current.duration)}</p>
          </div>
        </div>
        <div className="music-progress">
          <span style={{ width: `${progress}%` }} />
        </div>
        <div className="music-controls">
          <button aria-label={state?.paused ? "Continuar" : "Pausar"}
            onClick={() => void control(state?.paused ? "resume" : "pause")}>
            {state?.paused ? <Play size={18} /> : <Pause size={18} />}
          </button>
          <button aria-label="Pular" onClick={() => void control("skip")}>
            <SkipForward size={18} />
          </button>
          <button aria-label="Parar" onClick={() => void control("stop")}>
            <Square size={18} />
          </button>
          <label className="music-volume"><Volume2 size={16} />
            <input type="range" min={0} max={150}
              defaultValue={state?.volume ?? 80}
              onMouseUp={(e) => void control("volume",
                { volume: Number((e.target as HTMLInputElement).value) })} />
          </label>
        </div>
      </> : <p className="muted">Nada tocando. Busque uma música acima.</p>}
    </section>
    <section className="hub-card">
      <p className="music-label">Fila</p>
      {state?.queue.length ? <ol className="music-queue">
        {state.queue.map((track, index) => <li key={index}>
          <span>{track.title}</span>
          <small className="mono">{fmt(track.duration)}</small>
        </li>)}
      </ol> : <p className="muted">Fila vazia.</p>}
    </section>
  </main>;
}
