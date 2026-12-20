import { notFound, redirect } from "next/navigation";
import { session } from "@/lib/auth";
import { Shell } from "@/components/shell";
import { Dashboard } from "@/components/dashboard";

const pages = new Set(["", "servidores", "membros", "mensagens", "call", "rankings", "musica", "logs", "autenticacao", "historico", "integracoes", "configuracoes", "conta"]);
export const dynamic = "force-dynamic";

export default async function Panel({ params }: { params: Promise<{ page?: string[] }> }) {
  const user = await session();
  if (!user) redirect("/");
  const path = (await params).page ?? [];
  const page = path[0] ?? "";
  if (path.length > 1 || !pages.has(page)) notFound();
  return <Shell operator={user.actor} page={page}><Dashboard key={page} page={page} operator={user.actor} /></Shell>;
}
