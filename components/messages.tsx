"use client";
import { useRef, useState } from "react";
import { ArrowUpRight, Bot, Hash, Image, Plus, Send, Trash2 } from "lucide-react";
import { Badge, Button, Card, Input, Select } from "./ui/primitives";
import { api, Pager, stamp, State, useData, type Paged, type Server } from "./data";
import { Avatar } from "./shell";

type Channel = { id: string; name: string; embed: boolean };
type Publication = { actor_id: string; actor_name: string; channel_id: string; channel_name: string; message_id: string | null; state: string; at: number };
type Embed = { title: string; description: string; color: string; image: string; footer: string; fields: { name: string; value: string; inline: boolean }[] };
const initialEmbed: Embed = { title: "", description: "", color: "#a78bfa", image: "", footer: "", fields: [] };
const statuses: Record<string, string> = { sent: "Enviada", failed: "Recusada", unknown: "Entrega incerta", pending: "Pendente" };


type ChatRow = {
  id: string; at: number;
  author: { name: string; avatar: string | null; bot: boolean };
  content: string;
  embeds: { title: string | null; description: string | null; color: string | null;
    fields: { name: string; value: string }[]; footer: string | null;
    image: string | null; thumbnail: string | null }[];
  attachments: { name: string; url: string; size: number }[];
};
type ChatData = { channel: { id: string; name: string }; rows: ChatRow[]; nextBefore: string | null };

// Painel de leitura do chat: mensagens novas (atualiza sozinho a
// cada 15s) e antigas (botão carrega as anteriores), de membros e
// do bot, no canal escolhido.
function ChannelViewer({ guildId, channels }: { guildId: string; channels: Channel[] }) {
  const [channelId, setChannelId] = useState("");
  const [older, setOlder] = useState<ChatRow[]>([]);
  const [before, setBefore] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState("");
  const [tab, setTab] = useState<"recentes" | "passadas">("recentes");
  const selected = channels.find(({ id }) => id === channelId) ?? channels[0];
  const query = useData<ChatData>(selected
    ? `channel-messages?guild=${guildId}&channel=${selected.id}` : null, 0, 15000);
  const data = query.data;
  const seen = new Set<string>();
  const allRows = [...older, ...(data?.rows ?? [])]
    .filter((row) => seen.has(row.id) ? false : (seen.add(row.id), true));
  // Recentes: mais novas primeiro. Passadas: só as antigas carregadas,
  // também da mais nova para a mais velha.
  const recentIds = new Set((data?.rows ?? []).map((row) => row.id));
  const rows = (tab === "recentes"
    ? allRows.filter((row) => recentIds.has(row.id))
    : allRows.filter((row) => !recentIds.has(row.id)))
    .sort((a, b) => b.at - a.at);
  const nextBefore = older.length ? before : data?.nextBefore;
  async function loadOlder() {
    if (!selected || !nextBefore) return;
    setLoadingMore(true); setMoreError("");
    try {
      const page = await api<ChatData>(
        `channel-messages?guild=${guildId}&channel=${selected.id}&before=${nextBefore}`);
      setOlder([...page.rows, ...older]);
      setBefore(page.nextBefore ?? "");
    } catch (error) { setMoreError((error as Error).message); }
    finally { setLoadingMore(false); }
  }
  return <Card>
    <div className="card-head">
      <div><h2>Visualizar chat</h2>
        <p>Mensagens dos membros e do bot, novas e antigas. Atualiza sozinho.</p></div>
      <Select aria-label="Canal" value={selected?.id || ""}
        onChange={(event) => { setChannelId(event.target.value); setOlder([]); setBefore(""); }}>
        {channels.map((channel) => <option key={channel.id} value={channel.id}>#{channel.name}</option>)}
      </Select>
    </div>
    <div className="role-list">
      <Button variant={tab === "recentes" ? "default" : "outline"}
        onClick={() => setTab("recentes")}>Mensagens recentes</Button>
      <Button variant={tab === "passadas" ? "default" : "outline"}
        onClick={() => setTab("passadas")}>Mensagens passadas</Button>
    </div>
    <State {...query} empty={data && !rows.length
      ? (tab === "recentes" ? "Nenhuma mensagem neste canal ainda."
        : "Nada carregado ainda: aperta o botão abaixo para buscar as antigas.")
      : undefined} />
    {tab === "passadas" && nextBefore && <Button variant="outline" onClick={loadOlder} disabled={loadingMore}>
      {loadingMore ? "Carregando…" : "Carregar mensagens mais antigas"}</Button>}
    {moreError && <State error={moreError} />}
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
  </Card>;
}


function DirectMessage() {
  const [userId, setUserId] = useState("1524775374809202819");
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  async function send() {
    if (!content.trim() || busy) return;
    setBusy(true); setNotice("");
    try {
      const result = await api<{ to: string }>("dm", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, content }),
      });
      setNotice(`✅ DM enviada para ${result.to}.`);
      setContent("");
    } catch (error) {
      setNotice(`⚠️ ${(error as Error).message}`);
    } finally { setBusy(false); }
  }
  return <Card>
    <div className="card-head"><div><h2>Mensagem no privado</h2>
      <p>O Gael manda DM para salabim ou mimas.</p></div></div>
    <form className="stack editor" onSubmit={(event) => { event.preventDefault(); send(); }}>
      <label>Para<Select value={userId} onChange={(event) => setUserId(event.target.value)}>
        <option value="1524775374809202819">salabim</option>
        <option value="1509917907822317702">mimas</option>
      </Select></label>
      <label>Mensagem<textarea className="field" rows={3} maxLength={2000}
        value={content} onChange={(event) => setContent(event.target.value)}
        placeholder="Digite a mensagem do privado" /></label>
      <Button type="submit" disabled={busy || !content.trim()}>
        <Send size={16} />{busy ? "Enviando…" : "Mandar no PV"}</Button>
      {notice && <p className="muted">{notice}</p>}
    </form>
  </Card>;
}


