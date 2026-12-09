// Plugin principal de GnulaONE para Kino (v8.1.0)
import { makeBrowse } from "./browse/index.js";
import {
  BASE_URL,
  fetchHtml,
  fetchJson,
  cleanId,
  parseCards,
  parseHeroSlides,
  gnrdUnpack,
  getPlayerPayload,
  resolveVidara,
  resolveSavefiles
} from "./gnula.js";
import { getToken, sources as jrSources, verify as jrVerify } from "./juanresolve.js";

let browseApp = null;
function getBrowseApp() {
  if (!browseApp) {
    browseApp = makeBrowse({
      kino: typeof kino !== "undefined" ? kino : null,
      loadTab: async (tab) => {
        if (tab === "inicio") {
          const rows = await home();
          return { rows };
        }
        if (tab === "peliculas") {
          const res = await browse("peliculas", "1");
          return {
            rows: [
              { id: "peliculas", title: "Películas en HD", ref: "peliculas", items: res.items }
            ]
          };
        }
        if (tab === "series") {
          const res = await browse("series", "1");
          return {
            rows: [
              { id: "series", title: "Series de TV", ref: "series", items: res.items }
            ]
          };
        }
        if (tab === "anime") {
          const res = await browse("anime", "1");
          return {
            rows: [
              { id: "anime", title: "Anime en HD", ref: "anime", items: res.items }
            ]
          };
        }
        return { rows: [] };
      },
      searchTitles: async (q) => {
        const res = await search({ q });
        return Array.isArray(res) ? res : res.items || [];
      }
    });
  }
  return browseApp;
}

export async function search(query) {
  const q = typeof query === "string" ? query : (query && query.q) || "";
  const queryType = typeof query === "object" && query ? query.type : null;
  const cleanQ = q.trim();
  if (!cleanQ) return { items: [] };

  const jsonUrl = `${BASE_URL}/wp-json/gnrd/v1/search?q=${encodeURIComponent(cleanQ)}`;
  const htmlUrl = `${BASE_URL}/?s=${encodeURIComponent(cleanQ)}`;

  const [jsonRes, htmlRes] = await Promise.allSettled([
    fetchJson(jsonUrl),
    fetchHtml(htmlUrl)
  ]);

  const typeMap = new Map();
  const jsonResults =
    jsonRes.status === "fulfilled" && jsonRes.value && Array.isArray(jsonRes.value.results)
      ? jsonRes.value.results
      : [];

  for (const r of jsonResults) {
    if (r.url && r.type) {
      typeMap.set(r.url, r.type);
      const m = r.url.match(/\/ver\/([^\/]+)/);
      if (m) typeMap.set(m[1], r.type);
    }
  }

  const defaultKind = queryType === "series" ? "series" : "movie";
  let items = [];

  if (htmlRes.status === "fulfilled" && htmlRes.value) {
    items = parseCards(htmlRes.value, defaultKind, typeMap);
  }

  if (items.length === 0 && jsonResults.length > 0) {
    items = jsonResults.map((r) => {
      const slugMatch = r.url.match(/\/ver\/([^\/]+)/);
      const rawSlug = slugMatch ? slugMatch[1] : r.url.replace(/^https?:\/\/[^\/]+\//, "");
      const isSeries = /serie|anime/i.test(r.type || "") || queryType === "series";
      return {
        id: cleanId(rawSlug),
        ref: r.url,
        title: r.title,
        kind: isSeries ? "series" : "movie",
        poster: r.img || "",
        backdrop: "",
        year: r.year ? String(r.year) : undefined,
        badges: r.type ? [r.type] : []
      };
    });
  } else if (items.length > 0 && jsonResults.length > 0) {
    const existingRefs = new Set(items.map((i) => i.ref));
    for (const r of jsonResults) {
      if (!existingRefs.has(r.url)) {
        const slugMatch = r.url.match(/\/ver\/([^\/]+)/);
        const rawSlug = slugMatch ? slugMatch[1] : r.url.replace(/^https?:\/\/[^\/]+\//, "");
        const isSeries = /serie|anime/i.test(r.type || "") || queryType === "series";
        items.push({
          id: cleanId(rawSlug),
          ref: r.url,
          title: r.title,
          kind: isSeries ? "series" : "movie",
          poster: r.img || "",
          backdrop: "",
          year: r.year ? String(r.year) : undefined,
          badges: r.type ? [r.type] : []
        });
      }
    }
  }

  return { items };
}

export async function home() {
  const homeHtml = await fetchHtml(BASE_URL + "/");
  const heroSlides = parseHeroSlides(homeHtml);

  const [moviesHtml, seriesHtml, animeHtml, terrorHtml, accionHtml] = await Promise.all([
    fetchHtml(`${BASE_URL}/ver/peliculas/`),
    fetchHtml(`${BASE_URL}/ver/series/`),
    fetchHtml(`${BASE_URL}/ver/anime/`),
    fetchHtml(`${BASE_URL}/genres/terror/`),
    fetchHtml(`${BASE_URL}/genres/accion/`)
  ]);

  const movieItems = parseCards(moviesHtml, "movie");
  const seriesItems = parseCards(seriesHtml, "series");
  const animeItems = parseCards(animeHtml, "series");
  const terrorItems = parseCards(terrorHtml, "movie");
  const accionItems = parseCards(accionHtml, "movie");

  const rows = [];
  if (heroSlides && heroSlides.length > 0) {
    rows.push({
      id: "featured",
      title: "Destacados GnulaONE",
      ref: "destacados",
      items: heroSlides
    });
  }
  rows.push({
    id: "movies",
    title: "Películas Recientes",
    ref: "peliculas",
    items: movieItems
  });
  rows.push({
    id: "series",
    title: "Series Recientes",
    ref: "series",
    items: seriesItems
  });
  rows.push({
    id: "anime",
    title: "Anime Reciente",
    ref: "anime",
    items: animeItems
  });
  if (terrorItems.length > 0) {
    rows.push({
      id: "terror",
      title: "Terror · Top Semanal",
      ref: "genres/terror",
      items: terrorItems
    });
  }
  if (accionItems.length > 0) {
    rows.push({
      id: "accion",
      title: "Acción · Top Semanal",
      ref: "genres/accion",
      items: accionItems
    });
  }
  return rows;
}

export async function browse(ref, cursor) {
  const page = parseInt(cursor || "1", 10);
  let url = "";
  let defaultKind = "movie";

  if (ref === "peliculas") {
    url = `${BASE_URL}/ver/peliculas/?page=${page}`;
    defaultKind = "movie";
  } else if (ref === "series") {
    url = `${BASE_URL}/ver/series/?page=${page}`;
    defaultKind = "series";
  } else if (ref === "anime") {
    url = `${BASE_URL}/ver/anime/?page=${page}`;
    defaultKind = "series";
  } else if (ref.startsWith("genres/") || ref.startsWith("generos/")) {
    const slug = ref.replace(/^(genres|generos)\//, "").replace(/\/$/, "");
    url = `${BASE_URL}/genres/${slug}/?page=${page}`;
    defaultKind = "movie";
  } else if (ref.startsWith("http")) {
    url = ref.includes("?") ? `${ref}&page=${page}` : `${ref}?page=${page}`;
  } else {
    url = `${BASE_URL}/genres/${ref}/?page=${page}`;
  }

  const html = await fetchHtml(url);
  const items = parseCards(html, defaultKind);
  const hasNext = html.includes(`page=${page + 1}`) || items.length >= 40;
  return {
    items,
    next: hasNext ? String(page + 1) : null
  };
}

export async function episodes(ref) {
  const cleanUrl = ref.split("?")[0];
  const html = await fetchHtml(cleanUrl);
  const seriesTitle = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || "").replace(/<[^>]+>/g, "").trim() || "GnulaONE Series";

  const cardRegex = /<a[^>]*class="[^"]*gnrd-epc[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  const episodes = [];
  let match;

  while ((match = cardRegex.exec(html)) !== null) {
    const fullTag = match[0];
    const innerHtml = match[1];

    const hrefMatch = fullTag.match(/href="([^"]+)"/);
    const sMatch = fullTag.match(/data-s="([^"]+)"/);
    const eMatch = fullTag.match(/data-e="([^"]+)"/);
    const idMatch = fullTag.match(/data-id="([^"]+)"/);
    const tMatch = fullTag.match(/data-t="([^"]+)"/);

    if (!hrefMatch) continue;

    const href = hrefMatch[1];
    const sNum = sMatch ? parseInt(sMatch[1], 10) : 1;
    const eNum = eMatch ? parseInt(eMatch[1], 10) : 1;
    const pid = idMatch ? idMatch[1] : "";
    const tok = tMatch ? tMatch[1] : "";

    const titleMatch = innerHtml.match(/class="[^"]*gnrd-epc-title[^"]*"[^>]*>([\s\S]*?)<\//i);
    const title = titleMatch ? titleMatch[1].replace(/<[^>]+>/g, "").trim() : `Episodio ${eNum}`;

    const imgMatch = innerHtml.match(/background-image:\s*url\(["']?([^"')]+)["']?\)/i);
    const still = imgMatch ? imgMatch[1] : "";

    const epRef = pid && tok ? `${href}?id=${pid}&t=${tok}` : href;

    episodes.push({
      season: sNum,
      number: eNum,
      ref: epRef,
      title,
      still
    });
  }

  episodes.sort((a, b) => a.season - b.season || a.number - b.number);

  return {
    series: { title: seriesTitle },
    episodes
  };
}

