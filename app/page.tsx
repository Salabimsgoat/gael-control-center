import { ArrowRight, Fingerprint, ShieldCheck, ShieldHalf, Waypoints } from "lucide-react";
import { redirect } from "next/navigation";
import { session } from "@/lib/auth";
import { oauthReady } from "@/lib/config";
import { Button } from "@/components/ui/primitives";
import { GaelHubMusic } from "@/components/hub";

export const dynamic = "force-dynamic";

const errors: Record<string, string> = {
  config: "Configure o OAuth2 e a lista de operadores para iniciar.",
  state: "A autorização expirou. Inicie um novo login.",
  cancelado: "A autorização foi cancelada.",
  discord: "Não foi possível validar sua conta. Tente novamente.",
  negado: "Esta conta não está autorizada a entrar no painel.",
  rate: "Limite de tentativas atingido. Aguarde um minuto.",
};

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string; frame_id?: string }> }) {
  const params = await searchParams;
  // Dentro da Activity do Discord, a raiz é o Gael Hub Music.
  if (params.frame_id) return <GaelHubMusic />;
  if (await session()) redirect("/painel");
  const error = params.error;
  const ready = oauthReady();
  return <main className="login">
    <section className="login-main">
      <div className="brand"><span className="brand-icon"><ShieldHalf size={22} /></span><span>Gael Control Center<small>Integração Aegis</small></span></div>
      <div className="login-content">
        <div className="eyebrow"><span /> ACESSO OPERACIONAL</div>
        <h1>Entre no painel</h1>
        <p>Conecte sua conta do Discord para gerenciar seus servidores e consultar a atividade do painel.</p>
        <form action="/api/oauth/start" method="post">
          <Button disabled={!ready} className="login-button"><Fingerprint size={19} /> Entrar com Discord <ArrowRight size={17} className="ml-auto" /></Button>
        </form>
        {error && errors[error] ? <div role="alert" className="notice error">{errors[error]}</div>
          : !ready ? <div role="status" className="notice">Aguardando a configuração do login pelo Discord.</div> : null}
        <small className="privilege"><ShieldCheck size={15} /> Acesso exclusivo para operadores autorizados</small>
      </div>
      <small className="login-footer">GAEL CONTROL CENTER</small>
    </section>
    <aside className="login-art" aria-hidden="true">
      <div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit orbit-three" />
      <div className="art-center"><ShieldHalf strokeWidth={1.1} /></div>
      <div className="art-caption"><Waypoints size={17} /> AEGIS</div>
    </aside>
  </main>;
}
