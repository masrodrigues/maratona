const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { URL } = require("node:url");

const PORT = Number(process.env.PORT || 5174);
const HOST = process.env.HOST || "0.0.0.0";
const TVMAZE_BASE_URL = "https://api.tvmaze.com";
const DB_PATH = path.join(__dirname, "data", "db.json");
const SUPABASE_URL = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const REMOTE_STATE_ID = "main";
const PUBLIC_FILES = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/styles.css", "styles.css"],
  ["/app.js", "app.js"],
]);
const JWT_SECRET = process.env.JWT_SECRET || "trackseries-local-dev-secret";
const TOP_SUGGESTION_QUERIES = [
  "Breaking Bad",
  "Game of Thrones",
  "The Last of Us",
  "The Bear",
  "Dark",
  "Stranger Things",
  "The Sopranos",
  "Better Call Saul",
  "The Office",
  "Severance",
];

validatePersistenceConfig();

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host}`);

    if (url.pathname.startsWith("/api/")) {
      await handleApi(request, response, url);
      return;
    }

    await serveStatic(response, url.pathname);
  } catch (error) {
    sendJson(response, error.statusCode || 500, {
      message: error.statusCode ? error.message : "Erro interno do servidor.",
    });
    console.error(error);
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Maratona rodando em http://${HOST}:${PORT}`);
  console.log(`Persistencia: ${isSupabaseConfigured() ? "Supabase PostgreSQL" : "arquivo local de desenvolvimento"}`);
});

