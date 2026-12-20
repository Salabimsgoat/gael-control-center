import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { appUrl, oauthReady, operatorIds, snowflake } from "./config";
import { db, log, rate, transaction, type Operator } from "./db";
import { HttpError } from "./http";

const lifetime = 8 * 60 * 60;
const stateLifetime = 600;
const random = () => randomBytes(32).toString("base64url");
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const validSecret = (value: string) => /^[\w-]{43}$/.test(value);
const cookieName = (suffix: string) => (appUrl().protocol === "https:" ? "__Host-aegis-" : "aegis-") + suffix;
const cookieOptions = () => ({ path: "/", httpOnly: true, sameSite: "lax" as const, secure: appUrl().protocol === "https:" });
const redirectUri = () => new URL("/api/oauth/callback", appUrl()).href;
const redirect = (path: string) => {
  const response = NextResponse.redirect(new URL(path, appUrl()), 303);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
};

export async function session() {
  const token = (await cookies()).get(cookieName("session"))?.value;
  if (!token || !validSecret(token)) return null;
  const digest = hash(token);
  const actor = db().prepare("SELECT user_id AS id,name,avatar FROM sessions WHERE hash = ? AND expires > ?").get(digest, Date.now()) as Operator | undefined;
  return actor && operatorIds().includes(actor.id) ? { actor: { ...actor }, digest } : null;
}

export function startLogin() {
  if (!oauthReady()) return redirect("/?error=config");
  if (!rate("oauth:start", 120)) return redirect("/?error=rate");
  const state = random();
  const verifier = random();
  db().prepare("DELETE FROM oauth_states WHERE expires <= ?").run(Date.now());
  db().prepare("INSERT INTO oauth_states VALUES (?,?)").run(hash(state), Date.now() + stateLifetime * 1000);
  const target = new URL("https://discord.com/oauth2/authorize");
  target.search = new URLSearchParams({
    client_id: process.env.DISCORD_CLIENT_ID!, redirect_uri: redirectUri(),
    response_type: "code", scope: "identify", state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
  }).toString();
  const response = redirect(target.href);
  response.cookies.set(cookieName("state"), state + "." + verifier, { ...cookieOptions(), maxAge: stateLifetime });
  return response;
}

const identity = z.object({
  id: snowflake, username: z.string().min(1).max(100),
  global_name: z.string().max(100).nullish(),
  avatar: z.string().regex(/^(a_)?[a-fA-F0-9]{32}$/).nullable(),
});

async function discordJson(url: string, init: RequestInit) {
  const result = await fetch(url, { ...init, signal: AbortSignal.timeout(8000), cache: "no-store", redirect: "error" });
  if (!result.ok) throw new Error("OAuth indisponível.");
  return result.json() as Promise<unknown>;
}

export async function finishLogin(request: NextRequest) {
  if (!oauthReady()) return redirect("/?error=config");
  if (!rate("oauth:callback", 120)) return redirect("/?error=rate");
  const state = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  const [saved, verifier] = request.cookies.get(cookieName("state"))?.value.split(".") ?? [];
  const issuer = request.nextUrl.searchParams.get("iss");
  const failure = (reason: string, detail: string, actor?: Operator) => {
    log("auth", "login_recusado", detail, actor);
    const response = redirect("/?error=" + reason);
    response.cookies.set(cookieName("state"), "", { ...cookieOptions(), maxAge: 0 });
    return response;
  };
  if ((issuer && issuer !== "https://discord.com") || !state || !saved || !verifier ||
    !validSecret(state) || !validSecret(saved) || !validSecret(verifier) ||
    !timingSafeEqual(Buffer.from(state), Buffer.from(saved)) ||
    !db().prepare("DELETE FROM oauth_states WHERE hash = ? AND expires > ?").run(hash(state), Date.now()).changes) {
    return failure("state", "Estado de autorização inválido ou expirado.");
  }
  if (!code || code.length > 1024) return failure("cancelado", "Autorização não concluída.");
  let actor: Operator;
  try {
    const token = z.object({ access_token: z.string().min(1) }).parse(await discordJson("https://discord.com/api/v10/oauth2/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: process.env.DISCORD_CLIENT_ID!,
        ...(process.env.DISCORD_CLIENT_SECRET ? { client_secret: process.env.DISCORD_CLIENT_SECRET } : {}),
        grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri(),
      }),
    }));
    const profile = identity.parse(await discordJson("https://discord.com/api/v10/users/@me", {
      headers: { Authorization: "Bearer " + token.access_token },
    }));
    actor = { id: profile.id, name: profile.global_name || profile.username,
      avatar: profile.avatar ? `https://cdn.discordapp.com/avatars/${profile.id}/${profile.avatar}.png?size=64` : null };
  } catch {
    log("error", "oauth_indisponivel", "A troca de código ou consulta de identidade falhou.");
    return failure("discord", "Falha ao verificar a identidade no Discord.");
  }
  if (!operatorIds().includes(actor.id)) return failure("negado", "Conta fora da lista autorizada.", actor);
  const fresh = random();
  const old = request.cookies.get(cookieName("session"))?.value;
  transaction(() => {
    db().prepare("DELETE FROM sessions WHERE expires <= ? OR hash = ?").run(Date.now(), old ? hash(old) : "");
    db().prepare("INSERT INTO sessions VALUES (?,?,?,?,?)").run(hash(fresh), actor.id, actor.name, actor.avatar, Date.now() + lifetime * 1000);
    log("auth", "login_realizado", "Sessão iniciada com Discord.", actor);
  });
  const response = redirect("/painel");
  response.cookies.set(cookieName("state"), "", { ...cookieOptions(), maxAge: 0 });
  response.cookies.set(cookieName("session"), fresh, { ...cookieOptions(), maxAge: lifetime });
  return response;
}

export async function endSession() {
  const current = await session();
  if (!current) throw new HttpError(401, "Sessão expirada.");
  transaction(() => {
    db().prepare("DELETE FROM sessions WHERE hash = ?").run(current.digest);
    log("auth", "logout", "Sessão encerrada pelo operador.", current.actor);
  });
  const response = redirect("/");
  response.cookies.set(cookieName("session"), "", { ...cookieOptions(), maxAge: 0 });
  return response;
}
