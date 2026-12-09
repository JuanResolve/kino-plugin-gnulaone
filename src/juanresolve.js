// JuanResolve integration (Perfil B): fuentes propias primero, JuanResolve como respaldo por titulo.
// No descarga el catalogo completo: consulta fuentes on-demand por TMDB.
const ORIGIN = "https://juanresolve.juandiscordrpc.workers.dev";

export function getToken() {
  try { return String((globalThis.kino && kino.storage && kino.storage.get("jr.token")) || "").trim(); }
  catch (_) { return ""; }
}

async function call(token, path) {
  const r = await kino.fetch(ORIGIN + path, { headers: { Authorization: "Bearer " + token } });
  const text = typeof r.text === "function" ? await r.text() : "";
  let data = null;
  try { data = JSON.parse(text); } catch (_) { data = null; }
  return { status: r.status, data, text };
}

export async function verify(token) { return call(token, "/v1/auth/verify"); }
export async function sources(token, tmdb) { return call(token, "/v1/catalog/sources?tmdb=" + encodeURIComponent(String(tmdb))); }
