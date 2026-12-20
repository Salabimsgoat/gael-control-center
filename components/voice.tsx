"use client";
import { useState } from "react";
import { Headphones } from "lucide-react";
import { Badge, Button, Card, Select } from "./ui/primitives";
import { api, State, useData } from "./data";
import { Avatar } from "./shell";

type VoiceMember = {
  id: string; name: string; username: string; avatar: string | null;
  bot: boolean; muted: boolean; deafened: boolean;
  streaming: boolean; camera: boolean;
};
type VoiceChannel = {
  id: string; name: string; limit: number; members: VoiceMember[];
};
type VoiceData = {
  guild: { id: string; name: string };
  total: number;
  channels: VoiceChannel[];
};

// Aba Call: quantas pessoas em cada canal de voz, mover quem está
// em call para outro canal ou desconectar, pelo painel.
const AEGIS_ID = "1581206904603156542";
const MOVABLE_IN_AEGIS = ["1524775374809202819", "1509917907822317702"];

export function VoicePanel({ guild }: { guild: string }) {
  const isAegis = guild === AEGIS_ID;
  const [revision, refresh] = useState(0);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const query = useData<VoiceData>(`voice?guild=${guild}`, revision, 10000);
  const data = query.data;

  async function invite(userId: string, name: string, channel: VoiceChannel) {
    if (busy) return;
    setBusy(userId + channel.id); setNotice("");
    try {
      await api("voice-invite", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guildId: guild, userId, channelId: channel.id }),
      });
      setNotice(`✅ Convite da call ${channel.name} enviado no PV de ${name}.`);
    } catch (error) {
      setNotice(`⚠️ ${(error as Error).message}`);
    } finally { setBusy(""); }
  }

  async function move(member: VoiceMember, channelId: string | null, label: string) {
    if (busy) return;
    if (!channelId && !window.confirm(`Desconectar ${member.name} da call?`)) return;
    setBusy(member.id); setNotice("");
    try {
      await api("voice-move", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guildId: guild, userId: member.id, channelId }),
      });
      setNotice(`✅ ${member.name} ${label}.`);
      refresh((value) => value + 1);
    } catch (error) {
      setNotice(`⚠️ ${(error as Error).message}`);
    } finally { setBusy(""); }
  }

  return <Card>
    <div className="card-head">
      <div><h2><Headphones size={18} /> Call agora</h2>
        <p>{data
          ? `${data.total} ${data.total === 1 ? "pessoa" : "pessoas"} em call no ${data.guild.name}. Atualiza sozinho.`
          : "Quem está em cada canal de voz."}
        {isAegis && " No Aegis, só salabim e mimas podem ser movidos pelo painel; o resto, só pelo Ꝭĝatum."}</p></div>
      <Button variant="outline" onClick={() => refresh((value) => value + 1)}>
        Atualizar</Button>
    </div>
    {notice && <p className="muted">{notice}</p>}
    <State {...query} empty={data && !data.channels.length
      ? "Nenhum canal de voz neste servidor." : undefined} />
    <div className="stack">
      {(data?.channels ?? []).map((channel) => <div key={channel.id}>
        <div className="stat-row">
          <span>🔊 {channel.name}</span>
          <Badge>{channel.members.length}
            {channel.limit ? `/${channel.limit}` : ""}</Badge>
        </div>
        {isAegis && <div className="role-list">
          <Button variant="outline"
            disabled={busy === "1524775374809202819" + channel.id}
            onClick={() => invite("1524775374809202819", "salabim", channel)}>
            🎧 Chamar salabim pra cá</Button>
          <Button variant="outline"
            disabled={busy === "1509917907822317702" + channel.id}
            onClick={() => invite("1509917907822317702", "mimas", channel)}>
            🎧 Chamar mimas pra cá</Button>
        </div>}
        {channel.members.map((member) => <div className="stat-row" key={member.id}>
          <span className="person">
            <Avatar image={member.avatar} name={member.name} size={30} />
            <span>{member.name}
              {member.bot && <Badge className="ml-2">Bot</Badge>}
              <small>@{member.username}
                {member.muted ? " • 🔇 mutado" : ""}
                {member.deafened ? " • 🔕 surdo" : ""}
                {member.streaming ? " • 📺 transmitindo" : ""}
                {member.camera ? " • 📷 câmera" : ""}</small>
            </span>
          </span>
          {(!isAegis || MOVABLE_IN_AEGIS.includes(member.id))
          && <span className="role-list">
            <Select aria-label={`Mover ${member.name}`} value=""
              disabled={busy === member.id}
              onChange={(event) => {
                const target = data?.channels.find(
                  (item) => item.id === event.target.value);
                if (target) move(member, target.id, `movido para ${target.name}`);
              }}>
              <option value="">Mover para…</option>
              {(data?.channels ?? [])
                .filter((item) => item.id !== channel.id)
                .map((item) => <option key={item.id} value={item.id}>
                  {item.name}</option>)}
            </Select>
            <Button variant="outline" disabled={busy === member.id}
              onClick={() => move(member, null, "desconectado")}>
              Desconectar</Button>
          </span>}
        </div>)}
      </div>)}
    </div>
  </Card>;
}
