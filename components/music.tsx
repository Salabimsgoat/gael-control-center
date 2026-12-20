"use client";
import { useEffect, useState } from "react";
import { Music2, Pause, Play, RefreshCw, Search, SkipForward, Square, Volume2 } from "lucide-react";
import { api, useData } from "./data";
import { Button, Card } from "./ui/primitives";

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

export function MusicDashboard() {
  const [revision, setRevision] = useState(0);
  const query = useData<{ guilds: GuildMusic[]; botOnline: boolean }>(
    "music", revision, 5000);
  const [guildId, setGuildId] = useState("");
  const [voiceChannelId, setVoiceChannelId] = useState("");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [results, setResults] = useState<{
    videoId: string; title: string; duration: string;
    uploader: string; thumbnail: string; url: string;
  }[]>([]);
  const [offset, setOffset] = useState(0);
  const [searching, setSearching] = useState(false);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const guilds = query.data?.guilds ?? [];
  const guild = guilds.find((g) => g.id === guildId) ?? guilds[0];
  const state = guild?.state;
  const current = state?.current;

  async function control(action: string, extra: Record<string, unknown> = {}) {
    if (!guild) return;
    setNotice("");
    try {
      await api("music", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, guildId: guild.id, ...extra }),
      });
      setTimeout(() => setRevision((r) => r + 1), 1500);
      setTimeout(() => setRevision((r) => r + 1), 4000);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Falha ao enviar comando.");
    }
  }

  async function doSearch(nextOffset = 0) {
    if (!search.trim()) return;
    setSearching(true);
    try {
      const data = await api<{ results: typeof results }>(
        `music-search?q=${encodeURIComponent(search.trim())}&offset=${nextOffset}`);
      setResults(data.results);
      setOffset(nextOffset);
      if (!data.results.length) setNotice("Nenhum resultado. Tenta outro nome.");
    } catch {
      setNotice("A busca falhou. Tenta de novo.");
    } finally {
      setSearching(false);
    }
  }

  async function playUrl(url: string) {
    await control("play", {
      query: url,
      voiceChannelId: voiceChannelId || guild?.voiceChannels[0]?.id,
    });
    setNotice("Tocando a escolhida…");
  }

  async function play() {
    if (!search.trim()) return;
    await control("play", {
      query: search.trim(),
      voiceChannelId: voiceChannelId || guild?.voiceChannels[0]?.id,
    });
    setNotice("Buscando e tocando…");
    setSearch("");
  }

  const elapsed = current && state?.startedAt && !state.paused
    ? Math.min(current.duration || 0, (now - state.startedAt) / 1000)
    : 0;
  const progress = current?.duration
    ? Math.min(100, (elapsed / current.duration) * 100) : 0;

  return <div className="music-dashboard">
    <Card>
      <div className="music-search">
        <select aria-label="Servidor" value={guild?.id ?? ""}
          onChange={(e) => { setGuildId(e.target.value); setVoiceChannelId(""); }}>
          {guilds.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <select aria-label="Canal de voz" value={voiceChannelId}
          onChange={(e) => setVoiceChannelId(e.target.value)}>
          <option value="">Canal de voz…</option>
          {guild?.voiceChannels.map((c) =>
            <option key={c.id} value={c.id}>🔊 {c.name}</option>)}
        </select>
        <input aria-label="Música ou link" placeholder="Nome da música ou link do YouTube…"
          value={search} onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void doSearch(0); }} />
        <Button onClick={() => void doSearch(0)}>
          <Search size={16} /> {searching ? "Buscando…" : "Buscar"}
        </Button>
        {results.length > 0 && <Button variant="outline"
          onClick={() => void doSearch(offset + 4)}>
          <RefreshCw size={16} /> Outros resultados
        </Button>}
      </div>
      {results.length > 0 && <ul className="music-results">
        {results.map((result) => <li key={result.videoId}>
          <img src={result.thumbnail} alt="" />
          <div><b>{result.title}</b>
            <small>{result.uploader} · {result.duration}</small></div>
          <Button onClick={() => void playUrl(result.url)}>
            <Play size={15} /> Tocar
          </Button>
        </li>)}
      </ul>}
      {notice && <p className="muted">{notice}</p>}
      {query.data && !query.data.botOnline &&
        <p className="muted">O bot ainda não publicou o estado da música. Se ele estiver online, aguarde alguns segundos.</p>}
    </Card>

    <div className="music-grid">
      <Card>
        <p className="music-label"><Music2 size={14} /> Tocando agora</p>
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
          <div className="music-progress"><span style={{ width: `${progress}%` }} /></div>
          <div className="music-controls">
            <Button variant="outline" aria-label={state?.paused ? "Continuar" : "Pausar"}
              onClick={() => void control(state?.paused ? "resume" : "pause")}>
              {state?.paused ? <Play size={18} /> : <Pause size={18} />}
            </Button>
            <Button variant="outline" aria-label="Pular"
              onClick={() => void control("skip")}><SkipForward size={18} /></Button>
            <Button variant="outline" aria-label="Parar"
              onClick={() => void control("stop")}><Square size={18} /></Button>
            <label className="music-volume"><Volume2 size={16} />
              <input type="range" min={0} max={150} defaultValue={state?.volume ?? 80}
                onMouseUp={(e) => void control("volume",
                  { volume: Number((e.target as HTMLInputElement).value) })} />
            </label>
          </div>
        </> : <p className="muted">Nada tocando. Busque uma música acima ou use /tocar no Discord.</p>}
      </Card>

      <Card>
        <p className="music-label">Fila</p>
        {state?.queue.length ? <ol className="music-queue">
          {state.queue.map((track, index) => <li key={index}>
            <span>{track.title}</span><small className="mono">{fmt(track.duration)}</small>
          </li>)}
        </ol> : <p className="muted">Fila vazia.</p>}
      </Card>
    </div>
  </div>;
}