async function resolveSingleServer(src, referer) {
  // 1. Primary: Kino Resolver via kino.plugins.call
  try {
    if (typeof kino !== "undefined" && kino.plugins && typeof kino.plugins.call === "function") {
      const res = await kino.plugins.call("resolver", "resolve", { url: src, referer });
      if (res && Array.isArray(res.streams) && res.streams.length > 0) {
        const stream = res.streams[0];
        const headers = {};
        if (stream.referer) headers.Referer = stream.referer;
        if (Array.isArray(stream.headers)) {
          for (const h of stream.headers) {
            if (h && h.name) headers[h.name] = String(h.value);
          }
        }
        return {
          url: stream.url,
          mime: stream.kind === "hls" ? "application/x-mpegURL" : (stream.kind === "mp4" ? "video/mp4" : "application/x-mpegURL"),
          headers: Object.keys(headers).length > 0 ? headers : undefined,
          serverName: stream.server
        };
      }
    }
  } catch (_) {
    // If provider is missing or fails, continue to fallback
  }

  // 2. Fallback: Native extractors for Vidara and Savefiles
  if (src.includes("vidara")) {
    const res = await resolveVidara(src);
    if (res) return { ...res, serverName: "Vidara" };
  } else if (src.includes("savefiles")) {
    const res = await resolveSavefiles(src);
    if (res) return { ...res, serverName: "Savefiles" };
  }

  // 3. Fallback: Browser capture if available in Kino app
  if (typeof kino !== "undefined" && kino.browser && typeof kino.browser.capture === "function") {
    try {
      const page = await kino.browser.capture(src, {
        timeoutMs: 15000,
        match: "\\.m3u8|\\.mp4",
        headers: { Referer: referer }
      });
      const best = (page?.media || []).find((m) => /m3u8/i.test(m.url)) || page?.media?.[0];
      if (best && best.url) {
        return {
          url: best.url,
          mime: best.mime || (best.url.includes(".mp4") ? "video/mp4" : "application/x-mpegURL"),
          headers: best.headers || { Referer: src },
          serverName: "Web Player"
        };
      }
    } catch (_) {}
  }

  return null;
}

