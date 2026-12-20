"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Activity, ArrowUpRight, Clock, Download, Fingerprint, Radio, Send, Server as ServerIcon, ShieldCheck, Trophy, Users } from "lucide-react";
import { Avatar, pageNames } from "./shell";
import { Badge, Button, Card, Input, Select } from "./ui/primitives";
import { api, number, Pager, stamp, State, useData, type Bot, type Paged, type Server } from "./data";
import { MessageCenter } from "./messages";
import { MusicDashboard } from "./music";
import { VoicePanel } from "./voice";
import type { Log, Operator } from "@/lib/db";

const categoryNames: Record<string, string> = { auth: "Autenticação", admin: "Ações administrativas", publication: "Publicações", bot: "Operação do bot", activity: "Atividade voluntária", error: "Erros de integração" };
const eventNames: Record<string,string> = { login_realizado: "Login bem-sucedido", login_recusado: "Login recusado", logout: "Sessão encerrada", mensagem_publicada: "Mensagem publicada", registros_exportados: "Registros exportados", ranking_preferencia: "Preferência do ranking" };
const stateNames: Record<string, string> = { online: "Online", offline: "Offline", pendente: "Aguardando configuração" };

function Status({ bot }: { bot: Bot }) {
  return <Badge className={bot.state === "online" ? "success" : ""}><span className="dot" />{stateNames[bot.state]}</Badge>;
}

function PageHeading({ page, description, children }: { page: string; description?: string; children?: ReactNode }) {
  return <div className="page-heading"><div><h1>{pageNames[page]}</h1>{description && <p>{description}</p>}</div>{children}</div>;
}

function LogTable({ rows }: { rows: Log[] }) {
  if (!rows.length) return <State empty="Nenhum evento encontrado." />;
  return <div className="table-wrap"><table><thead><tr><th>Evento</th><th>Operador</th><th>Data e horário</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.id}>
      <td><div className="table-title">{eventNames[row.event] || row.event.replaceAll("_", " ")}</div><small>{row.detail}</small></td>
      <td>{row.actor_name ? <div className="person"><Avatar image={row.avatar} name={row.actor_name} size={30} /><span>{row.actor_name}<small>{row.actor_id}</small></span></div> : <span className="muted">Sistema</span>}</td>
      <td><span className="nowrap">{stamp(row.at)}</span><small>{categoryNames[row.category]}</small></td>
    </tr>)}</tbody>
  </table></div>;
}