function ServerInvite({ guild }: { guild: Server }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  async function generate() {
    if (busy) return;
    setBusy(true); setNotice("");
    try {
      const result = await api<{ url: string; channel: string }>(
        "server-invite", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ guildId: guild.id }),
        });
      setUrl(result.url);
      setNotice(`Convite do canal #${result.channel}, vale 7 dias e 5 usos.`);
    } catch (error) {
      setNotice(`⚠️ ${(error as Error).message}`);
    } finally { setBusy(false); }
  }
  return <Card>
    <div className="card-head"><div><h2>Convite do servidor</h2>
      <p>Gera um link para entrar no {guild.name}, mesmo estando fora dele.</p></div></div>
    <div className="stack editor">
      <Button onClick={generate} disabled={busy}>
        {busy ? "Gerando…" : "Gerar link de convite"}</Button>
      {url && <div className="role-list">
        <input className="field" readOnly value={url}
          onFocus={(event) => event.target.select()} />
        <Button variant="outline" onClick={() => {
          navigator.clipboard?.writeText(url).catch(() => {});
          setNotice("✅ Link copiado.");
        }}>Copiar</Button>
        <a className="btn btn-outline" href={url} target="_blank" rel="noreferrer">
          Abrir convite</a>
      </div>}
      {notice && <p className="muted">{notice}</p>}
    </div>
  </Card>;
}