async function jrFallback(ref) {
  const token = getToken();
  if (!token) return null;
  // Derivar TMDB del titulo de la pagina.
  let title = "";
  let year = 0;
  try {
    const html = await fetchHtml(String(ref).split("?")[0]);
    const m = html && html.match(/<title>([^<]+)<\/title>/i);
    if (m) {
      const t = m[1].replace(/\|.*$/, "").trim();
      const ym = t.match(/\((\d{4})\)/);
      if (ym) year = parseInt(ym[1], 10);
      title = t.replace(/\(\d{4}\)/, "").trim();
    }
  } catch (_) {}
  let tmdb = 0;
  if (title && typeof kino !== "undefined" && kino.meta && typeof kino.meta === "function") {
    try {
      const res = await kino.meta({ type: "movie", title, ...(year > 1900 ? { year } : {}) });
      tmdb = (res && res.ids && res.ids.tmdb) || (res && res.id) || 0;
    } catch (_) {}
    if (!tmdb) {
      try {
        const res = await kino.meta({ type: "series", title, ...(year > 1900 ? { year } : {}) });
        tmdb = (res && res.ids && res.ids.tmdb) || (res && res.id) || 0;
      } catch (_) {}
    }
  }
  if (!tmdb) return null;
  const r = await jrSources(token, tmdb);
  if (!r || r.status !== 200 || !r.data || !Array.isArray(r.data.sources)) return null;
  const srcs = r.data.sources;
  // Probar fuentes via Kino Resolver.
  for (const s of srcs) {
    const url = Array.isArray(s) ? (s[0] + s[1]) : (s && s.url);
    if (!url) continue;
    try {
      const resolved = await resolveSingleServer(url, url);
      if (resolved && resolved.url) {
        return { ...resolved, serverName: resolved.serverName || "JuanResolve" };
      }
    } catch (_) {}
  }
  return null;
}


export async function categories() {
  return [
    { id: "peliculas", ref: "peliculas", title: "Películas", titleEn: "Movies", icon: "movie" },
    { id: "series", ref: "series", title: "Series", titleEn: "Series", icon: "tv" },
    { id: "anime", ref: "anime", title: "Anime", titleEn: "Anime", icon: "animation" },
    { id: "terror", ref: "genres/terror", title: "Terror", titleEn: "Horror", icon: "psychology" },
    { id: "accion", ref: "genres/accion", title: "Acción", titleEn: "Action", icon: "flash_on" },
    { id: "comedia", ref: "genres/comedia", title: "Comedia", titleEn: "Comedy", icon: "sentiment_very_satisfied" },
    { id: "ciencia-ficcion", ref: "genres/ciencia-ficcion", title: "Ciencia Ficción", titleEn: "Sci-Fi", icon: "rocket" },
    { id: "suspenso", ref: "genres/suspenso", title: "Suspenso", titleEn: "Thriller", icon: "visibility" },
    { id: "animacion", ref: "genres/animacion", title: "Animación", titleEn: "Animation", icon: "brush" }
  ];
}

export async function section(ctx) {
  const tab = ctx && typeof ctx === "object" ? ctx.tab : undefined;
  const tabs = [
    { id: "inicio", label: "Inicio", labelEn: "Home" },
    { id: "peliculas", label: "Películas", labelEn: "Movies" },
    { id: "series", label: "Series", labelEn: "Series" },
    { id: "anime", label: "Anime", labelEn: "Anime" }
  ];
  const chosen = tabs.some((x) => x.id === tab) ? tab : tabs[0].id;
  const page = await getBrowseApp().loadTab(chosen);
  return {
    tabs,
    tab: chosen,
    rows: page ? page.rows : []
  };
}

let jrActivated = false;
let jrActivateError = false;

function activationView() {
  const children = [
    { type: "Text", key: "jrName", text: "JuanResolve", textEn: "JuanResolve", style: "h3" },
    { type: "Text", key: "jrPhrase", text: "Conecta Kino con JuanResolve para el catálogo y la reproducción.", textEn: "Connect Kino with JuanResolve for the catalog and playback.", style: "body" },
    { type: "Text", key: "jrNote", text: "Hostear y mantener todo funcionando cuesta tiempo y dinero, apoya al desarrollador con una donación.", textEn: "Hosting and maintaining everything costs time and money, support the developer with a donation.", style: "body" },
    { type: "ElevatedButton", key: "jrDonate", labelText: "Donar", labelTextEn: "Donate", onPressed: { go: { url: { href: "https://ko-fi.com/JuandreXter#checkoutModal" } } } },
    { type: "ElevatedButton", key: "jrActivate", labelText: "Activar", labelTextEn: "Activate", onPressed: { event: "activate" } },
  ];
  if (jrActivateError) {
    children.push({ type: "Text", key: "jrErr", text: "No encontramos tu token de JuanResolve en la bóveda.", textEn: "We could not find your JuanResolve token in the vault.", style: "body", color: "error" });
  }
  return {
    type: "Column",
    key: "jrActivateRoot",
    mainAxisAlignment: "center",
    crossAxisAlignment: "center",
    gap: 12,
    padding: 24,
    children,
  };
}

export async function screen(ctx) {
  const token = getToken();
  if (!token || !jrActivated) {
    // Si hay token válido, intentar activar automáticamente una vez.
    if (token && !jrActivated && !jrActivateError) {
      try {
        const r = await jrVerify(token);
        if (r && r.status === 200 && r.data && r.data.ok) jrActivated = true;
        else jrActivateError = true;
      } catch (_) { jrActivateError = true; }
    }
    if (!jrActivated) return activationView();
  }
  return cineScreen(ctx);
}

