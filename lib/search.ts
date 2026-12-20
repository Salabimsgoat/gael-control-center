// Busca rápida de músicas no YouTube (sem chave de API): lê a página
// de resultados e devolve os vídeos. Cache curto para responder rápido.
export type SearchResult = {
  videoId: string; title: string; duration: string;
  uploader: string; thumbnail: string; url: string;
};

const cache = new Map<string, { at: number; results: SearchResult[] }>();

function collect(node: unknown, out: SearchResult[], seen: Set<string>) {
  if (!node || typeof node !== "object") return;
  const record = node as Record<string, unknown>;
  const renderer = record.videoRenderer as Record<string, any> | undefined;
  if (renderer?.videoId && !seen.has(renderer.videoId)) {
    seen.add(renderer.videoId);
    out.push({
      videoId: renderer.videoId,
      title: renderer.title?.runs?.[0]?.text ?? "Sem título",
      duration: renderer.lengthText?.simpleText ?? "",
      uploader: renderer.ownerText?.runs?.[0]?.text ?? "",
      thumbnail: `https://i.ytimg.com/vi/${renderer.videoId}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${renderer.videoId}`,
    });
  }
  for (const value of Object.values(record)) collect(value, out, seen);
}

export async function searchMusic(query: string, offset = 0) {
  const key = query.trim().toLocaleLowerCase("pt-BR");
  if (!key) return { results: [], total: 0 };
  let entry = cache.get(key);
  if (!entry || Date.now() - entry.at > 5 * 60 * 1000) {
    const response = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      {
        headers: {
          "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
          "Accept-Language": "pt-BR,pt;q=0.9",
        },
        cache: "no-store",
      });
    if (!response.ok) return { results: [], total: 0 };
    const html = await response.text();
    const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
    const results: SearchResult[] = [];
    if (match) {
      try { collect(JSON.parse(match[1]), results, new Set()); }
      catch { /* página mudou */ }
    }
    entry = { at: Date.now(), results: results.slice(0, 20) };
    cache.set(key, entry);
  }
  const start = entry.results.length
    ? offset % entry.results.length : 0;
  const page = [...entry.results.slice(start), ...entry.results.slice(0, start)]
    .slice(0, 4);
  return { results: page, total: entry.results.length };
}