async function handleApi(request, response, url) {
  const { method } = request;
  const pathname = url.pathname;

  if (method === "GET" && pathname === "/api/health") {
    sendJson(response, 200, {
      ok: true,
      persistence: isSupabaseConfigured() ? "supabase" : "local",
    });
    return;
  }

  if (method === "POST" && pathname === "/api/auth/register") {
    const body = await readJson(request);
    const db = await readDb();
    const email = normalizeEmail(body.email);

    if (!body.name || !email || !body.password || body.password.length < 6) {
      sendJson(response, 400, { message: "Nome, e-mail e senha de 6 caracteres sao obrigatorios." });
      return;
    }

    if (db.users.some((user) => user.email === email)) {
      sendJson(response, 409, { message: "Este e-mail ja possui conta." });
      return;
    }

    const user = {
      id: crypto.randomUUID(),
      name: String(body.name).trim(),
      email,
      passwordHash: hashPassword(body.password),
      createdAt: new Date().toISOString(),
    };

    db.users.push(user);
    db.libraries[user.id] = {};
    await writeDb(db);
    sendJson(response, 201, authPayload(user));
    return;
  }

  if (method === "POST" && pathname === "/api/auth/login") {
    const body = await readJson(request);
    const db = await readDb();
    const user = db.users.find((item) => item.email === normalizeEmail(body.email));

    if (!user || !verifyPassword(body.password || "", user.passwordHash)) {
      sendJson(response, 401, { message: "E-mail ou senha invalidos." });
      return;
    }

    sendJson(response, 200, authPayload(user));
    return;
  }

  if (method === "GET" && pathname === "/api/auth/me") {
    const { user } = await requireUser(request);
    sendJson(response, 200, { user: publicUser(user) });
    return;
  }

  if (method === "GET" && pathname === "/api/search/series") {
    const query = url.searchParams.get("query")?.trim();
    if (!query) {
      sendJson(response, 400, { message: "Informe o nome da serie." });
      return;
    }

    const apiResponse = await fetch(`${TVMAZE_BASE_URL}/search/shows?q=${encodeURIComponent(query)}`);
    if (!apiResponse.ok) {
      sendJson(response, 502, { message: "Falha ao consultar API externa." });
      return;
    }

    const data = await apiResponse.json();
    const results = await Promise.all(data.map((item) => normalizeShow(item.show)));
    sendJson(response, 200, { results });
    return;
  }

  const seriesDetailsMatch = pathname.match(/^\/api\/series\/([^/]+)$/);
  if (method === "GET" && seriesDetailsMatch) {
    const db = await readDb();
    const show = await getFullSeries(seriesDetailsMatch[1], db);
    await writeDb(db);
    sendJson(response, 200, { series: show });
    return;
  }

  if (method === "GET" && pathname === "/api/library") {
    const { db, user } = await requireUser(request);
    await ensureLibrarySummariesTranslated(db, user.id);
    await writeDb(db);
    sendJson(response, 200, { items: getLibraryItems(db, user.id) });
    return;
  }

  if (method === "GET" && pathname === "/api/suggestions/top") {
    const db = await readDb();
    const suggestions = await getTopSuggestions(db);
    await writeDb(db);
    sendJson(response, 200, { suggestions });
    return;
  }

  if (method === "POST" && pathname === "/api/library/series") {
    const { db, user } = await requireUser(request);
    const body = await readJson(request);
    const seriesId = String(body.seriesId || "");
    if (!seriesId) {
      sendJson(response, 400, { message: "Informe a serie." });
      return;
    }

    const show = await getFullSeries(seriesId, db);
    db.libraries[user.id] ||= {};
    db.libraries[user.id][seriesId] ||= {
      seriesId,
      addedAt: new Date().toISOString(),
      watchedEpisodes: [],
    };
    await writeDb(db);
    sendJson(response, 201, { item: buildLibraryItem(db, user.id, show) });
    return;
  }

  const removeSeriesMatch = pathname.match(/^\/api\/library\/series\/([^/]+)$/);
  if (method === "DELETE" && removeSeriesMatch) {
    const { db, user } = await requireUser(request);
    delete db.libraries[user.id]?.[removeSeriesMatch[1]];
    await writeDb(db);
    sendJson(response, 200, { ok: true });
    return;
  }

  const watchMatch = pathname.match(/^\/api\/library\/series\/([^/]+)\/episodes\/([^/]+)\/watch$/);
  if ((method === "POST" || method === "DELETE") && watchMatch) {
    const { db, user } = await requireUser(request);
    const [, seriesId, episodeId] = watchMatch;
    const item = db.libraries[user.id]?.[seriesId];

    if (!item) {
      sendJson(response, 404, { message: "Serie nao encontrada na sua biblioteca." });
      return;
    }

    const watched = new Set(item.watchedEpisodes || []);
    if (method === "POST") {
      watched.add(episodeId);
    } else {
      watched.delete(episodeId);
    }

    item.watchedEpisodes = [...watched];
    item.updatedAt = new Date().toISOString();
    await writeDb(db);
    sendJson(response, 200, { item: buildLibraryItem(db, user.id, db.seriesCache[seriesId]) });
    return;
  }

  const watchSeasonMatch = pathname.match(/^\/api\/library\/series\/([^/]+)\/seasons\/([^/]+)\/watch$/);
  if ((method === "POST" || method === "DELETE") && watchSeasonMatch) {
    const { db, user } = await requireUser(request);
    const [, seriesId, seasonNumber] = watchSeasonMatch;
    const item = db.libraries[user.id]?.[seriesId];
    const series = db.seriesCache[seriesId];

    if (!item || !series) {
      sendJson(response, 404, { message: "Serie nao encontrada na sua biblioteca." });
      return;
    }

    const season = series.seasons.find((entry) => String(entry.number) === String(seasonNumber));
    if (!season) {
      sendJson(response, 404, { message: "Temporada nao encontrada." });
      return;
    }

    const watched = new Set(item.watchedEpisodes || []);
    season.episodes.forEach((episode) => {
      if (method === "POST") {
        watched.add(String(episode.id));
      } else {
        watched.delete(String(episode.id));
      }
    });

    item.watchedEpisodes = [...watched];
    item.updatedAt = new Date().toISOString();
    await writeDb(db);
    sendJson(response, 200, { item: buildLibraryItem(db, user.id, series) });
    return;
  }

  if (method === "GET" && pathname === "/api/dashboard") {
    const { db, user } = await requireUser(request);
    await ensureLibrarySummariesTranslated(db, user.id);
    await writeDb(db);
    const items = getLibraryItems(db, user.id);
    const watching = items.filter((item) => item.progress.watched > 0 && item.progress.percentage < 100);
    const completed = items.filter((item) => item.progress.total > 0 && item.progress.percentage === 100);
    const notStarted = items.filter((item) => item.progress.watched === 0);
    const averageProgress = items.length
      ? Math.round(items.reduce((sum, item) => sum + item.progress.percentage, 0) / items.length)
      : 0;

    sendJson(response, 200, {
      summary: {
        totalSeries: items.length,
        watching: watching.length,
        completed: completed.length,
        notStarted: notStarted.length,
        averageProgress,
      },
      watching,
      completed,
      notStarted,
    });
    return;
  }

  sendJson(response, 404, { message: "Rota nao encontrada." });
}

