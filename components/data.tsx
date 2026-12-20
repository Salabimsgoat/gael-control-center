"use client";
import { useEffect, useState } from "react";
import { AlertCircle, ArrowLeft, ArrowRight, Inbox, LoaderCircle } from "lucide-react";
import { Button } from "./ui/primitives";

export type Bot = { state: string; latency: number | null; uptime: number | null; name: string };
export type Server = { id: string; name: string; icon: string | null; memberCount: number; roles: number; created: number };
export type Paged<T> = { rows: T[]; page: number; pageSize: number; total: number };

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch("/api/" + path, { ...init, cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "A consulta falhou.");
  return result as T;
}

export function useData<T>(path: string | null, revision = 0, interval = 0) {
  const [result, setResult] = useState<{ path: string; revision: number; data?: T; error?: string }>();
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    function load() {
      api<T>(path!, { signal: controller.signal }).then(
        (data) => { if (!controller.signal.aborted) setResult({ path: path!, revision, data }); },
        (error: Error) => { if (!controller.signal.aborted) setResult({ path: path!, revision, error: error.message }); },
      );
    }
    load();
    const timer = interval ? setInterval(load, interval) : undefined;
    return () => { controller.abort(); if (timer) clearInterval(timer); };
  }, [path, revision, interval]);
  const current = result?.path === path && result?.revision === revision ? result : undefined;
  return { data: current?.data, error: current?.error, loading: Boolean(path && !current) };
}
export const stamp = (at: number) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(at);
export const number = (value: number) => new Intl.NumberFormat("pt-BR").format(value);

export function State({ error, loading, empty }: { error?: string; loading?: boolean; empty?: string }) {
  if (error) return <div className="empty error" role="alert"><AlertCircle size={20} />{error}</div>;
  if (loading) return <div className="empty" role="status"><LoaderCircle className="animate-spin" size={20} />Carregando…</div>;
  return empty ? <div className="empty"><Inbox size={22} />{empty}</div> : null;
}
export function Pager({ data, update }: { data: Paged<unknown>; update: (page: number) => void }) {
  const limit = Math.max(1, Math.ceil(data.total / data.pageSize));
  return <div className="pager"><span>{number(data.total)} registros · {data.page} de {limit}</span><div className="flex gap-2">
    <Button variant="outline" aria-label="Página anterior" disabled={data.page <= 1} onClick={() => update(data.page - 1)}><ArrowLeft size={16} /></Button>
    <Button variant="outline" aria-label="Próxima página" disabled={data.page >= limit} onClick={() => update(data.page + 1)}><ArrowRight size={16} /></Button>
  </div></div>;
}