export async function screenEvent(ev) {
  if (ev && ev.name === "activate") {
    const token = getToken();
    const re = /^jr_[0-9a-f]{64}$/;
    if (!token || !re.test(token)) {
      jrActivateError = true;
      return { state: {} };
    }
    try {
      const r = await jrVerify(token);
      if (r && r.status === 200 && r.data && r.data.ok) {
        jrActivated = true;
        jrActivateError = false;
      } else {
        jrActivateError = true;
      }
    } catch (_) { jrActivateError = true; }
    return { state: {} };
  }
  return cineScreenEvent(ev);
}
function cineGo(it) { return { id: it.id, ref: it.ref, title: it.title, kind: it.kind || "movie" }; }
function cineItem(it) { return { id: it.id || it.ref || it.title, ref: it.ref, title: it.title || "Sin título", kind: it.kind || "movie", poster: it.poster, backdrop: it.backdrop, year: it.year, rating: it.rating, genres: it.genres }; }
function cineRows(rows) { return (Array.isArray(rows) ? rows : []).filter(r => r && Array.isArray(r.items) && r.items.length).slice(0,8).map(r => ({ id:r.id || r.ref || r.title, title:r.title || "Catálogo", ref:r.ref, items:r.items.slice(0,12).map(cineItem) })); }
function cineMeta(it) { const a=[it.kind === "series" ? "Serie" : it.kind === "anime" ? "Anime" : "Película"]; if(it.year)a.push(String(it.year)); if(it.rating)a.push("★ "+Number(it.rating).toFixed(1)); return a.join(" · "); }
function cineHero(it, n, inset) { const ch=[]; const image=it.backdrop || it.poster; if(image)ch.push({type:"Image",key:"cine-image-"+n,url:image,fit:"cover",h:480,alt:it.title,positioned:{top:0,left:0,right:0,bottom:0}}); ch.push({type:"Image",key:"cine-scrim-"+n,url:CINE_SCRIM,fit:"cover",h:320,alt:"",positioned:{left:0,right:0,bottom:0,height:320}}); ch.push({type:"Column",key:"cine-copy-"+n,gap:8,positioned:{left:16+inset.left,right:16+inset.right,bottom:12},children:[{type:"Text",key:"cine-tag-"+n,text:"DESTACADO #"+(n+1),style:"label",bold:true,color:"primary"},{type:"Text",key:"cine-title-"+n,text:it.title,style:"h1",bold:true,maxLines:2},{type:"Text",key:"cine-meta-"+n,text:cineMeta(it),style:"caption",color:"muted",maxLines:1},{type:"Row",key:"cine-actions-"+n,gap:8,children:[{type:"ElevatedButton",key:"cine-play-"+n,flex:1,icon:"play",labelText:"Ver ahora",onPressed:{ go: { play: cineGo(it) } }},{type:"TextButton",key:"cine-info-"+n,labelText:"Más info",onPressed:{go:{title:cineGo(it)}}}]}]}); return {type:"Stack",key:"cine-hero-"+n,h:480,onTap:{go:{title:cineGo(it)}},children:ch}; }
function cineTop(row) { if(!row)return null; const cells=row.items.slice(0,10).map((it,i)=>({type:"Stack",key:"cine-top-"+i,w:200,h:160,onTap:{go:{title:cineGo(it)}},children:[...(it.poster?[{type:"Image",key:"cine-poster-"+i,url:it.poster,fit:"cover",h:160,radius:"medium",alt:it.title,positioned:{left:64,top:0,width:107,height:160}}]:[]),{type:"Text",key:"cine-rank-"+i,text:String(i+1),style:"h1",bold:true,color:"primary",positioned:{left:0,bottom:0}}]})); return {type:"Column",key:"cine-top",gap:8,children:[{type:"Text",key:"cine-top-title",text:"Top 10",style:"h4",bold:true},{type:"SingleChildScrollView",key:"cine-top-scroll",direction:"horizontal",gap:8,children:cells}]}; }
function cinePill() { return {type:"Row",key:"cine-pill",h:48,gap:4,padding:{top:0,bottom:0,start:12,end:8},radius:"full",background:"surface",onTap:"cine.menu",children:[{type:"Text",key:"cine-brand",text:CINE_BRAND,style:"h5",bold:true},{type:"Icon",key:"cine-chevron",name:"expand_more"}]}; }
export async function cineScreen(ctx) { const s=(ctx&&ctx.state)||{}; const tv=ctx&&ctx.device==="tv"; const caps=(ctx&&ctx.caps)||[]; const immersive=!tv&&caps.indexOf("immersive")>=0; const ins=immersive ? (ctx.insets||{}) : {top:0,left:0,right:0}; if(s.cineView==="menu")return {type:"Scaffold",key:"cine-menu",onBack:"cine.home",appBar:{type:"AppBar",key:"cine-menu-bar",mergeWithKinoBar:true,leading:{type:"IconButton",key:"cine-back",icon:"arrow_back",labelText:"Atrás",onPressed:"cine.home"},title:"Menú"},body:{type:"Column",key:"cine-menu-list",padding:{top:16,bottom:16,start:16,end:16},gap:8,children:CINE_TABS.map(t=>({type:"Row",key:"cine-menu-"+t.value,padding:{top:12,bottom:12,start:16,end:16},radius:"medium",background:t.value===(s.cineTab||"inicio")?"primary":"surface",onTap:"cine.tab."+t.value,children:[{type:"Text",key:"cine-menu-text-"+t.value,text:t.label}]}))}}; if(s.cineView==="search"){const items=s.cineSearch||[]; return {type:"Scaffold",key:"cine-search",onBack:"cine.home",appBar:{type:"AppBar",key:"cine-search-bar",mergeWithKinoBar:true,leading:{type:"IconButton",key:"cine-search-back",icon:"arrow_back",labelText:"Atrás",onPressed:"cine.home"},title:"Buscar"},body:{type:"SingleChildScrollView",key:"cine-search-scroll",children:[{type:"Column",key:"cine-search-content",padding:{top:16,bottom:24,start:16,end:16},gap:16,children:[{type:"TextField",key:"cine-q",kind:"search",labelText:"Buscar",onSubmitted:"cine.search"},...(items.length?[{type:"titleGrid",key:"cine-results",items:items,columns:{compact:3,medium:4,expanded:6}}]:s.cineQuery?[{type:"Text",key:"cine-none",text:"Sin resultados para "+s.cineQuery,color:"muted"}]:[])]}]}}; } const rows=s.cineRows||[]; const hero=rows.length?rows[0].items.slice(0,5):[]; const rank=rows.find(r=>/popular|trend|top|tendencia/i.test(r.id+" "+r.title))||rows[1]; const body=[hero.length===1?cineHero(hero[0],0,ins):hero.length?{type:"PageView",key:"cine-pageview",h:480,autoPlayMs:7000,children:hero.map((x,i)=>cineHero(x,i,ins))}:{type:"Skeleton",key:"cine-loading",shape:"block",h:480},{type:"Button",key:"gnula-donate",variant:"secondary",labelText:"Donar",labelTextEn:"Donate",onPressed:{go:{url:{href:"https://ko-fi.com/JuandreXter#checkoutModal"}}}},{type:"Column",key:"cine-rows",gap:24,padding:{top:0,bottom:24,start:16,end:16},children:[...(cineTop(rank)?[cineTop(rank)]:[]),...rows.filter(r=>!rank||r.id!==rank.id).map(r=>({type:"titleRail",key:"cine-rail-"+r.id,title:r.title,items:r.items,ref:r.ref,size:"medium"}))]}]; if(tv)return {type:"Scaffold",key:"cine-tv",appBar:{type:"AppBar",key:"cine-tv-bar",mergeWithKinoBar:true,title:CINE_BRAND,actions:[{type:"IconButton",key:"cine-tv-search",icon:"search",labelText:"Buscar",onPressed:"cine.search.open"},{type:"IconButton",key:"cine-tv-reload",icon:"refresh",labelText:"Recargar",onPressed:"cine.reload"}]},body:{type:"SingleChildScrollView",key:"cine-tv-scroll",children:body}}; const top=(Number(ins.top)||0)+8, right=(Number(ins.right)||0)+(immersive?64:12); const out={type:"Scaffold",key:"cine-main",immersive:immersive,body:{type:"Stack",key:"cine-stack",children:[{type:"SingleChildScrollView",key:"cine-scroll",positioned:{top:0,left:0,right:0,bottom:0},children:body},{...cinePill(),positioned:{top:top,left:(Number(ins.left)||0)+12}},{type:"IconButton",key:"cine-refresh",icon:"refresh",labelText:"Recargar",onPressed:"cine.reload",positioned:{top:top,right:right+56}},{type:"IconButton",key:"cine-search-open",icon:"search",labelText:"Buscar",onPressed:"cine.search.open",positioned:{top:top,right:right}}]}}; return out; }
export async function cineScreenEvent(ev) { const s=(ev&&ev.state)||{}; const n=String((ev&&ev.name)||""); const value=ev&&ev.value!==undefined?ev.value:ev&&ev.arg; if(n==="open"||n==="cine.reload"){try{const rows=cineRows(await home());return {state:{cineView:"home",cineTab:s.cineTab||"inicio",cineRows:rows,cineSearch:[],cineQuery:""}};}catch(e){return {state:{cineView:"home",cineRows:[]},toast:"No se pudo cargar"};}} if(n==="cine.menu")return {state:{cineView:"menu"}}; if(n==="cine.home")return {state:{cineView:"home"}}; if(n==="cine.search.open")return {state:{cineView:"search",cineSearch:[],cineQuery:""},ui:[{focus:"cine-q"}]}; if(n==="cine.search"){const q=String(value||"").trim();if(!q)return {state:{cineQuery:"",cineSearch:[]}};try{const r=await search({q:q,type:"any",cursor:null});const a=Array.isArray(r)?r:(r.items||[]);return {state:{cineQuery:q,cineSearch:a.slice(0,24).map(cineItem)}};}catch(e){return {state:{cineQuery:q,cineSearch:[]},toast:"No se pudo buscar"};}} if(n.indexOf("cine.tab.")===0){const tab=n.slice(9); try{const rows=cineRows(await home()); const filtered=tab==="inicio"?rows:rows.map(r=>({...r,items:r.items.filter(x=>tab==="series"?x.kind==="series":x.kind!=="series")})).filter(r=>r.items.length);return {state:{cineView:"home",cineTab:tab,cineRows:filtered}};}catch(e){return {toast:"No se pudo cargar"};}} return {state:{}}; }
// RESOLUCIÓN — Kino Resolver como motor, con presupuesto y copias alternativas
// ──────────────────────────────────────────────────────────────
const RESOLVE_MS = 18000;
const RESOLVE_BROWSER_MS = 56000;
const ATTEMPT_MS = 5200;          // un servidor que no contesta en esto ya no interesa
const INTENTOS_MAX = 8;           // servidores que se prueban antes de rendirse
const MAX_ALTERNATIVAS = 8;       // copias que Kino enseña en "Servidor y calidad"
const CACHE_OK = 30 * 60 * 1000;  // un enlace que funcionó vale media hora
const UA = "Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 Chrome/120 Safari/537.36";
// Los CDN de anuncios no son la película: si aparece uno, se descarta.
const ANUNCIO = /tiktokcdn|doubleclick|googlesyndication|adserver|popads|onclickads|propellerads|hilltopads|\/ads?\//i;

