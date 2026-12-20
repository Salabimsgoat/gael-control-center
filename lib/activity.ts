import { guildConfig } from "./config";
import { HttpError } from "./http";
import { musicControl, musicState } from "./music";

const CLIENT_ID = process.env.DISCORD_CLIENT_ID?.trim()
  || "1583845846871703666";

// Troca do código da Activity por token usando PKCE (cliente público,
// sem Client Secret). O código vem do Embedded App SDK.
export async function activityToken(body: unknown) {
  const { code, codeVerifier } = body as {
    code?: string; codeVerifier?: string;
  };
  if (!code || !codeVerifier) {
    throw new HttpError(400, "Código de autorização ausente.");
  }
  const response = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      grant_type: "authorization_code",
      code,
      code_verifier: codeVerifier,
      redirect_uri: "https://127.0.0.1",
    }),
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) {
    throw new HttpError(401,
      "Não consegui autenticar na Activity. Confira se o cliente público está ativado no portal.");
  }
  return { accessToken: data.access_token as string };
}

async function activityUser(request: Request) {
  const token = request.headers.get("authorization")
    ?.replace(/^Bearer\s+/i, "");
  if (!token) throw new HttpError(401, "Entre na Activity para continuar.");
  const response = await fetch("https://discord.com/api/users/@me", {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!response.ok) throw new HttpError(401, "Sessão da Activity expirada.");
  const user = await response.json() as { id: string; username: string };
  return user;
}

async function requireMember(userId: string, guildId: string) {
  if (!guildConfig().some((g) => g.id === guildId)) {
    throw new HttpError(400, "Servidor inválido.");
  }
  const botToken = process.env.DISCORD_BOT_TOKEN?.trim();
  if (!botToken) throw new HttpError(503, "Token do bot não configurado.");
  const response = await fetch(
    `https://discord.com/api/v10/guilds/${guildId}/members/${userId}`,
    { headers: { Authorization: `Bot ${botToken}` }, cache: "no-store" });
  if (!response.ok) {
    throw new HttpError(403, "Você não é membro deste servidor.");
  }
}

export async function activityMusicState(request: Request) {
  const user = await activityUser(request);
  const state = await musicState();
  return { ...state, user };
}

export async function activityMusicControl(request: Request, body: unknown) {
  const user = await activityUser(request);
  const input = body as { guildId?: string };
  if (!input.guildId) throw new HttpError(400, "Servidor ausente.");
  await requireMember(user.id, input.guildId);
  return musicControl(user.id, body);
}