async function serveStatic(response, pathname) {
  const fileName = PUBLIC_FILES.get(pathname);
  if (!fileName) {
    sendJson(response, 404, { message: "Arquivo nao encontrado." });
    return;
  }

  const filePath = path.join(__dirname, fileName);
  const content = await fs.readFile(filePath);
  const type = fileName.endsWith(".css")
    ? "text/css"
    : fileName.endsWith(".js")
      ? "text/javascript"
      : "text/html";

  response.writeHead(200, {
    "Content-Type": `${type}; charset=utf-8`,
    "Cache-Control": "no-store",
  });
  response.end(content);
}

async function getFullSeries(seriesId, db) {
  if (db.seriesCache[seriesId]?.seasons?.length) {
    if (!db.seriesCache[seriesId].language) {
      db.seriesCache[seriesId] = await enrichCachedSeriesMetadata(db.seriesCache[seriesId]);
    }
    if (db.seriesCache[seriesId].summaryLanguage !== "pt-BR") {
      db.seriesCache[seriesId] = await translateSeriesSummary(db.seriesCache[seriesId]);
    }
    if (!seriesEpisodeTitlesTranslated(db.seriesCache[seriesId])) {
      db.seriesCache[seriesId] = await translateEpisodeTitles(db.seriesCache[seriesId]);
    }
    return db.seriesCache[seriesId];
  }

  const [showResponse, seasonsResponse, episodesResponse] = await Promise.all([
    fetch(`${TVMAZE_BASE_URL}/shows/${seriesId}`),
    fetch(`${TVMAZE_BASE_URL}/shows/${seriesId}/seasons`),
    fetch(`${TVMAZE_BASE_URL}/shows/${seriesId}/episodes`),
  ]);

  if (!showResponse.ok || !seasonsResponse.ok || !episodesResponse.ok) {
    throw new Error("Falha ao buscar detalhes da serie.");
  }

  const show = await normalizeShow(await showResponse.json());
  const seasons = await seasonsResponse.json();
  const episodes = await episodesResponse.json();

  show.seasons = seasons
    .filter((season) => season.number > 0)
    .map((season) => ({
      id: String(season.id),
      number: season.number,
      name: season.name,
      episodes: episodes
        .filter((episode) => episode.season === season.number)
        .map((episode) => ({
          id: String(episode.id),
          originalName: episode.name,
          name: episode.name,
          nameLanguage: "en",
          number: episode.number,
          season: episode.season,
          airdate: episode.airdate,
          runtime: episode.runtime,
        })),
    }));

  db.seriesCache[seriesId] = show;
  db.seriesCache[seriesId] = await translateEpisodeTitles(db.seriesCache[seriesId]);
  return db.seriesCache[seriesId];
}

async function getTopSuggestions(db) {
  db.suggestionsCache ||= {};
  const suggestions = [];

  for (const query of TOP_SUGGESTION_QUERIES) {
    if (!db.suggestionsCache[query]) {
      const response = await fetch(`${TVMAZE_BASE_URL}/singlesearch/shows?q=${encodeURIComponent(query)}`);
      if (!response.ok) continue;
      db.suggestionsCache[query] = await normalizeShow(await response.json());
    }

    suggestions.push({
      series: db.suggestionsCache[query],
      watchedEpisodes: [],
      progress: {
        total: 0,
        watched: 0,
        percentage: 0,
      },
    });
  }

  return suggestions.slice(0, 10);
}

async function enrichCachedSeriesMetadata(series) {
  try {
    const response = await fetch(`${TVMAZE_BASE_URL}/shows/${series.id}`);
    if (!response.ok) return series;
    const show = await response.json();
    const language = show.language || series.language;

    return {
      ...series,
      language,
      seasons: series.seasons.map((season) => ({
        ...season,
        episodes: season.episodes.map((episode) => ({
          ...episode,
          name: episode.originalName || episode.name,
          originalName: episode.originalName || episode.name,
          nameLanguage: language === "Portuguese" ? "pt-BR" : "source",
        })),
      })),
    };
  } catch {
    return series;
  }
}

function getLibraryItems(db, userId) {
  return Object.values(db.libraries[userId] || {})
    .map((item) => buildLibraryItem(db, userId, db.seriesCache[item.seriesId]))
    .filter(Boolean)
    .sort((a, b) => a.series.name.localeCompare(b.series.name));
}