const restante = (hasta) => Math.max(0, Number(hasta || 0) - Date.now());
const pareceAnuncio = (url) => ANUNCIO.test(String(url || ""));
const esManifiesto = (url) => /\.(m3u8|mpd)(\?|$)/i.test(String(url || ""));
const puertaDisponible = () => {
  try { return !!(typeof kino !== "undefined" && kino.plugins && typeof kino.plugins.call === "function"); } catch (_) { return false; }
};

// ── caché del último enlace bueno ──
function cacheGet(key) {
  try { const raw = kino.storage.get(key); return raw ? JSON.parse(raw) : null; } catch (_) { return null; }
}
function cacheSet(key, value, ttlMs) {
  try { kino.storage.set(key, JSON.stringify(value), ttlMs ? { ttlMs } : void 0); } catch (_) { /* sin caché */ }
}
function cacheDrop(prefix) {
  try { for (const k of kino.storage.keys()) if (k.indexOf(prefix) === 0) kino.storage.remove(k); } catch (_) { /* sin caché */ }
}
const claveOk = (ref) => "ok:" + String(ref);

/** Una lista HLS que solo lleva anuncios o un VOD de 30 s no es la película. */
async function listaSana(url, headers, hasta) {
  const pide = { headers: { "User-Agent": UA, ...(headers || {}) }, timeoutMs: Math.max(1500, Math.min(6000, restante(hasta || Date.now() + 6000))) };
  try {
    const r = await kino.fetch(url, pide);
    // Un 4xx (404, 410) es un enlace muerto; un 5xx o un fallo de red se perdonan.
    if (!r.ok) return Number(r.status) >= 500;
    const txt = await r.text();
    if (txt.indexOf("#EXTM3U") < 0) return false;
    const lineas = txt.split("\n").filter((l) => l && l.charAt(0) !== "#");
    if (txt.indexOf("#EXTINF") >= 0) return lineas.length >= 2;
    if (!lineas[0]) return false;
    const v = await kino.fetch(new URL(lineas[0], url).href, pide);
    if (!v.ok) return false;
    const vt = await v.text();
    return vt.indexOf("#EXTM3U") >= 0;
  } catch (_) { return true; }
}

