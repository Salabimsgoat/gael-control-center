"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Activity, ChevronsLeft, ChevronsRight, CircleUserRound, Headphones, History, LayoutDashboard, LogIn, LogOut, Menu, MessageSquareText, Music2, Plug, Server, Settings, ShieldHalf, Trophy, Users, X } from "lucide-react";
import { Button } from "./ui/primitives";
import type { Operator } from "@/lib/db";

const groups = [
  { name: "Workspace", items: [
    ["", "Visão geral", LayoutDashboard], ["servidores", "Servidores", Server], ["membros", "Membros", Users],
    ["mensagens", "Mensagens", MessageSquareText], ["call", "Call", Headphones], ["rankings", "Rankings", Trophy], ["musica", "Música", Music2],
  ] },
  { name: "Monitoramento", items: [
    ["logs", "Logs do sistema", Activity], ["autenticacao", "Logs de autenticação", LogIn],
    ["historico", "Histórico administrativo", History],
  ] },
  { name: "Sistema", items: [
    ["integracoes", "Integrações", Plug], ["configuracoes", "Configurações", Settings], ["conta", "Minha conta", CircleUserRound],
  ] },
] as const;

export const pageNames = Object.fromEntries(groups.flatMap((group) => group.items.map(([slug, label]) => [slug, label])));

export function Avatar({ image, name, size = 36 }: { image?: string | null; name: string; size?: number }) {
  return <span className="avatar" style={{ width: size, height: size }}>
    {image ? <img src={image} alt="" loading="lazy" /> : name.trim().slice(0, 2).toUpperCase()}
  </span>;
}

export function Shell({ operator, page, children }: { operator: Operator; page: string; children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    function onKey(event: KeyboardEvent) { if (event.key === "Escape") setMobile(false); }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return <div className={`workspace ${collapsed ? "collapsed" : ""} ${mobile ? "menu-open" : ""}`}>
    {mobile && <button aria-label="Fechar menu" className="scrim" onClick={() => setMobile(false)} />}
    <aside className="sidebar" id="navigation">
      <Link className="brand" href="/painel" onClick={() => setMobile(false)} title="Gael Control Center">
        <span className="brand-icon"><ShieldHalf size={21} /></span><span className="nav-text">Gael Control Center<small>Integração Aegis</small></span>
      </Link>
      <nav aria-label="Navegação principal">
        {groups.map(({ name, items }) => <div className="nav-group" key={name}>
          <p className="nav-text">{name}</p>
          {items.map(([slug, label, Icon]) => <Link key={slug} href={slug ? "/painel/" + slug : "/painel"}
            className={page === slug ? "nav-link active" : "nav-link"} aria-current={page === slug ? "page" : undefined}
            aria-label={label} title={label} onClick={() => setMobile(false)}>
            <Icon size={17} strokeWidth={1.8} /> <span className="nav-text">{label}</span>
          </Link>)}
        </div>)}
      </nav>
      <div className="sidebar-bottom">
        <Link href="/painel/conta" className="operator-link" title="Minha conta">
          <Avatar image={operator.avatar} name={operator.name} size={32} />
          <span className="nav-text">{operator.name}<small>Operador autorizado</small></span>
        </Link>
        <form action="/api/logout" method="post">
          <Button variant="ghost" aria-label="Sair" title="Sair"><LogOut size={16} /></Button>
        </form>
      </div>
    </aside>
    <div className="workspace-main">
      <header className="topbar">
        <Button variant="ghost" className="desktop-toggle" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Expandir menu" : "Recolher menu"} aria-controls="navigation" aria-expanded={!collapsed}>
          {collapsed ? <ChevronsRight size={19} /> : <ChevronsLeft size={19} />}
        </Button>
        <Button variant="ghost" className="mobile-toggle" onClick={() => setMobile(!mobile)} aria-label="Menu" aria-controls="navigation" aria-expanded={mobile}>
          {mobile ? <X size={19} /> : <Menu size={19} />}
        </Button>
        <span className="top-divider" /><span className="breadcrumb">{pageNames[page]}</span>
        <Link href="/painel/conta" className="top-user" aria-label="Minha conta"><Avatar image={operator.avatar} name={operator.name} size={30} /></Link>
      </header>
      <main className="content" id="content">{children}</main>
    </div>
  </div>;
}
