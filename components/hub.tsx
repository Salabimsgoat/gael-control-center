"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { DiscordSDK } from "@discord/embedded-app-sdk";
import { ListMusic, Music2, Pause, Play, RefreshCw, Repeat, Search, SkipForward, Square, Volume2, X } from "lucide-react";

const CLIENT_ID = "1583845846871703666";

type Track = {
  title: string; url: string; duration: number;
  thumbnail: string | null; uploader: string; requestedBy: string;
};
type GuildMusic = {
  id: string; name: string;
  voiceChannels: { id: string; name: string }[];
  state: {
    voiceChannelId: string | null; paused: boolean; loop?: boolean; volume: number;
    startedAt: number | null; current: Track | null; queue: Track[];
  } | null;
};

// Capas do YouTube passam pelo proxy da Activity (mapeamento
// /img/ytimg no portal); fora dela, URL normal.
function thumb(url: string | null) {
  if (!url) return null;
  if (typeof window !== "undefined"
    && window.location.hostname.endsWith("discordsays.com")) {
    return url.replace("https://i.ytimg.com", "/img/ytimg");
  }
  return url;
}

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
  const [results, setResults] = useState<{
    videoId: string; title: string; duration: string;
    uploader: string; thumbnail: string; url: string;
  }[]>([]);
  const [offset, setOffset] = useState(0);
  const [searching, setSearching] = useState(false);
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

  async function doSearch(nextOffset = 0) {
    if (!search.trim()) return;
    setSearching(true);
    try {
      const response = await fetch(
        `/api/activity-search?q=${encodeURIComponent(search.trim())}&offset=${nextOffset}`,
        { headers: { Authorization: `Bearer ${tokenRef.current}` } });
      const data = await response.json();
      setResults(data.results ?? []);
      setOffset(nextOffset);
      if (!data.results?.length) setNotice("Nenhum resultado. Tenta outro nome.");
    } catch {
      setNotice("A busca falhou. Tenta de novo.");
    } finally {
      setSearching(false);
    }
  }

  async function playUrl(url: string) {
    await control("play", {
      query: url,
      voiceChannelId: channelId || guild?.voiceChannels[0]?.id,
    });
    setNotice("Tocando a escolhida…");
    setResults([]);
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
      <div className="hub-search">
        <input aria-label="Música ou link"
          placeholder="Nome da música ou link do YouTube…"
          value={search} onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void doSearch(0); }} />
        <button onClick={() => void doSearch(0)}>
          <Search size={16} /> {searching ? "Buscando…" : "Buscar"}
        </button>
        {results.length > 0 && <button onClick={() => void doSearch(offset + 4)}>
          <RefreshCw size={16} /> Outros
        </button>}
      </div>
    </header>
    {results.length > 0 && <ul className="music-results">
      {results.map((result) => <li key={result.videoId}>
        <img src={thumb(result.thumbnail) ?? undefined} alt="" />
        <div><b>{result.title}</b>
          <small>{result.uploader} · {result.duration}</small></div>
        <button onClick={() => void playUrl(result.url)}>
          <Play size={15} /> Tocar
        </button>
      </li>)}
    </ul>}
    {status && <p className="hub-status">{status}</p>}
    {notice && <p className="hub-notice">{notice}</p>}
    <div className="hub-body">
      <section className="hub-now">
        {current?.thumbnail
          ? <img src={thumb(current.thumbnail) ?? undefined} alt="" className="hub-cover" />
          : <div className="hub-cover hub-cover-empty"><Music2 size={64} /></div>}
        <h2>{current?.title ?? "Nada tocando"}</h2>
        <p className="muted">{current?.uploader ?? "Busque uma música para começar"}</p>
        {current && <p className="hub-requester">Pedido por <b>{current.requestedBy}</b></p>}
      </section>
      <section className="hub-queue">
        <p className="music-label"><ListMusic size={14} /> Queue</p>
        {state?.queue.length ? <ol className="hub-queue-list">
          {state.queue.map((track, index) => <li key={index}>
            {track.thumbnail
              ? <img src={thumb(track.thumbnail) ?? undefined} alt="" />
              : <span className="hub-queue-empty"><Music2 size={16} /></span>}
            <div>
              <b>{track.title}</b>
              <small>{track.uploader} · {fmt(track.duration)}</small>
            </div>
            <button aria-label={`Remover ${track.title}`}
              onClick={() => void control("remove", { index })}>
              <X size={15} />
            </button>
          </li>)}
        </ol> : <p className="muted">Fila vazia. As próximas músicas aparecem aqui.</p>}
      </section>
    </div>
    <footer className="hub-player">
      <div className="hub-player-track">
        {current?.thumbnail && <img src={thumb(current.thumbnail) ?? undefined} alt="" />}
        <div>
          <b>{current?.title ?? "Gael Hub Music"}</b>
          <small>{current?.uploader ?? guild?.name ?? ""}</small>
        </div>
      </div>
      <div className="hub-player-center">
        <div className="hub-player-buttons">
          <button aria-label="Parar" onClick={() => void control("stop")}>
            <Square size={17} />
          </button>
          <button className="hub-play" aria-label={state?.paused ? "Continuar" : "Pausar"}
            onClick={() => void control(state?.paused ? "resume" : "pause")}>
            {state?.paused ? <Play size={22} /> : <Pause size={22} />}
          </button>
          <button aria-label="Pular" onClick={() => void control("skip")}>
            <SkipForward size={19} />
          </button>
          <button aria-label="Repetir" className={state?.loop ? "hub-active" : ""}
            onClick={() => void control("loop")}>
            <Repeat size={17} />
          </button>
        </div>
        <div className="hub-progress-row">
          <small className="mono">{fmt(elapsed)}</small>
          <div className="music-progress">
            <span style={{ width: `${progress}%` }} />
          </div>
          <small className="mono">{fmt(current?.duration ?? 0)}</small>
        </div>
      </div>
      <label className="music-volume"><Volume2 size={16} />
        <input type="range" min={0} max={150}
          defaultValue={state?.volume ?? 80}
          onMouseUp={(e) => void control("volume",
            { volume: Number((e.target as HTMLInputElement).value) })} />
      </label>
    </footer>
  </main>;
}