/** ¿El manifiesto sigue vivo? Un 404 descubierto por Kino cuesta 10 s y un reintento por copia. */
async function manifiestoVivo(url, headers, hasta) {
  if (!esManifiesto(url)) return true;
  if (restante(hasta) < 3000) return true;
  return listaSana(url, headers, hasta);
}

/** El stream del motor en la forma de Kino: kind→mime, headers (lista u objeto) y subtítulos. */
function streamDePuerta(res, referer, nombre) {
  const lista = res && Array.isArray(res.streams) ? res.streams : [];
  const elegido = lista.find((s) => s && s.url && (s.kind === "hls" || esManifiesto(s.url))) || lista.find((s) => s && s.url);
  if (!elegido) return null;
  const hls = elegido.kind === "hls" || esManifiesto(elegido.url);
  const headers = { "User-Agent": UA };
  if (elegido.referer || referer) headers.Referer = elegido.referer || referer;
  if (Array.isArray(elegido.headers)) {
    for (const h of elegido.headers) if (h && h.name) headers[h.name] = String(h.value);
  } else if (elegido.headers && typeof elegido.headers === "object") {
    for (const k of Object.keys(elegido.headers)) if (elegido.headers[k] != null) headers[k] = String(elegido.headers[k]);
  }
  const subs = (Array.isArray(res && res.subtitles) ? res.subtitles : [])
    .filter((s) => s && typeof s.url === "string" && s.url)
    .slice(0, 30)
    .map((s) => ({ url: s.url, lang: (typeof s.lang === "string" && s.lang) || "und" }));
  const out = {
    url: elegido.url,
    mime: hls ? "application/x-mpegURL" : (elegido.kind === "mp4" ? "video/mp4" : void 0),
    headers,
    servidor: elegido.server || nombre,
  };
  if (subs.length) out.subtitles = subs;
  return out;
}

/** Los servidores ordenados por cómo reproduce de verdad cada hoster (llamada `rank` del motor). */
async function ordenaConResolver(lista, hasta) {
  if (lista.length < 2 || !puertaDisponible()) return lista;
  try {
    const r = await kino.plugins.call("resolver", "rank", { urls: lista.slice(0, 64).map((s) => s.src) });
    const scores = r && Array.isArray(r.scores) ? r.scores : null;
    if (!scores) return lista;
    // -1 = no lo ofrezcas: el hoster está muerto o tiene una puerta imposible.
    return lista
      .map((s, i) => ({ s, i, score: typeof scores[i] === "number" ? scores[i] : 0 }))
      .filter((x) => x.score >= 0)
      .sort((a, b) => b.score - a.score || a.i - b.i)
      .map((x) => x.s);
  } catch (_) { return lista; }
}

/** Los servidores del payload del reproductor (lengua preferida primero). */
function servidoresDe(payload) {
  const preferida = String(kino.config.get("preferredLang") || "latino");
  const flags = {
    latino: "\u{1F1F2}\u{1F1FD} Latino",
    castellano: "\u{1F1EA}\u{1F1F8} Castellano",
    subtitulado: "\u{1F1FA}\u{1F1F8} Subtitulado",
  };
  const peso = (l) => {
    const s = String(l || "").toLowerCase();
    if (preferida === "latino") return s.includes("lat") ? 0 : 1;
    if (preferida === "castellano") return s.includes("cast") || s.includes("esp") ? 0 : 1;
    if (preferida === "subtitulado") return s.includes("sub") ? 0 : 1;
    return 0;
  };
  const langs = (payload && Array.isArray(payload.langs) ? payload.langs.slice() : [])
    .sort((a, b) => peso(a && a.label) - peso(b && b.label));
  const out = [];
  for (const l of langs) {
    if (!l || !Array.isArray(l.servers)) continue;
    const raw = String(l.label || "").toLowerCase();
    const langLabel = raw.includes("lat") ? flags.latino
      : (raw.includes("cast") || raw.includes("esp")) ? flags.castellano
        : raw.includes("sub") ? flags.subtitulado
          : (l.label || "Audio");
    for (let i = 0; i < l.servers.length; i++) {
      const s = l.servers[i];
      const src = s && s.src;
      if (!src || pareceAnuncio(src)) continue;
      out.push({ src, titulo: (s.title || `Servidor ${i + 1}`).slice(0, 60), langLabel, i });
    }
  }
  return out;
}