export function MessageCenter({ guild }: { guild: Server }) {
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const [channelId, setChannel] = useState("");
  const [content, setContent] = useState("");
  const [embedEnabled, setEmbedEnabled] = useState(false);
  const [embed, setEmbed] = useState(initialEmbed);
  const [previewImage, setPreviewImage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");
  const confirm = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const requestId = useRef("");
  const query = useData<Paged<Publication> & { channels: Channel[] }>(`messages?guild=${guild.id}&page=${page}`, revision);
  const channels = query.data?.channels ?? [];
  const destination = channels.find(({ id }) => id === channelId) ?? (channels.length === 1 ? channels[0] : undefined);
  const showEmbed = Boolean(embedEnabled && destination?.embed);

  async function publish() {
    if (!destination || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setSent("");
    try {
      const result = await api<{ messageId: string }>("publish", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: requestId.current, guildId: guild.id, channelId: destination.id, content, embed: showEmbed ? embed : null }) });
      setSent("Mensagem publicada em #" + destination.name + ".");
      setContent("");
      setEmbed(initialEmbed);
      setEmbedEnabled(false);
      setPage(1);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      confirm.current?.close();
      refresh((value) => value + 1);
      inFlight.current = false;
      setBusy(false);
    }
  }

  function editField(index: number, patch: Partial<Embed["fields"][number]>) {
    setEmbed({ ...embed, fields: embed.fields.map((field, position) => position === index ? { ...field, ...patch } : field) });
  }
  return <>
    <State {...query} empty={query.data && !channels.length ? "Nenhum canal de publicação aprovado está disponível para esta conta." : undefined} />
    {(channels.length > 0 || query.loading) && <div className="messages-grid">
      <Card><div className="card-head"><h2>Nova publicação</h2><Badge>{guild.name}</Badge></div>
        <form className="stack editor" onSubmit={(event) => {
          event.preventDefault();
          if (!destination) return;
          requestId.current = window.crypto.randomUUID();
          confirm.current?.showModal();
        }}>
          <label>Canal<Select required value={destination?.id || ""} onChange={(event) => { setChannel(event.target.value); setEmbedEnabled(false); }}>
            <option value="">Escolha um canal</option>{channels.map((channel) => <option key={channel.id} value={channel.id}>#{channel.name}</option>)}
          </Select></label>
          <div className="role-list">
            {["+clear 10", "+clear 50", "+clear 100"].map((command) =>
              <Button key={command} type="button" variant="outline"
                onClick={() => setContent(command)}>{command}</Button>)}
          </div>
          <small className="muted">Comandos rápidos da Aurora/Loritta: escolhe, revisa e publica no canal. Se ela ignorar mensagens de bot, o comando não executa.</small>
          <label>Mensagem<textarea className="field" rows={5} maxLength={2000} required={!showEmbed} value={content} onChange={(event) => setContent(event.target.value)} placeholder="Digite sua mensagem" /></label>
          <small className="muted counter">{content.length}/2000</small>
          <label className="check"><input type="checkbox" checked={showEmbed} disabled={!destination?.embed} onChange={(event) => setEmbedEnabled(event.target.checked)} /> Incluir embed</label>
          {showEmbed && <div className="embed-editor">
            <label>Título<Input maxLength={256} value={embed.title} onChange={(event) => setEmbed({ ...embed, title: event.target.value })} /></label>
            <label>Descrição<textarea className="field" rows={4} maxLength={4096} value={embed.description} onChange={(event) => setEmbed({ ...embed, description: event.target.value })} /></label>
            <label>Cor<Input type="color" value={embed.color} onChange={(event) => setEmbed({ ...embed, color: event.target.value })} /></label>
            <label>Imagem (URL HTTPS)<Input type="url" maxLength={2048} value={embed.image} onChange={(event) => setEmbed({ ...embed, image: event.target.value })} /></label>
            <label>Rodapé<Input maxLength={2048} value={embed.footer} onChange={(event) => setEmbed({ ...embed, footer: event.target.value })} /></label>
            {embed.fields.map((field, index) => <div className="embed-field" key={index}>
              <label>Nome do campo<Input required maxLength={256} value={field.name} onChange={(event) => editField(index, { name: event.target.value })} /></label>
              <label>Valor<textarea className="field" required maxLength={1024} value={field.value} onChange={(event) => editField(index, { value: event.target.value })} /></label>
              <div className="stat-row"><label className="check"><input type="checkbox" checked={field.inline} onChange={(event) => editField(index, { inline: event.target.checked })} /> Em linha</label>
                <Button type="button" variant="ghost" aria-label="Remover campo" onClick={() => setEmbed({ ...embed, fields: embed.fields.filter((_, position) => position !== index) })}><Trash2 size={16} /></Button></div>
            </div>)}
            <Button type="button" variant="outline" disabled={embed.fields.length >= 25} onClick={() => setEmbed({ ...embed, fields: [...embed.fields, { name: "", value: "", inline: false }] })}><Plus size={16} /> Adicionar campo</Button>
          </div>}
          <Button type="submit" disabled={busy || !destination || (!content.trim() && !showEmbed)}><Send size={16} /> Revisar envio</Button>
        </form>
      </Card>
      <Card><div className="card-head"><h2>Pré-visualização</h2>{destination && <Badge><Hash size={14} /> {destination.name}</Badge>}</div>
        <div className="preview">
          <div className="preview-avatar"><Bot size={20} /></div>
          <div className="preview-content"><div className="flex items-center gap-2"><b>Aegis</b><Badge>APP</Badge></div>
            {content && <p>{content}</p>}
            {!content && !showEmbed && <p className="muted">Sua mensagem aparece aqui.</p>}
            {showEmbed && <div className="preview-embed" style={{ borderLeftColor: embed.color }}>
              {embed.title && <b>{embed.title}</b>}{embed.description && <p>{embed.description}</p>}
              <div className="preview-fields">{embed.fields.filter((field) => field.name || field.value).map((field, index) => <div key={index} className={field.inline ? "" : "full"}><b>{field.name}</b><p>{field.value}</p></div>)}</div>
              {embed.image && (/^https:\/\//i.test(embed.image) && previewImage === embed.image
                ? <img className="embed-image" src={previewImage} alt="Imagem do embed" referrerPolicy="no-referrer" onError={() => setPreviewImage("")} />
                : <Button variant="outline" disabled={!/^https:\/\//i.test(embed.image)} onClick={() => setPreviewImage(embed.image)}><Image size={16} /> Carregar imagem</Button>)}
              {embed.footer && <small>{embed.footer}</small>}
            </div>}
          </div>
        </div>
      </Card>
    </div>}
    {error && <div className="notice error" role="alert">{error}</div>}
    {sent && <div className="notice success" role="status">{sent}</div>}
    <ServerInvite guild={guild} />
    <DirectMessage />
    {channels.length > 0 && <ChannelViewer guildId={guild.id} channels={channels} />}
    {query.data && <Card><div className="card-head"><h2>Histórico de publicações</h2></div>
      {!query.data.rows.length ? <State empty="Nenhuma publicação nesses canais." /> : <div className="table-wrap"><table><thead><tr><th>Canal</th><th>Operador</th><th>Data e horário</th><th>Estado</th></tr></thead><tbody>
        {query.data.rows.map((row, index) => <tr key={index}><td>#{row.channel_name}</td><td>{row.actor_name}<small>{row.actor_id}</small></td><td className="nowrap">{stamp(row.at)}</td><td>
          <div className="flex items-center gap-2"><Badge className={row.state === "sent" ? "success" : ""}>{statuses[row.state]}</Badge>
            {row.message_id && <a href={`https://discord.com/channels/${guild.id}/${row.channel_id}/${row.message_id}`} target="_blank" rel="noreferrer" aria-label="Abrir publicação no Discord"><ArrowUpRight size={16} /></a>}</div>
        </td></tr>)}
      </tbody></table></div>}
      <Pager data={query.data} update={setPage} />
    </Card>}
    <dialog ref={confirm} className="confirm" aria-labelledby="confirm-title" onCancel={(event) => { if (busy) event.preventDefault(); }}>
      <h2 id="confirm-title">Confirmar publicação</h2><p>O Aegis vai publicar em <b>#{destination?.name}</b>, no servidor <b>{guild.name}</b>.</p>
      <div className="dialog-actions"><Button variant="outline" disabled={busy} onClick={() => confirm.current?.close()}>Voltar</Button>
        <Button disabled={busy} onClick={publish}><Send size={16} />{busy ? "Publicando…" : "Publicar agora"}</Button></div>
    </dialog>
  </>;
}
