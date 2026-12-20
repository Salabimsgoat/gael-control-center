import { NextResponse } from "next/server";
import { appUrl } from "./config";

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function originCheck(request: Request) {
  const expected = appUrl();
  const origin = request.headers.get("origin");
  if (origin && origin !== "null") {
    if (origin !== expected.origin) throw new HttpError(403, "Origem da requisição inválida.");
    return;
  }
  // Alguns navegadores omitem o Origin (ou enviam "null") num POST de
  // formulário da própria origem. Nesse caso, só aceita se o navegador
  // declarar a requisição como same-origin e o host conferir com APP_URL;
  // um formulário cross-site declara "cross-site" e continua bloqueado.
  const fetchSite = request.headers.get("sec-fetch-site");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (fetchSite === "same-origin" && host === expected.host) return;
  throw new HttpError(403, "Origem da requisição inválida.");
}

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export async function readJson(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") throw new HttpError(415, "Formato inválido.");
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "Corpo ausente.");
  const decoder = new TextDecoder();
  let data = "";
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 32768) {
        await reader.cancel();
        throw new HttpError(413, "Corpo muito grande.");
      }
      data += decoder.decode(value, { stream: true });
    }
    return JSON.parse(data + decoder.decode()) as unknown;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "JSON inválido.");
  }
}