/** Un servidor concreto: motor → resolvedores propios → navegador oculto (último recurso). */
async function intentaServidor(s, watchRef, hasta, permitirNavegador) {
  const limite = Math.max(1200, Math.min(15000, restante(hasta)));

  if (puertaDisponible()) {
    try {
      const res = await kino.plugins.call("resolver", "resolve", { url: s.src, referer: watchRef, timeoutMs: Math.min(limite, ATTEMPT_MS * 2) });
      const stream = streamDePuerta(res, watchRef, s.titulo);
      if (stream) return stream;
      // El motor dice que este hoster necesita un navegador de verdad.
      const pideNavegador = !!(res && Array.isArray(res.needs_browser) && res.needs_browser.length);
      const muerto = !!(res && Array.isArray(res.dead) && res.dead.some((d) => String(d) === String(s.src) || (d && d.url === s.src)));
      if (muerto) return null;
      if (!pideNavegador) return null;
    } catch (_) { /* se prueba por las bravas */ }
  }

  if (s.src.includes("vidara")) {
    const res = await resolveVidara(s.src);
    if (res && res.url) return { ...res, servidor: "Vidara" };
  } else if (s.src.includes("savefiles")) {
    const res = await resolveSavefiles(s.src);
    if (res && res.url) return { ...res, servidor: "Savefiles" };
  }

  // Navegador oculto: último recurso, solo con tiempo de sobra y sin relleno de anuncios.
  if (permitirNavegador) return capturaDeServidor(s, watchRef, hasta);
  return null;
}

/** El navegador oculto de un servidor concreto: manifiestos primero, nunca media[0]. */
async function capturaDeServidor(s, watchRef, hasta) {
  if (!(typeof kino !== "undefined" && kino.browser && typeof kino.browser.capture === "function")) return null;
  if (restante(hasta) < 6000) return null;
  try {
    const page = await kino.browser.capture(s.src, {
      timeoutMs: Math.min(15000, restante(hasta) - 3000),
      match: "\.m3u8|\.mp4",
      headers: { Referer: watchRef },
    });
    const media = (page && Array.isArray(page.media) ? page.media : []).filter((m) => m && m.url && !pareceAnuncio(m.url));
    const manifiestos = media.filter((m) => m.mime === "application/x-mpegURL" || esManifiesto(m.url));
    for (const m of manifiestos.slice(0, 3)) {
      if (await listaSana(m.url, m.headers, hasta)) {
        return { url: m.url, mime: "application/x-mpegURL", headers: { "User-Agent": UA, Referer: (m.headers && m.headers.Referer) || s.src }, servidor: "Web Player" };
      }
    }
    const mp4 = media.find((m) => /\.mp4(\?|$)/i.test(m.url));
    if (mp4) return { url: mp4.url, mime: "video/mp4", headers: { "User-Agent": UA, Referer: s.src }, servidor: "Web Player" };
  } catch (_) { /* sin navegador */ }
  return null;
}

/** Igual que `intentaServidor`, pero en paralelo acotado y parando en cuanto hay una copia buena. */
async function primerasCopias(servidores, watchRef, hasta, limite) {
  const out = [];
  const cola = servidores.slice(0, limite);
  let i = 0;
  const trabajadores = Array.from({ length: Math.min(2, cola.length) }, async () => {
    while (i < cola.length) {
      const s = cola[i++];
      if (restante(hasta) < 1200) return;
      const r = await intentaServidor(s, watchRef, hasta, true);
      if (r && r.url && !pareceAnuncio(r.url) && await manifiestoVivo(r.url, r.headers, hasta)) {
        out.push({ ...r, orden: s.i, etiqueta: `${s.langLabel} · ${s.titulo}` });
        if (out.length >= 2) return;
      }
    }
  });
  await Promise.all(trabajadores);
  return out.sort((a, b) => a.orden - b.orden);
}

const refAlt = (watchRef, indice) => `alt:${indice}:${watchRef}`;
const parseAlt = (ref) => {
  const m = /^alt:(\d+):([\s\S]+)$/.exec(String(ref || ""));
  return m ? { indice: Number(m[1]), watch: m[2] } : null;
};

/** Recorta una copia a la forma que Kino enseña en "Servidor y calidad". */
function comoAlternativa(copia, watchRef) {
  const out = { label: String(copia.etiqueta || copia.label || "Copia").slice(0, 120) };
  if (copia.ref) out.ref = copia.ref;
  else {
    out.url = copia.url;
    if (copia.mime) out.mime = copia.mime;
    if (copia.headers) out.headers = copia.headers;
  }
  return out;
}

/** `resolve` para una copia diferida (`alt:<n>:<watch>`): abre el reproductor y prueba ese servidor. */
async function resuelveAlt(ref, hasta) {
  const alt = parseAlt(ref);
  if (!alt) throw kino.error("not_found", "copia inválida", { userMessage: "Esa copia ya no está disponible." });
  const payload = await getPlayerPayload(alt.watch);
  const servidores = servidoresDe(payload);
  const s = servidores[alt.indice];
  if (!s) throw kino.error("not_found", "copia inexistente", { userMessage: "Esa copia ya no está disponible." });
  const copias = await primerasCopias([s], alt.watch, hasta, 1);
  const copia = copias[0];
  if (!copia) throw kino.error("unavailable", "copia sin stream", { userMessage: "Esa copia no se pudo reproducir. Prueba con otra." });
  // La etiqueta es la del servidor que la persona eligió, no la del hoster que lo sirvió.
  return armaSalida({ ...copia, etiqueta: `${s.langLabel} · ${s.titulo}` }, alt.watch);
}