async function ensureLibrarySummariesTranslated(db, userId) {
  const libraryItems = Object.values(db.libraries[userId] || {});

  for (const item of libraryItems) {
    const series = db.seriesCache[item.seriesId];
    if (series && series.summaryLanguage !== "pt-BR") {
      db.seriesCache[item.seriesId] = await translateSeriesSummary(series);
    }
  }
}

function seriesEpisodeTitlesTranslated(series) {
  const episodes = series.seasons?.flatMap((season) => season.episodes) || [];
  return episodes.length === 0 || episodes.every((episode) => episode.nameLanguage === "pt-BR");
}

async function translateEpisodeTitles(series) {
  const sourceLanguage = mapTvmazeLanguageToCode(series.language);

  if (sourceLanguage === "pt-BR" || sourceLanguage === "pt") {
    series.seasons?.forEach((season) => {
      season.episodes.forEach((episode) => {
        episode.originalName ||= episode.name;
        episode.nameLanguage = "pt-BR";
      });
    });
    return series;
  }

  for (const season of series.seasons || []) {
    const pending = season.episodes.filter((episode) => episode.name && episode.nameLanguage !== "pt-BR");
    if (pending.length === 0) continue;

    try {
      const text = pending.map((episode) => episode.name).join("\n");
      const translated = await translateTextToPortuguese(text, sourceLanguage);
      const translatedTitles = translated.split(/\r?\n/).map((title) => title.trim()).filter(Boolean);

      if (translatedTitles.length !== pending.length) {
        throw new Error("A traducao em lote nao preservou a quantidade de titulos.");
      }

      pending.forEach((episode, index) => {
        episode.originalName ||= episode.name;
        episode.name = translatedTitles[index] || episode.name;
        episode.nameLanguage = translatedTitles[index] ? "pt-BR" : episode.nameLanguage || "en";
      });
    } catch {
      pending.forEach((episode) => {
        episode.originalName ||= episode.name;
        episode.nameLanguage ||= "en";
      });
    }
  }

  return series;
}

function buildLibraryItem(db, userId, series) {
  if (!series) return null;
  const libraryItem = db.libraries[userId]?.[series.id];
  const total = series.seasons?.reduce((sum, season) => sum + season.episodes.length, 0) || 0;
  const watched = libraryItem?.watchedEpisodes?.length || 0;

  return {
    series,
    watchedEpisodes: libraryItem?.watchedEpisodes || [],
    progress: {
      total,
      watched,
      percentage: total ? Math.round((watched / total) * 100) : 0,
    },
  };
}

async function normalizeShow(show) {
  return translateSeriesSummary({
    id: String(show.id),
    name: show.name,
    language: show.language,
    originalSummary: stripHtml(show.summary),
    summary: stripHtml(show.summary),
    summaryLanguage: "en",
    image: show.image?.original || show.image?.medium || placeholderPoster(show.name),
    premiered: show.premiered,
    status: show.status,
    genres: show.genres || [],
    seasons: [],
  });
}

async function translateSeriesSummary(show) {
  if (!show.summary || show.summaryLanguage === "pt-BR") {
    return show;
  }

  try {
    const translated = await translateTextToPortuguese(show.summary);
    return {
      ...show,
      originalSummary: show.originalSummary || show.summary,
      summary: translated || show.summary,
      summaryLanguage: translated ? "pt-BR" : show.summaryLanguage || "en",
    };
  } catch {
    return {
      ...show,
      originalSummary: show.originalSummary || show.summary,
      summaryLanguage: show.summaryLanguage || "en",
    };
  }
}

