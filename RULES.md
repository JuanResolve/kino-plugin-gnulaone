# RULES.md — Estándares y prácticas de los plugins de JuanResolve

Estos son los estándares que siguen Kinora y GnulaONE. Todo plugin nuevo debe
seguirlos.

## 1. Manifest (kino-plugin.json)

- `apiVersion`: 28 (Kino 0.9.81+).
- `author`: "JuanDEVYT".
- `homepage`: URL del repositorio en GitHub (`https://github.com/JuanResolve/kino-plugin-<nombre>`).
- `hosts`: incluir el dominio fuente, `juanresolve.juandiscordrpc.workers.dev` y
  `secrets.kinoverse.app` si el plugin usa la bóveda.
- `capabilities`: listar solo las que se usan. Si el plugin lee la bóveda, incluir
  `vault`. Si cachea datos grandes, incluir `storageLarge`.
- `discoverable`: true.
- `consumes.resolver`: repo `xuper-plugin/kino-plugin-kino-resolver`, door `resolver`,
  calls `["resolve", "normalizeHost", "rank"]` cuando se usa el resolver completo.
- `color` y `theme`: color de marca con `accent`, `onAccent`, `background`, `surface`,
  `highlight`. GnulaONE usa `#FF7A18`.
- `screen`: label, icon `movie`, `menuOpens: "screen"`, `opensFrom: ["menu", "settings"]`,
  `settingsButton` con label "Abrir <Nombre>", `settingsIn: "screen"`.
- `section.label` igual al nombre del plugin.

## 2. Firma y publicación

- Firmar con `sdk/seal.mjs` usando la clave del autor (`.tmp/juan-author-key.pem`):
  `node sdk/seal.mjs --sign --repo JuanResolve/kino-plugin-<nombre> --key <clave>`.
- Volver a firmar tras cada cambio en `plugin.js` o en la versión.
- Commit con mensaje `bump: <version>` (sin co-autores, sin atribuciones).
- Push a `main` en el repositorio `JuanResolve/kino-plugin-<nombre>`.
- Añadir el topic `kino-plugin` al repositorio.

## 3. Código

- El código no debe mencionar servicios internos (MegaVideo, etc.) ni contener
  secretos. El token solo vive en la bóveda (`jr.token`).
- Usar Kino Resolver vía `kino.plugins.call("resolver", "resolve", { url, referer })`.
- El `resolve()` debe devolver un objeto con `url`, `mime`, `headers` y `serverName`.
- Los mensajes de error usan los textos propios del plugin, nunca `code`/`message`
  del servidor.

## 4. Interfaz (pantalla)

- Usar `AppBar` con `mergeWithKinoBar: true` para el estilo inmersivo.
- Logo en la barra (`Image`, fit `contain`, h 32-40, alt con el nombre del plugin).
- Hero slider (`heroCard`), rieles (`titleRail`), pestañas, skeletons, búsqueda.
- Pantalla de activación (§5 de INTEGRATION.md) para plugins con JuanResolve:
  orden Nombre → Frase → Nota de donación → Donar → Activar. Donar es secundario.
  El mensaje de token ausente solo aparece tras pulsar Activar.

## 5. JuanResolve

- Perfil A (Kinora): descarga completa del catálogo.
- Perfil B (GnulaONE): fuentes on-demand por título vía
  `GET /v1/catalog/sources?tmdb=<id>`. Sin descarga completa.
- Ambos perfiles requieren token, Fase 1 (activación) y pantalla previa con donación.
- Token en la bóveda bajo la clave `jr.token`.

## 6. Interfaz inmersiva (estilo cine)

Para la portada inmersiva con pill flotante, usar el módulo `cine`:

- `CINE_BRAND`: nombre del plugin (ej. "GnulaONE").
- `CINE_TABS`: pestañas (inicio, peliculas, series).
- `CINE_SCRIM`: imagen scrim base64 para el hero.
- Funciones: `cineGo`, `cineItem`, `cineRows`, `cineMeta`, `cineHero`, `cineTop`,
  `cinePill`, `cineScreen`, `cineScreenEvent`.
- `cineScreen(ctx)` devuelve el árbol inmersivo (Scaffold con Stack, pill flotante,
  hero, filas). Usar como `screen()` cuando el plugin esté activado.
- `cineScreenEvent(ev)` maneja `open`, `cine.reload`, `cine.menu`, `cine.home`,
  `cine.search.open`, `cine.search`, `cine.tab.*`.
- `home()` debe devolver un array de filas `{ id, title, ref, items }`.
- `search({q, type, cursor})` debe devolver `{ items }`.
- El código base está en `/tmp/gnula-hd-jd/plugin.js` (líneas del módulo cine),
  adaptando `CINE_BRAND` y los nombres de las funciones.

## 7. Portar el módulo de resolución (resolve + prepare)

Fuente: `/tmp/gnula-hd-jd/plugin.js` líneas 1370-1717. Contiene constantes
(`RESOLVE_MS`, `RESOLVE_BROWSER_MS`, `INTENTOS_MAX`, `MAX_ALTERNATIVAS`,
`CACHE_OK`), helpers (`cacheGet`, `cacheSet`, `claveOk`, `esManifiesto`,
`listaSana`, `servidoresDe`, `ordenaConResolver`, `primerasCopias`,
`comoAlternativa`, `refAlt`, `armaSalida`, `resuelveAlt`, `capturaDeServidor`)
y las funciones `resolve` y `prepare`.

Pasos:
1. Extraer las líneas 1370-1717 del plugin compilado de referencia.
2. Reemplazar "GnulaHD" por el nombre del plugin.
3. Cambiar `async function resolve/prepare` a `export async function`.
4. Integrar el respaldo (Perfil B) llamando a `jrFallback(ref)` antes de cada
   `throw` final, si el plugin usa JuanResolve.
5. Añadir las funciones auxiliares (`jrFallback`, `getToken`, etc.) si faltan.
6. Compilar y ejecutar `npm test` (test/resolve.test.mjs) hasta que pasen los 6.

## 6. Bump de versión

- Cada cambio funcional sube la versión (patch para fixes, minor para features).
- El commit debe reflejar la nueva versión (`bump: X.Y.Z`).
- No firmar ni pushear sin haber subido la versión.