function armaSalida(copia, watchRef) {
  const resObj = { url: copia.url };
  if (copia.mime) resObj.mime = copia.mime;
  if (copia.headers) resObj.headers = copia.headers;
  if (Array.isArray(copia.subtitles) && copia.subtitles.length) resObj.subtitles = copia.subtitles;
  resObj.label = String(copia.etiqueta || copia.label || "Servidor").slice(0, 120);
  if (Array.isArray(copia.alternatives) && copia.alternatives.length) resObj.alternatives = copia.alternatives.slice(0, MAX_ALTERNATIVAS);
  return resObj;
}

export async function resolve(ref) {
  globalThis.__kinoDropPendingFetches = true;   // Kino suelta los fetches vivos al responder
  const conNavegador = !!(typeof kino !== "undefined" && kino.browser && typeof kino.browser.capture === "function");
  const hasta = Date.now() + (conNavegador ? RESOLVE_BROWSER_MS : RESOLVE_MS);

  // 0) Una copia diferida: solo se resuelve esa.
  if (/^alt:\d+:/.test(String(ref || ""))) {
    try { return await resuelveAlt(ref, hasta); }
    catch (e) { throw e && e.code ? e : kino.error("unavailable", "copia sin stream", { userMessage: "No se encontró una copia que se pueda reproducir." }); }
  }

  // 1) El último enlace bueno: se revalida con una petición y se devuelve al instante.
  const guardado = cacheGet(claveOk(ref));
  if (guardado && typeof guardado.url === "string" && Date.now() - (guardado.at || 0) < CACHE_OK) {
    if (!esManifiesto(guardado.url) || await listaSana(guardado.url, guardado.headers, Date.now() + 4000)) {
      // Las copias ya resueltas caducan con su token: solo viajan las diferidas.
      const copias = (Array.isArray(guardado.alternatives) ? guardado.alternatives : []).filter((a) => a && typeof a.ref === "string");
      return armaSalida({ ...guardado, etiqueta: guardado.label, alternatives: copias });
    }
    try { kino.storage.remove(claveOk(ref)); } catch (_) { /* sigue */ }
  }

  // 2) El reproductor del sitio: si no hay servidores, no hay nada que hacer.
  let payload = null;
  try { payload = await getPlayerPayload(ref); } catch (_) { payload = null; }
  const servidores = servidoresDe(payload);
  if (!servidores.length) {
    const jr = await jrFallback(ref);
    if (jr) return jr;
    throw kino.error("not_found", "sin servidores en el reproductor", {
      userMessage: "Este título no está disponible en GnulaONE.",
    });
  }

  // 3) Del hoster que mejor reproduce al que peor.
  const orden = await ordenaConResolver(servidores, hasta);

  // 4) Presupuesto: unas pocas copias de entrada; el resto, diferidas.
  const copias = await primerasCopias(orden, ref, hasta, Math.min(INTENTOS_MAX, orden.length));
  if (copias.length) {
    const [primera, ...resto] = copias;
    const alternatives = resto.map((c) => comoAlternativa(c, ref));
    for (const s of orden.slice(INTENTOS_MAX)) {
      if (alternatives.length >= MAX_ALTERNATIVAS) break;
      alternatives.push({ label: `${s.langLabel} · ${s.titulo}`, ref: refAlt(ref, s.i) });
    }
    const salida = armaSalida({ ...primera, alternatives }, ref);
    cacheSet(claveOk(ref), { ...salida, at: Date.now() }, CACHE_OK);
    return salida;
  }

  // 5) Nada pasó el filtro. El navegador oculto es el último recurso: como mucho dos intentos y
  //    solo con tiempo de sobra (en el móvil es lo que salvaba los hosters con puerta JavaScript).
  if (conNavegador && restante(hasta) > 9000) {
    for (const s of orden.slice(0, 2)) {
      const cap = await capturaDeServidor(s, ref, hasta);
      if (cap) {
        const salida = armaSalida({ ...cap, etiqueta: `${s.langLabel} · ${s.titulo}`, alternatives: [] }, ref);
        cacheSet(claveOk(ref), { ...salida, at: Date.now() }, CACHE_OK);
        return salida;
      }
      if (restante(hasta) < 7000) break;
    }
  }

  // 6) Se ofrece el resto como copias diferidas antes de rendirse.
  if (orden.length > 0) {
    const jr = await jrFallback(ref);
    if (jr) return jr;
    throw kino.error("unavailable", "ningún servidor dio un stream limpio", {
      userMessage: "No se encontró una copia que se pueda reproducir. Prueba otra calidad en «Servidor y calidad».",
    });
  }

  const jr = await jrFallback(ref);
  if (jr) return jr;
  throw kino.error("not_found", "sin copia reproducible", {
    userMessage: "Este título no está disponible en GnulaONE.",
  });
}

/** Kino lo llama al abrir la ficha: deja el enlace listo sin gastar la paciencia de nadie. */
export async function prepare(ref) {
  try {
    globalThis.__kinoDropPendingFetches = true;
    if (/^alt:\d+:/.test(String(ref || ""))) return;
    if (cacheGet(claveOk(ref))) return;
    const hasta = Date.now() + 9000;
    const payload = await getPlayerPayload(ref);
    const servidores = servidoresDe(payload);
    if (!servidores.length) return;
    const orden = await ordenaConResolver(servidores, hasta);
    const copias = await primerasCopias(orden, ref, hasta, 4);
    if (!copias.length) return;
    const [primera, ...resto] = copias;
    const alternatives = resto.map((c) => comoAlternativa(c, ref));
    for (const s of orden.slice(4)) {
      if (alternatives.length >= MAX_ALTERNATIVAS) break;
      alternatives.push({ label: `${s.langLabel} · ${s.titulo}`, ref: refAlt(ref, s.i) });
    }
    cacheSet(claveOk(ref), { ...armaSalida({ ...primera, alternatives }, ref), at: Date.now() }, CACHE_OK);
  } catch (_) { /* preparar es opcional */ }
}