async function translateTextToPortuguese(text, sourceLanguage = "en") {
  if (sourceLanguage === "pt" || sourceLanguage === "pt-BR") {
    return text;
  }

  const chunks = splitTextForTranslation(text);
  const translatedChunks = [];

  for (const chunk of chunks) {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}&langpair=${sourceLanguage}|pt-BR`;
    const response = await fetch(url);
    if (!response.ok) throw new Error("Falha ao traduzir sinopse.");
    const payload = await response.json();
    const translated = payload.responseData?.translatedText;
    if (!translated) throw new Error("Traducao indisponivel.");
    translatedChunks.push(decodeHtmlEntities(translated));
  }

  return translatedChunks.join(" ");
}

function mapTvmazeLanguageToCode(language) {
  const map = {
    Arabic: "ar",
    Chinese: "zh-CN",
    Danish: "da",
    Dutch: "nl",
    English: "en",
    French: "fr",
    German: "de",
    Hindi: "hi",
    Italian: "it",
    Japanese: "ja",
    Korean: "ko",
    Norwegian: "no",
    Polish: "pl",
    Portuguese: "pt-BR",
    Russian: "ru",
    Spanish: "es",
    Swedish: "sv",
    Turkish: "tr",
  };

  return map[language] || "en";
}

function splitTextForTranslation(text) {
  const sentences = String(text).split(/(?<=[.!?])\s+/);
  const chunks = [];
  let current = "";

  sentences.forEach((sentence) => {
    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length > 450 && current) {
      chunks.push(current);
      current = sentence;
    } else {
      current = candidate;
    }
  });

  if (current) chunks.push(current);
  return chunks;
}

function decodeHtmlEntities(value) {
  return String(value)
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function stripHtml(value = "") {
  return String(value).replace(/<[^>]+>/g, "");
}

function placeholderPoster(name) {
  return `https://placehold.co/600x900/191714/ffffff?text=${encodeURIComponent(String(name).slice(0, 24))}`;
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

async function readDb() {
  if (isSupabaseConfigured()) {
    return readSupabaseDb();
  }

  try {
    return JSON.parse(await fs.readFile(DB_PATH, "utf8"));
  } catch {
    return createEmptyDb();
  }
}

async function writeDb(db) {
  if (isSupabaseConfigured()) {
    await writeSupabaseDb(db);
    return;
  }

  await fs.mkdir(path.dirname(DB_PATH), { recursive: true });
  await fs.writeFile(DB_PATH, JSON.stringify(db, null, 2));
}

function isSupabaseConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);
}

function validatePersistenceConfig() {
  if (Boolean(SUPABASE_URL) !== Boolean(SUPABASE_SERVICE_ROLE_KEY)) {
    throw new Error("Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY juntos.");
  }
}

function createEmptyDb() {
  return {
    users: [],
    libraries: {},
    seriesCache: {},
    suggestionsCache: {},
  };
}

async function readSupabaseDb() {
  const response = await fetch(
    `${SUPABASE_URL}/rest/v1/app_state?id=eq.${REMOTE_STATE_ID}&select=payload`,
    {
      headers: supabaseHeaders(),
    },
  );

  if (!response.ok) {
    throw new Error(`Falha ao ler estado no Supabase: ${response.status}`);
  }

  const rows = await response.json();
  return rows[0]?.payload || createEmptyDb();
}

async function writeSupabaseDb(db) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/app_state?on_conflict=id`, {
    method: "POST",
    headers: {
      ...supabaseHeaders(),
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify({
      id: REMOTE_STATE_ID,
      payload: db,
      updated_at: new Date().toISOString(),
    }),
  });

  if (!response.ok) {
    throw new Error(`Falha ao salvar estado no Supabase: ${response.status}`);
  }
}

function supabaseHeaders() {
  return {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
  };
}

async function requireUser(request) {
  const token = request.headers.authorization?.replace(/^Bearer\s+/i, "");
  const payload = verifyToken(token);
  if (!payload) {
    const error = new Error("Nao autenticado.");
    error.statusCode = 401;
    throw error;
  }

  const db = await readDb();
  const user = db.users.find((item) => item.id === payload.sub);
  if (!user) {
    const error = new Error("Usuario nao encontrado.");
    error.statusCode = 401;
    throw error;
  }

  return { db, user };
}

function authPayload(user) {
  return {
    token: signToken({ sub: user.id, email: user.email }),
    user: publicUser(user),
  };
}

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
  };
}

function signToken(payload) {
  const encodedPayload = base64url(JSON.stringify({ ...payload, iat: Date.now() }));
  const signature = crypto.createHmac("sha256", JWT_SECRET).update(encodedPayload).digest("base64url");
  return `${encodedPayload}.${signature}`;
}

function verifyToken(token) {
  if (!token || !token.includes(".")) return null;
  const [encodedPayload, signature] = token.split(".");
  const expected = crypto.createHmac("sha256", JWT_SECRET).update(encodedPayload).digest("base64url");
  if (!signature || signature.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try {
    return JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("base64url");
  const hash = crypto.pbkdf2Sync(password, salt, 120000, 32, "sha256").toString("base64url");
  return `${salt}.${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(".");
  const attempt = crypto.pbkdf2Sync(password, salt, 120000, 32, "sha256").toString("base64url");
  return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(attempt));
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

function base64url(value) {
  return Buffer.from(value).toString("base64url");
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}