function uptime(ms: number | null) {
  if (ms === null) return "—";
  const minutes = Math.floor(ms / 60000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

type Overview = { bot: Bot; servers: Server[]; sessionCount: number; sent: number; series: { date: string; count: number }[]; recent: Log[] };

function OverviewPage() {
  const query = useData<Overview>("overview", 0, 30000);
  const data = query.data;
  const max = Math.max(1, ...(data?.series.map((point) => point.count) ?? []));
  return <>
    <PageHeading page="" description="Acompanhe a conexão e a atividade administrativa dos seus servidores.">{data && <Status bot={data.bot} />}</PageHeading>
    <State error={query.error} loading={query.loading} />
    {data && <>
      <div className="metrics">
        <Card><div className="metric-label"><Radio size={16} /> Latência do bot</div><strong>{data.bot.latency === null ? "—" : `${data.bot.latency} ms`}</strong><small>Gateway do Discord</small></Card>
        <Card><div className="metric-label"><Clock size={16} /> Tempo online</div><strong>{uptime(data.bot.uptime)}</strong><small>Conexão atual</small></Card>
        <Card><div className="metric-label"><ServerIcon size={16} /> Servidores</div><strong>{number(data.servers.length)}</strong><small>{number(data.servers.reduce((sum, item) => sum + item.memberCount, 0))} membros somados</small></Card>
        <Card><div className="metric-label"><Fingerprint size={16} /> Sessões ativas</div><strong>{number(data.sessionCount)}</strong><small>Operadores autorizados</small></Card>
        <Card><div className="metric-label"><Send size={16} /> Publicações</div><strong>{number(data.sent)}</strong><small>Entregues desde o início</small></Card>
      </div>
      <div className="overview-grid">
        <Card><div className="card-head"><div><h2>Publicações por dia</h2><p>Últimos 7 dias · UTC</p></div><Activity size={18} /></div>
          <div className="chart" role="list" aria-label="Publicações por dia">
            {data.series.map((point) => <div className="chart-column" key={point.date} role="listitem" aria-label={`${point.date}: ${point.count}`}>
              <div className="chart-bar-box"><span>{point.count}</span><div className="chart-bar" style={{ height: point.count ? `${point.count / max * 85}%` : "2px" }} /></div>
              <small>{point.date.slice(8)}/{point.date.slice(5, 7)}</small>
            </div>)}
          </div>
        </Card>
        <Card><div className="card-head"><div><h2>Servidores conectados</h2><p>Disponíveis para a sua conta</p></div><Button asChild variant="ghost"><Link href="/painel/servidores" aria-label="Ver servidores"><ArrowUpRight size={17} /></Link></Button></div>
          {data.servers.length ? <div className="stack">{data.servers.map((server) => <div className="server-row" key={server.id}><Avatar image={server.icon} name={server.name} /><div><b>{server.name}</b><small>{number(server.memberCount)} membros</small></div></div>)}</div>
            : <State empty="Nenhum servidor disponível." />}
        </Card>
      </div>
      <Card><div className="card-head"><div><h2>Eventos recentes</h2><p>Últimas operações registradas</p></div><Button variant="outline" asChild><Link href="/painel/logs">Ver logs <ArrowUpRight size={15} /></Link></Button></div><LogTable rows={data.recent} /></Card>
    </>}
  </>;
}

function ServersPage() {
  const query = useData<{ servers: Server[]; bot: Bot }>("servers");
  return <><PageHeading page="servidores" description="Servidores vinculados ao Aegis que você pode gerenciar.">{query.data && <Status bot={query.data.bot} />}</PageHeading>
    <State {...query} empty={query.data?.servers.length === 0 ? "Nenhum servidor disponível para sua conta." : undefined} />
    <div className="overview-grid">{query.data?.servers.map((server) => <Card key={server.id}><div className="card-head">
      <div className="person"><Avatar image={server.icon} name={server.name} size={46} /><div><h2>{server.name}</h2><small>{server.id}</small></div></div><Badge className="success">Conectado</Badge>
    </div><div className="stack"><div className="stat-row"><span>Membros</span><b>{number(server.memberCount)}</b></div><div className="stat-row"><span>Cargos</span><b>{number(server.roles)}</b></div>
      <Button variant="outline" asChild><Link href={"/painel/membros?guild=" + server.id}><Users size={16} /> Ver membros</Link></Button></div></Card>)}</div>
  </>;
}


type DiscordLogRow = {
  id: string; at: number;
  author: { name: string; avatar: string | null; bot: boolean };
  content: string;
  embeds: { title: string | null; description: string | null; color: string | null;
    fields: { name: string; value: string }[]; footer: string | null;
    image: string | null; thumbnail: string | null }[];
  attachments: { name: string; url: string; size: number }[];
};
type DiscordLogsData = {
  guild: { id: string; name: string };
  guilds: { id: string; name: string }[];
  channel: { id: string; name: string };
  rows: DiscordLogRow[]; nextBefore: string | null;
};

function DiscordLogs() {
  const [guild, setGuild] = useState("");
  const [before, setBefore] = useState("");
  const [older, setOlder] = useState<DiscordLogRow[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState("");
  const [revision, setRevision] = useState(0);
  const params = new URLSearchParams();
  if (guild) params.set("guild", guild);
  const query = useData<DiscordLogsData>("discord-logs?" + params, revision, 30000);
  const data = query.data;
  const seen = new Set<string>();
  const rows = [...(data?.rows ?? []), ...older].filter((row) =>
    seen.has(row.id) ? false : (seen.add(row.id), true));
  const nextBefore = older.length ? before : data?.nextBefore;
  async function loadMore() {
    if (!data || !nextBefore) return;
    setLoadingMore(true); setMoreError("");
    try {
      const page = await api<DiscordLogsData>(
        `discord-logs?guild=${data.guild.id}&before=${nextBefore}`);
      setOlder([...older, ...page.rows]);
      setBefore(page.nextBefore ?? "");
    } catch (error) { setMoreError((error as Error).message); }
    finally { setLoadingMore(false); }
  }
  return <Card>
    <div className="card-head">
      <div><h2>Logs do Discord</h2>
        <p>{data ? `#${data.channel.name} · ${data.guild.name}` : "Canal de logs dos servidores"}</p></div>
      <div className="flex gap-2">
        {data && data.guilds.length > 1 && <Select aria-label="Servidor" value={data.guild.id}
          onChange={(event) => { setGuild(event.target.value); setOlder([]); setBefore(""); }}>
          {data.guilds.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select>}
        <Button variant="outline" onClick={() => { setOlder([]); setBefore(""); setRevision(revision + 1); }}>
          Atualizar</Button>
      </div>
    </div>
    <State {...query} empty={data && !rows.length ? "Nenhum log neste canal ainda." : undefined} />
    <div className="discord-logs">
      {rows.map((row) => <article className="discord-log" key={row.id}>
        <div className="person">
          <Avatar image={row.author.avatar} name={row.author.name} size={34} />
          <div><b>{row.author.name}</b>{row.author.bot && <Badge>APP</Badge>}
            <small>{stamp(row.at)}</small></div>
        </div>
        {row.content && <p className="discord-log-content">{row.content}</p>}
        {row.embeds.map((embed, index) => <div className="discord-embed" key={index}
          style={embed.color ? { borderLeftColor: embed.color } : undefined}>
          {embed.title && <b>{embed.title}</b>}
          {embed.description && <p>{embed.description}</p>}
          {embed.fields.map((field, fieldIndex) => <div key={fieldIndex}>
            <b>{field.name}</b><p>{field.value}</p></div>)}
          {embed.image && <img src={embed.image} alt="" loading="lazy" />}
          {embed.thumbnail && <img src={embed.thumbnail} alt="" loading="lazy" />}
          {embed.footer && <small>{embed.footer}</small>}
        </div>)}
        {row.attachments.map((file) => <div key={file.url}>
          {/\.(png|jpe?g|gif|webp)$/i.test(file.name)
            ? <img className="discord-log-image" src={file.url} alt={file.name} loading="lazy" />
            : <a href={file.url} target="_blank" rel="noreferrer">📎 {file.name}</a>}
        </div>)}
      </article>)}
    </div>
    {moreError && <State error={moreError} />}
    {nextBefore && <Button variant="outline" onClick={loadMore} disabled={loadingMore}>
      {loadingMore ? "Carregando…" : "Carregar logs mais antigos"}</Button>}
  </Card>;
}

function LogsPage({ page }: { page: string }) {
  const group = page === "autenticacao" ? "auth" : page === "historico" ? "admin" : "";
  const [filters, setFilters] = useState({ q: "", actor: "", category: "", event: "", from: "", to: "" });
  const [active, setActive] = useState(filters);
  const [index, setIndex] = useState(1);
  const [exportError, setExportError] = useState("");
  const [exporting, setExporting] = useState(false);
  const params = new URLSearchParams({ ...active, group, page: String(index) });
  if (active.from) params.set("from", new Date(active.from + "T00:00:00").toISOString());
  if (active.to) params.set("to", new Date(active.to + "T23:59:59.999").toISOString());
  const query = useData<Paged<Log>>("logs?" + params);
  async function download() {
    setExporting(true);
    setExportError("");
    try {
      const response = await fetch("/api/export?" + params, { method: "POST", cache: "no-store" });
      if (!response.ok) throw new Error((await response.json()).error);
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "aegis-registros.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { setExportError((error as Error).message); }
    finally { setExporting(false); }
  }
  return <><PageHeading page={page} description={group === "auth" ? "Entradas, tentativas recusadas e encerramentos de sessão." : "Consulte e exporte os registros disponíveis para a sua conta."}>
    <Button variant="outline" onClick={download} disabled={exporting || query.loading}><Download size={16} />{exporting ? "Exportando…" : "Exportar CSV"}</Button>
  </PageHeading>
  {page === "logs" && <DiscordLogs />}
  <Card>
    <form className="filters" onSubmit={(event) => { event.preventDefault(); setIndex(1); setActive(filters); }}>
      <label>Pesquisar<Input placeholder="Evento ou detalhe" value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} /></label>
      <label>Operador<Input placeholder="Nome ou ID Discord" value={filters.actor} onChange={(event) => setFilters({ ...filters, actor: event.target.value })} /></label>
      {group === "auth" ? <label>Evento<Select value={filters.event} onChange={(event) => setFilters({ ...filters, event: event.target.value })}><option value="">Todos</option>{Object.entries(eventNames).slice(0, 3).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</Select></label>
        : <label>Categoria<Select value={filters.category} onChange={(event) => setFilters({ ...filters, category: event.target.value })}><option value="">Todas</option>{Object.entries(categoryNames).filter(([id]) => !group || ["admin", "publication", "activity"].includes(id)).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</Select></label>}
      <label>De<Input type="date" value={filters.from} max={filters.to || undefined} onChange={(event) => setFilters({ ...filters, from: event.target.value })} /></label>
      <label>Até<Input type="date" value={filters.to} min={filters.from || undefined} onChange={(event) => setFilters({ ...filters, to: event.target.value })} /></label>
      <Button type="submit" variant="outline">Filtrar</Button>
    </form>
    <State {...query} error={query.error || exportError} />
    {query.data && <><LogTable rows={query.data.rows} /><Pager data={query.data} update={setIndex} /></>}
  </Card></>;
}

type Member = { id: string; name: string; nickname: string | null; avatar: string | null; roles: string[]; bot: boolean };
function Members({ guild }: { guild: string }) {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [role, setRole] = useState("");
  const [page, setPage] = useState(1);
  const result = useData<Paged<Member> & { roles: { id: string; name: string }[] }>("members?" + new URLSearchParams({ guild, q, kind, role, page: String(page) }));
  const [savedRoles, setSavedRoles] = useState<{ id: string; name: string }[]>([]);
  const [notice, setNotice] = useState("");
  async function moderate(item: Member, action: string, label: string) {
    const reason = window.prompt(`Motivo para ${label} ${item.nickname || item.name}:`, "");
    if (reason === null) return;
    if (!window.confirm(`Confirmar: ${label} ${item.nickname || item.name}?`)) return;
    try {
      await api("moderate", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guildId: guild, userId: item.id, action, reason, minutes: 60 }) });
      setNotice(`✅ ${label}: ${item.nickname || item.name}`);
    } catch (error) {
      setNotice(`⚠️ ${(error as Error).message}`);
    }
  }
  const roles = result.data?.roles ?? savedRoles;
  return <Card>
    <form className="filters" onSubmit={(event) => { event.preventDefault(); setPage(1); setQ(search); }}>
      <label>Pesquisar<Input value={search} placeholder="Nome, apelido ou ID" onChange={(event) => setSearch(event.target.value)} /></label>
      <label>Conta<Select value={kind} onChange={(event) => { setKind(event.target.value); setPage(1); }}><option value="">Todas</option><option value="human">Pessoas</option><option value="bot">Bots</option></Select></label>
      <label>Cargo<Select value={role} onChange={(event) => { setSavedRoles(roles); setRole(event.target.value); setPage(1); }}><option value="">Todos</option>{roles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></label>
      <Button type="submit" variant="outline">Pesquisar</Button>
    </form>
    {notice && <p className="muted">{notice}</p>}
    <State {...result} empty={result.data?.total === 0 ? "Nenhum membro corresponde aos filtros." : undefined} />
    {result.data && <>{result.data.rows.length > 0 && <div className="table-wrap"><table><thead><tr><th>Membro</th><th>ID Discord</th><th>Cargos</th><th>Moderação</th></tr></thead><tbody>
      {result.data.rows.map((item) => <tr key={item.id}><td><div className="person"><Avatar name={item.name} image={item.avatar} /><div>{item.nickname || item.name}{item.bot && <Badge className="ml-2">Bot</Badge>}<small>@{item.name}</small></div></div></td>
        <td className="mono">{item.id}</td><td><div className="role-list">{item.roles.length ? item.roles.map((name, index) => <Badge key={index}>{name}</Badge>) : <span className="muted">—</span>}</div></td><td><div className="role-list">
          <Button variant="outline" onClick={() => moderate(item, "timeout", "castigar 1h")}>Castigar 1h</Button>
          <Button variant="outline" onClick={() => moderate(item, "kick", "expulsar")}>Expulsar</Button>
          <Button variant="outline" onClick={() => moderate(item, "ban", "banir")}>Banir</Button>
        </div></td></tr>)}
    </tbody></table></div>}<Pager data={result.data} update={setPage} /></>}
  </Card>;
}

function Ranking({ guild }: { guild: string }) {
  const [revision, refresh] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const result = useData<{ rows: { id: string; name: string; total: number }[]; optedIn: boolean; start: number }>("ranking?guild=" + guild, revision);
  const data = result.data;
  async function change() {
    if (!data || pending) return;
    setError("");
    setPending(true);
    try {
      await api("ranking", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ guildId: guild, enabled: !data.optedIn }) });
      refresh((value) => value + 1);
    } catch (error) { setError((error as Error).message); }
    finally { setPending(false); }
  }
  return <Card><div className="card-head"><div><h2><Trophy size={18} /> Publicações do mês</h2>
    <p>Conta as publicações feitas após a sua adesão, a partir do início do mês em UTC.</p></div>
    {data && <Button disabled={pending} variant={data.optedIn ? "outline" : "default"} onClick={change}>{data.optedIn ? "Sair do ranking" : "Participar do ranking"}</Button>}</div>
    <State {...result} error={error || result.error} empty={data?.rows.length === 0 ? "Ainda não há publicações elegíveis." : undefined} />
    {data && data.rows.length > 0 && <div className="table-wrap"><table><thead><tr><th>Posição</th><th>Operador</th><th>Publicações</th></tr></thead><tbody>{data.rows.map((row, index) => <tr key={row.id}><td>{index + 1}</td><td>{row.name}</td><td>{number(row.total)}</td></tr>)}</tbody></table></div>}
  </Card>;
}

function GuildPage({ page }: { page: string }) {
  const [selection, select] = useState("");
  const query = useData<{ servers: Server[]; bot: Bot }>("servers");
  const fromUrl = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("guild");
  const servers = query.data?.servers ?? [];
  const guild = servers.find((item) => item.id === (selection || fromUrl)) ?? servers[0];
  const descriptions: Record<string, string> = {
    membros: "Pesquise membros e visualize os cargos do servidor selecionado.",
    mensagens: "Crie e publique mensagens pelo bot Aegis.",
    call: "Veja quem está em call e mova as pessoas entre canais de voz.",
    rankings: "Ranking mensal de publicações com participação voluntária.",
  };
  return <><PageHeading page={page} description={descriptions[page]}>
    {guild && <label className="guild-select">Servidor<Select value={guild.id} onChange={(event) => select(event.target.value)}>{servers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></label>}
    </PageHeading><State {...query} empty={query.data && !guild ? "O Aegis precisa estar online, instalado no servidor e sua conta precisa ter a permissão Gerenciar servidor." : undefined} />
    {guild && (page === "membros" ? <Members key={guild.id} guild={guild.id} /> : page === "mensagens" ? <MessageCenter key={guild.id} guild={guild} /> : page === "call" ? <VoicePanel key={guild.id} guild={guild.id} /> : <Ranking key={guild.id} guild={guild.id} />)}
  </>;
}

function SystemPage({ page, operator }: { page: string; operator: Operator }) {
  const query = useData<{ oauth: boolean; bot: Bot; redirectUri: string; servers: { name: string; configured: boolean }[] }>(page === "conta" ? null : "integrations");
  if (page === "conta") return <><PageHeading page={page} description="Identidade da sessão atual." /><Card><div className="card-head"><div className="person"><Avatar image={operator.avatar} name={operator.name} size={58} /><div><h2>{operator.name}</h2><small className="mono">{operator.id}</small></div></div><Badge><ShieldCheck size={14} /> Operador</Badge></div><div className="stack"><form action="/api/logout" method="post"><Button variant="outline">Encerrar sessão</Button></form></div></Card></>;
  return <><PageHeading page={page} description={page === "integracoes" ? "Estado da autenticação e da conexão com o Discord." : "Configuração ativa do painel."} />
    <State {...query} />
    {query.data && <Card><div className="card-head"><h2>{page === "integracoes" ? "Discord" : "Ambiente"}</h2>{page === "integracoes" && <Status bot={query.data.bot} />}</div><div className="stack">
      <div className="stat-row"><span>Discord OAuth2</span><Badge>{query.data.oauth ? "Configurado" : "Pendente"}</Badge></div>
      <div className="stat-row"><span>URL de retorno</span><code className="wrap-anywhere">{query.data.redirectUri}</code></div>
      {query.data.servers.map((item) => <div key={item.name} className="stat-row"><span>{item.name}</span><Badge>{item.configured ? "ID configurado" : "Pendente"}</Badge></div>)}
      {page === "configuracoes" && <p className="muted">A lista de operadores, os servidores e os canais de publicação são definidos no ambiente do backend.</p>}
    </div></Card>}
  </>;
}

export function Dashboard({ page, operator }: { page: string; operator: Operator }) {
  if (!page) return <OverviewPage />;
  if (page === "servidores") return <ServersPage />;
  if (page === "musica") return <><PageHeading page={page} description="Busque pelo nome ou cole o link: o Gael toca na call." /><MusicDashboard /></>;
  if (["logs", "autenticacao", "historico"].includes(page)) return <LogsPage page={page} />;
  if (["membros", "mensagens", "call", "rankings"].includes(page)) return <GuildPage page={page} />;
  return <SystemPage page={page} operator={operator} />;
}
