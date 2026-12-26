type Env = {
  SUPABASE_URL?: string;
  SUPABASE_SECRET_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  STEAM_API_KEY?: string;
  STRAVA_CLIENT_ID?: string;
  STRAVA_CLIENT_SECRET?: string;
  STRAVA_TOKEN_ENCRYPTION_KEY?: string;
  STEAM_SECONDARY_OWNER_EMAIL?: string;
  STEAM_SECONDARY_PROFILE_ID?: string;
  STEAM_SECONDARY_ACCOUNT_LABEL?: string;
};
type PosUser = { id: string; email?: string };
type SteamConnection = { user_id: string; steam_id: string; persona_name: string | null; profile_url: string; connected_at?: string };
type StravaConnection = {
  user_id: string; athlete_id: string; athlete_name: string | null; scopes: string[];
  access_token_ciphertext: string; refresh_token_ciphertext: string;
  token_expires_at: string; last_synced_at: string | null;
};

const STEAM_COMMUNITY_LOGIN = "https://steamcommunity.com/openid/login";
const STRAVA_READ_SCOPES = "activity:read_all";

const STRAVA_RIDE_TYPES = new Set(["ride", "mountainbikeride", "gravelride", "ebikeride", "emountainbikeride", "virtualride", "velomobile", "handcycle", "cyclocross"]);
const STRAVA_WALK_TYPES = new Set(["walk", "hike"]);
const STRAVA_SWIM_TYPES = new Set(["swim"]);
const STRAVA_STRENGTH_TYPES = new Set(["weighttraining", "workout", "crossfit", "hiit"]);

function mapStravaSportActivity(userId: string, activity: any) {
  const sportType = String(activity.sport_type || activity.type || "");
  const normalized = sportType.toLowerCase().replace(/[^a-z]/g, "");
  const activityId = String(activity.id_str || activity.id || "");
  const dateTime = String(activity.start_date_local || activity.start_date || "");
  const date = dateTime.slice(0, 10);
  const time = dateTime.slice(11, 19);
  const meters = Math.max(0, Number(activity.distance) || 0);
  const seconds = Math.max(0, Math.trunc(Number(activity.moving_time) || 0));
  const mappedType = STRAVA_RIDE_TYPES.has(normalized) ? "cycling"
    : STRAVA_WALK_TYPES.has(normalized) ? "walking"
    : STRAVA_SWIM_TYPES.has(normalized) ? "swimming"
    : STRAVA_STRENGTH_TYPES.has(normalized) ? "strength"
    : "other";
  if (!activityId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return {
    user_id: userId,
    activity_date: date,
    activity_time: /^\d{2}:\d{2}:\d{2}$/.test(time) ? time : null,
    sport_type: mappedType,
    activity_name: String(activity.name || sportType || "Actividad Strava").slice(0, 160),
    duration_minutes: Math.round(seconds / 60),
    distance_km: Math.round(meters / 10) / 100,
    calories_kcal: null,
    notes: "Importado automáticamente desde Strava.",
    source: "strava",
    source_record_id: "strava:" + activityId,
  };
}


function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json;charset=utf-8", "cache-control": "no-store" },
  });
}
function privilegedKey(env: Env) { return env.SUPABASE_SECRET_KEY ?? env.SUPABASE_SERVICE_ROLE_KEY ?? ""; }
async function supabaseFetch(env: Env, path: string, init: RequestInit = {}) {
  const key = privilegedKey(env);
  if (!env.SUPABASE_URL || !key) throw new Error("Faltan las credenciales privadas de Supabase en el Worker de POS.");
  const headers = new Headers(init.headers);
  headers.set("apikey", key);
  if (key.startsWith("sb_secret_")) headers.delete("Authorization");
  else headers.set("Authorization", "Bearer " + key);
  headers.set("Content-Type", "application/json");
  if (!headers.has("Prefer")) headers.set("Prefer", "return=representation");
  return fetch(env.SUPABASE_URL + "/rest/v1/" + path, { ...init, headers });
}
function publishableKey(env: Env) { return env.SUPABASE_PUBLISHABLE_KEY ?? env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ""; }
async function userFromBearer(request: Request, env: Env): Promise<PosUser | null> {
  const authorization = request.headers.get("Authorization");
  const key = publishableKey(env);
  if (!authorization || !env.SUPABASE_URL || !key) return null;
  const response = await fetch(env.SUPABASE_URL + "/auth/v1/user", { headers: { apikey: key, Authorization: authorization } });
  if (!response.ok) return null;
  return await response.json() as PosUser;
}
function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function randomState() { return base64Url(crypto.getRandomValues(new Uint8Array(32))); }
async function readRows<T>(env: Env, path: string): Promise<T[]> {
  const response = await supabaseFetch(env, path);
  if (!response.ok) {
    const detail = await response.text();
    throw new Error("No se pudo consultar la conexión guardada: " + detail.slice(0, 180));
  }
  return await response.json() as T[];
}
async function getSteamConnection(env: Env, userId: string): Promise<SteamConnection | null> {
  const rows = await readRows<SteamConnection>(
    env,
    "steam_connections?user_id=eq." + encodeURIComponent(userId) + "&select=user_id,steam_id,persona_name,profile_url,connected_at&limit=1",
  );
  return rows[0] ?? null;
}
async function steamPersona(env: Env, steamId: string): Promise<string | null> {
  if (!env.STEAM_API_KEY) return null;
  const endpoint = new URL("https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/");
  endpoint.searchParams.set("key", env.STEAM_API_KEY);
  endpoint.searchParams.set("steamids", steamId);
  try {
    const response = await fetch(endpoint.toString(), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(10000) });
    if (!response.ok) return null;
    const payload = await response.json() as any;
    const name = payload?.response?.players?.[0]?.personaname;
    return typeof name === "string" && name.trim() ? name.trim().slice(0, 100) : null;
  } catch { return null; }
}

async function startSteamConnection(request: Request, env: Env) {
  if (request.method !== "POST") return json({ error: "Método no permitido." }, 405);
  const user = await userFromBearer(request, env);
  if (!user) return json({ error: "Tu sesión de POS no es válida. Inicia sesión de nuevo." }, 401);
  const state = randomState();
  const saved = await supabaseFetch(env, "steam_oauth_states", {
    method: "POST",
    body: JSON.stringify({ state, user_id: user.id, expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString() }),
  });
  if (!saved.ok) return json({ error: "No se pudo iniciar la conexión segura con Steam. Comprueba que aplicaste la migración de integraciones." }, 503);

  const origin = new URL(request.url).origin;
  const returnTo = origin + "/api/steam/callback?state=" + encodeURIComponent(state);
  const authorization = new URL(STEAM_COMMUNITY_LOGIN);
  authorization.searchParams.set("openid.ns", "http://specs.openid.net/auth/2.0");
  authorization.searchParams.set("openid.mode", "checkid_setup");
  authorization.searchParams.set("openid.return_to", returnTo);
  authorization.searchParams.set("openid.realm", origin + "/");
  authorization.searchParams.set("openid.identity", "http://specs.openid.net/auth/2.0/identifier_select");
  authorization.searchParams.set("openid.claimed_id", "http://specs.openid.net/auth/2.0/identifier_select");
  return json({ authorizationUrl: authorization.toString() });
}
function steamCallbackRedirect(request: Request, result: "connected" | "error") {
  const destination = new URL("/ocio", request.url);
  destination.searchParams.set("tab", "games");
  destination.searchParams.set("steam", result);
  return Response.redirect(destination.toString(), 302);
}
async function finishSteamConnection(request: Request, env: Env) {
  if (request.method !== "GET") return json({ error: "Método no permitido." }, 405);
  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const failed = () => steamCallbackRedirect(request, "error");
  if (!state) return failed();
  try {
    const pendingRows = await readRows<{ state: string; user_id: string; expires_at: string }>(
      env,
      "steam_oauth_states?state=eq." + encodeURIComponent(state) + "&select=state,user_id,expires_at&limit=1",
    );
    const pending = pendingRows[0];
    if (!pending || Date.parse(pending.expires_at) <= Date.now()) return failed();
    const expectedReturnTo = url.origin + "/api/steam/callback?state=" + encodeURIComponent(state);
    const claimedId = url.searchParams.get("openid.claimed_id") ?? "";
    const identity = url.searchParams.get("openid.identity") ?? "";
    const match = claimedId.match(/^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/);
    if (
      url.searchParams.get("openid.ns") !== "http://specs.openid.net/auth/2.0" ||
      url.searchParams.get("openid.mode") !== "id_res" ||
      url.searchParams.get("openid.op_endpoint") !== STEAM_COMMUNITY_LOGIN ||
      url.searchParams.get("openid.return_to") !== expectedReturnTo ||
      identity !== claimedId || !match ||
      !url.searchParams.get("openid.sig") || !url.searchParams.get("openid.signed")
    ) {
      await supabaseFetch(env, "steam_oauth_states?state=eq." + encodeURIComponent(state), { method: "DELETE" });
      return failed();
    }
    await supabaseFetch(env, "steam_oauth_states?state=eq." + encodeURIComponent(state), { method: "DELETE" });
    const verification = new URLSearchParams();
    for (const [key, value] of url.searchParams.entries()) {
      if (key.startsWith("openid.")) verification.append(key, value);
    }
    verification.set("openid.mode", "check_authentication");
    const verified = await fetch(STEAM_COMMUNITY_LOGIN, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "text/plain" },
      body: verification.toString(),
      signal: AbortSignal.timeout(12000),
    });
    const proof = await verified.text();
    if (!verified.ok || !/^is_valid:true\s*$/m.test(proof)) return failed();

    const steamId = match[1];
    const connection = {
      user_id: pending.user_id,
      steam_id: steamId,
      persona_name: await steamPersona(env, steamId),
      profile_url: "https://steamcommunity.com/profiles/" + steamId + "/",
      connected_at: new Date().toISOString(),
    };
    const saved = await supabaseFetch(env, "steam_connections?on_conflict=user_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(connection),
    });
    if (!saved.ok) {
      console.error("[steam] could not save linked account", (await saved.text()).slice(0, 240));
      return failed();
    }
    return steamCallbackRedirect(request, "connected");
  } catch (error) {
    console.error("[steam] OpenID callback failed", error instanceof Error ? error.message : "unknown error");
    await supabaseFetch(env, "steam_oauth_states?state=eq." + encodeURIComponent(state), { method: "DELETE" }).catch(() => undefined);
    return failed();
  }
}
async function steamStatus(request: Request, env: Env) {
  if (request.method !== "GET") return json({ error: "Método no permitido." }, 405);
  const user = await userFromBearer(request, env);
  if (!user) return json({ error: "Tu sesión de POS no es válida. Inicia sesión de nuevo." }, 401);
  try {
    const connection = await getSteamConnection(env, user.id);
    if (!connection) return json({ connected: false });
    return json({
      connected: true, steamId: connection.steam_id, personaName: connection.persona_name,
      profileUrl: connection.profile_url, connectedAt: connection.connected_at ?? null,
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "No se pudo consultar Steam." }, 503);
  }
}
async function disconnectSteam(request: Request, env: Env) {
  if (request.method !== "POST") return json({ error: "Método no permitido." }, 405);
  const user = await userFromBearer(request, env);
  if (!user) return json({ error: "Tu sesión de POS no es válida. Inicia sesión de nuevo." }, 401);
  const removed = await supabaseFetch(env, "steam_connections?user_id=eq." + encodeURIComponent(user.id), {
    method: "DELETE", headers: { Prefer: "return=minimal" },
  });
  if (!removed.ok) return json({ error: "No se pudo desconectar Steam." }, 503);
  return json({ disconnected: true });
}
async function steamAccountForRequest(request: Request, env: Env, user: PosUser) {
  const source = new URL(request.url).searchParams.get("source") || "primary";
  if (source === "brother") {
    const ownerEmail = String(env.STEAM_SECONDARY_OWNER_EMAIL || "").trim().toLowerCase();
    const steamId = String(env.STEAM_SECONDARY_PROFILE_ID || "").trim();
    if (!ownerEmail || !/^\\d{17}$/.test(steamId)
        || String(user.email || "").trim().toLowerCase() !== ownerEmail) return null;
    return {
      steamId,
      accountLabel: String(env.STEAM_SECONDARY_ACCOUNT_LABEL || "Biblioteca secundaria").trim(),
    };
  }
  if (source !== "primary") return null;
  const connection = await getSteamConnection(env, user.id);
  return connection ? { steamId: connection.steam_id, accountLabel: connection.persona_name || connection.steam_id } : null;
}
async function steamLibrary(request: Request, env: Env) {
  if (request.method !== "GET") return json({ error: "Método no permitido." }, 405);
  const user = await userFromBearer(request, env);
  if (!user) return json({ error: "Tu sesión de POS no es válida. Inicia sesión de nuevo." }, 401);
  let account: { steamId: string; accountLabel: string } | null;
  try { account = await steamAccountForRequest(request, env, user); }
  catch (error) { return json({ error: error instanceof Error ? error.message : "No se pudo consultar la conexión de Steam." }, 503); }
  if (!account) {
    const source = new URL(request.url).searchParams.get("source") || "primary";
    return source === "primary"
      ? json({ error: "Conecta tu cuenta de Steam desde Ocio → Conexiones." }, 409)
      : json({ error: "Esta biblioteca secundaria no está habilitada para este usuario." }, 403);
  }
  if (!env.STEAM_API_KEY) return json({ error: "La clave de Steam no está disponible en el servidor." }, 503);
  try {
    const endpoint = new URL("https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/");
    endpoint.searchParams.set("key", env.STEAM_API_KEY);
    endpoint.searchParams.set("steamid", account.steamId);
    endpoint.searchParams.set("include_appinfo", "1");
    endpoint.searchParams.set("include_played_free_games", "1");
    endpoint.searchParams.set("format", "json");
    const response = await fetch(endpoint.toString(), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
    if (!response.ok) return json({ error: "Steam respondió con el estado " + response.status + ". Intenta sincronizar de nuevo." }, 502);
    const payload = await response.json() as any;
    const result = payload?.response;
    if (!result || typeof result.game_count !== "number" || !Array.isArray(result.games)) {
      return json({ error: "Steam no entregó la biblioteca. Comprueba que tu perfil y los detalles de juegos sean públicos." }, 403);
    }
    const games = result.games.map((game: any) => ({
      appid: Number(game.appid), name: String(game.name || ("Juego " + game.appid)),
      playtime_forever: Math.max(0, Number(game.playtime_forever) || 0),
      playtime_disconnected: Math.max(0, Number(game.playtime_disconnected) || 0),
      playtime_2weeks: Math.max(0, Number(game.playtime_2weeks) || 0),
      rtime_last_played: Math.max(0, Number(game.rtime_last_played) || 0),
      img_icon_url: typeof game.img_icon_url === "string" ? game.img_icon_url : "",
      steamid: account.steamId, accountLabel: account.accountLabel,
    })).filter((game: any) => Number.isSafeInteger(game.appid) && game.appid > 0);
    const totalMinutes = (game: any) => game.playtime_forever + game.playtime_disconnected;
    games.sort((a: any, b: any) => totalMinutes(b) - totalMinutes(a) || a.name.localeCompare(b.name));
    return json({
      steamId: account.steamId, accountLabel: account.accountLabel, game_count: result.game_count,
      total_playtime_minutes: games.reduce((sum: number, game: any) => sum + totalMinutes(game), 0),
      games, fetched_at: new Date().toISOString(),
    });
  } catch (error) {
    console.error("[steam] library request failed", error instanceof Error ? error.message : "unknown error");
    return json({ error: "No fue posible conectar con Steam en este momento." }, 502);
  }
}
function decodeSteamXml(value: string) {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => { try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return _m; } })
    .replace(/&#(\d+);/g, (_m, decimal) => { try { return String.fromCodePoint(Number(decimal)); } catch { return _m; } })
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}
function parseSteamCommunityAchievements(xml: string): any[] | null {
  if (!/<playerstats(?:\s|>)/i.test(xml) || !/<achievements(?:\s|>)/i.test(xml)) return null;
  const errorMatch = xml.match(/<error(?:\s[^>]*)?>([\s\S]*?)<\/error>/i);
  if (errorMatch && decodeSteamXml(errorMatch[1]).trim()) return null;
  const achievements: any[] = [];
  const blocks = xml.matchAll(/<achievement\b([^>]*)>([\s\S]*?)<\/achievement>/gi);
  const readTag = (block: string, tag: string) => {
    const match = block.match(new RegExp("<" + tag + "[^>]*>([\\s\\S]*?)</" + tag + ">", "i"));
    return match ? decodeSteamXml(match[1]).trim() : "";
  };
  for (const match of blocks) {
    const block = match[2] || "";
    const apiname = readTag(block, "apiname");
    if (!apiname) continue;
    const unlocked = /<unlockTimestamp>\s*[1-9]\d*\s*<\/unlockTimestamp>/i.test(block);
    achievements.push({
      apiname, achieved: unlocked, unlocktime: Number(readTag(block, "unlockTimestamp")) || 0,
      name: readTag(block, "name") || apiname, description: readTag(block, "description"),
      icon: readTag(block, "iconClosed") || readTag(block, "iconOpen"),
    });
  }
  return achievements.length ? achievements : null;
}
async function steamAchievements(request: Request, env: Env) {
  if (request.method !== "GET") return json({ error: "Método no permitido." }, 405);
  const user = await userFromBearer(request, env);
  if (!user) return json({ error: "Tu sesión de POS no es válida. Inicia sesión de nuevo." }, 401);
  let account: { steamId: string; accountLabel: string } | null;
  try { account = await steamAccountForRequest(request, env, user); }
  catch (error) { return json({ error: error instanceof Error ? error.message : "No se pudo consultar la conexión de Steam." }, 503); }
  if (!account) return json({ error: "Conecta tu cuenta de Steam antes de consultar los logros." }, 409);
  if (!env.STEAM_API_KEY) return json({ error: "La clave de Steam no está disponible en el servidor." }, 503);
  const appid = Number(new URL(request.url).searchParams.get("appid"));
  if (!Number.isSafeInteger(appid) || appid < 1) return json({ error: "El identificador del juego no es válido." }, 400);
  const unsupported = (message: string) => json({ supported: false, unlocked: 0, total: 0, achievements: [], message });
  try {
    const schemaUrl = new URL("https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/");
    schemaUrl.searchParams.set("key", env.STEAM_API_KEY);
    schemaUrl.searchParams.set("appid", String(appid));
    schemaUrl.searchParams.set("l", "spanish");
    const schemaResponse = await fetch(schemaUrl.toString(), { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
    if ([400, 403, 404, 422].includes(schemaResponse.status)) return unsupported("Steam no ofrece un catálogo de logros consultable para este juego.");
    if (!schemaResponse.ok) return json({ error: "Steam no pudo consultar el catálogo de logros (" + schemaResponse.status + ")." }, 502);
    const schemaPayload = await schemaResponse.json() as any;
    const schema = Array.isArray(schemaPayload?.game?.availableGameStats?.achievements) ? schemaPayload.game.availableGameStats.achievements : [];
    if (!schema.length) return unsupported("Este juego no tiene logros publicados en Steam.");

    const playerUrl = new URL("https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/");
    playerUrl.searchParams.set("key", env.STEAM_API_KEY);
    playerUrl.searchParams.set("steamid", account.steamId);
    playerUrl.searchParams.set("appid", String(appid));
    playerUrl.searchParams.set("l", "spanish");
    const playerResponse = await fetch(playerUrl.toString(), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    });
    let playerAchievements: any[] | null = null;
    let rawStatsStatus: number | null = null;
    let communityStatus: number | null = null;
    let communityError: string | null = null;
    if (playerResponse.ok) {
      const payload = await playerResponse.json() as any;
      const playerStats = payload?.playerstats;
      if (playerStats?.success && Array.isArray(playerStats.achievements)) {
        playerAchievements = playerStats.achievements;
      }
    }

    // Keep the secondary Web API fallback: some public profiles return raw stats
    // even when GetPlayerAchievements rejects the same request.
    if (playerAchievements === null) {
      const statsUrl = new URL("https://api.steampowered.com/ISteamUserStats/GetUserStatsForGame/v2/");
      statsUrl.searchParams.set("key", env.STEAM_API_KEY);
      statsUrl.searchParams.set("steamid", account.steamId);
      statsUrl.searchParams.set("appid", String(appid));
      const statsResponse = await fetch(statsUrl.toString(), {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(12000),
      });
      rawStatsStatus = statsResponse.status;
      if (statsResponse.ok) {
        const payload = await statsResponse.json() as any;
        const stats = payload?.playerstats?.stats;
        if (Array.isArray(stats)) {
          const achievementNames = new Set(schema.map((definition: any) => String(definition.name || "")).filter(Boolean));
          const matchingStats = stats.filter((entry: any) => achievementNames.has(String(entry.name || "")));
          if (matchingStats.length) {
            playerAchievements = matchingStats.map((entry: any) => ({
              apiname: String(entry.name),
              achieved: Number(entry.value) > 0,
              unlocktime: 0,
            }));
          }
        }
      }
    }

    // Steam Community's legacy XML can expose unlocks when both Web API calls fail.
    if (playerAchievements === null) {
      const communityUrl = new URL("https://steamcommunity.com/profiles/" + account.steamId + "/stats/" + appid + "/achievements/");
      communityUrl.searchParams.set("l", "english");
      communityUrl.searchParams.set("xml", "1");
      try {
        const community = await fetch(communityUrl.toString(), {
          headers: {
            Accept: "application/xml,text/xml;q=0.9,*/*;q=0.8",
            "User-Agent": "Mozilla/5.0 (compatible; PersonalOS/1.0)",
          },
          signal: AbortSignal.timeout(12000),
        });
        communityStatus = community.status;
        if (community.ok) {
          playerAchievements = parseSteamCommunityAchievements(await community.text());
          if (playerAchievements === null) communityError = "Steam devolvió una respuesta sin datos XML de logros.";
        } else {
          communityError = "Steam Community respondió HTTP " + community.status + ".";
        }
      } catch (error) {
        communityError = error instanceof Error ? error.message : "No se pudo consultar Steam Community.";
      }
    }

    if (playerAchievements === null) {
      const statuses = [
        "GetPlayerAchievements: HTTP " + playerResponse.status,
        "GetUserStatsForGame: " + (rawStatsStatus === null ? "sin respuesta" : "HTTP " + rawStatsStatus),
        "Steam Community XML: " + (communityStatus === null ? "sin respuesta" : "HTTP " + communityStatus),
      ];
      const message = "El catálogo público sí está disponible, pero Steam no entregó el progreso de este perfil. " +
        statuses.join(" · ") + (communityError ? " · " + communityError : "") +
        ". Comprueba que los detalles de juegos y la privacidad de este juego permitan consultar el progreso.";
      return unsupported(message);
    }
    const playerByName = new Map(playerAchievements.map((item: any) => [String(item.apiname), item]));
    const achievements = schema.map((definition: any) => {
      const apiname = String(definition.name || "");
      const entry: any = playerByName.get(apiname) || {};
      const achieved = Number(entry.achieved) === 1 || entry.achieved === true;
      return {
        apiname, name: String(definition.displayName || entry.name || apiname || "Logro"),
        description: typeof definition.description === "string" ? definition.description : "",
        achieved, unlocktime: Math.max(0, Number(entry.unlocktime) || 0),
        icon: typeof (achieved ? definition.icon : definition.icongray) === "string" ? (achieved ? definition.icon : definition.icongray) : "",
      };
    });
    const unlocked = achievements.filter((item: any) => item.achieved).length;
    achievements.sort((a: any, b: any) => Number(b.achieved) - Number(a.achieved) || b.unlocktime - a.unlocktime || a.name.localeCompare(b.name));
    return json({ supported: true, unlocked, locked: Math.max(0, schema.length - unlocked), total: schema.length, achievements });
  } catch (error) {
    console.error("[steam] achievements request failed", appid, error instanceof Error ? error.message : "unknown error");
    return json({ error: "No fue posible consultar los logros de este juego en este momento." }, 502);
  }
}

function stravaConfigured(env: Env) {
  return Boolean(env.STRAVA_CLIENT_ID && env.STRAVA_CLIENT_SECRET && env.STRAVA_TOKEN_ENCRYPTION_KEY);
}
function base64Encode(bytes: Uint8Array) { return btoa(String.fromCharCode(...bytes)); }
function base64Decode(value: string) { return Uint8Array.from(atob(value), (char) => char.charCodeAt(0)); }
async function stravaCryptoKey(secret: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
async function encryptToken(secret: string, token: string) {
  const key = await stravaCryptoKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(token));
  return base64Encode(iv) + "." + base64Encode(new Uint8Array(encrypted));
}
async function decryptToken(secret: string, value: string) {
  const parts = value.split(".");
  if (parts.length !== 2) throw new Error("El token cifrado de Strava no tiene un formato válido.");
  const key = await stravaCryptoKey(secret);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64Decode(parts[0]) }, key, base64Decode(parts[1]));
  return new TextDecoder().decode(plain);
}
function stravaRedirect(request: Request, result: "connected" | "error" | "denied") {
  const target = new URL("/vida", request.url);
  target.searchParams.set("tab", "sports");
  target.searchParams.set("strava", result);
  return Response.redirect(target.toString(), 302);
}
async function readStravaConnection(env: Env, userId: string): Promise<StravaConnection | null> {
  const response = await supabaseFetch(env, "strava_connections?user_id=eq." + encodeURIComponent(userId) + "&select=*&limit=1");
  if (!response.ok) {
    const detail = await response.text();
    if (response.status === 404 || detail.includes("strava_connections")) throw new Error("Falta aplicar la migración de integraciones en la base original de POS.");
    throw new Error("No se pudo leer la conexión Strava: " + detail.slice(0, 180));
  }
  const rows = await response.json() as StravaConnection[];
  return rows[0] ?? null;
}
async function buildStravaSummary(env: Env, userId: string, year: string, connection: StravaConnection) {
  const start = year + "-01-01T00:00:00.000Z";
  const end = (Number(year) + 1) + "-01-01T00:00:00.000Z";
  const rows: any[] = [];
  for (let offset = 0; offset < 20000; offset += 1000) {
    const path = "strava_activities?user_id=eq." + encodeURIComponent(userId) +
      "&start_date_local=gte." + encodeURIComponent(start) +
      "&start_date_local=lt." + encodeURIComponent(end) +
      "&select=sport_type,start_date_local,distance_m,moving_time_s&order=start_date_local.asc&limit=1000&offset=" + offset;
    const response = await supabaseFetch(env, path);
    if (!response.ok) throw new Error("No se pudieron leer las actividades sincronizadas de Strava.");
    const page = await response.json() as any[];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  const rideTypes = new Set(["ride", "mountainbikeride", "gravelride", "ebikeride", "emountainbikeride", "virtualride", "velomobile", "handcycle", "cyclocross"]);
  const walkTypes = new Set(["walk", "hike"]);
  let rideMeters = 0;
  let walkSeconds = 0;
  const rideMonths = new Map<string, number>();
  const walkMonths = new Map<string, number>();
  for (const row of rows) {
    const type = String(row.sport_type || "").toLowerCase().replace(/[^a-z]/g, "");
    const period = String(row.start_date_local || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(period)) continue;
    if (rideTypes.has(type)) {
      const distance = Math.max(0, Number(row.distance_m) || 0);
      rideMeters += distance;
      rideMonths.set(period, (rideMonths.get(period) ?? 0) + distance / 1000);
    } else if (walkTypes.has(type)) {
      const seconds = Math.max(0, Number(row.moving_time_s) || 0);
      walkSeconds += seconds;
      walkMonths.set(period, (walkMonths.get(period) ?? 0) + seconds / 60);
    }
  }
  const months = (map: Map<string, number>) => [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([period, amount]) => ({ period, amount: Math.round(amount * 100) / 100 }));
  return {
    connected: true, athleteName: connection.athlete_name || null, lastSyncedAt: connection.last_synced_at || null,
    rideKm: Math.round(rideMeters / 10) / 100, walkMinutes: Math.round(walkSeconds / 60),
    rideByMonth: months(rideMonths), walkByMonth: months(walkMonths), activities: rows.length,
  };
}
async function startStravaConnection(request: Request, env: Env) {
  if (request.method !== "POST") return json({ error: "Método no permitido." }, 405);
  const user = await userFromBearer(request, env);
  if (!user) return json({ error: "Tu sesión de POS no es válida. Inicia sesión de nuevo." }, 401);
  if (!stravaConfigured(env)) return json({ error: "Faltan STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET y STRAVA_TOKEN_ENCRYPTION_KEY en los secretos del Worker de POS." }, 503);
  const state = randomState();
  const saved = await supabaseFetch(env, "strava_oauth_states", {
    method: "POST", body: JSON.stringify({ state, user_id: user.id, expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString() }),
  });
  if (!saved.ok) return json({ error: "No se pudo iniciar el estado privado de autorización. Comprueba la migración de integraciones." }, 503);
  const redirectUri = new URL("/api/strava/callback", request.url).toString();
  const authorization = new URL("https://www.strava.com/oauth/authorize");
  authorization.searchParams.set("client_id", String(env.STRAVA_CLIENT_ID));
  authorization.searchParams.set("redirect_uri", redirectUri);
  authorization.searchParams.set("response_type", "code");
  authorization.searchParams.set("approval_prompt", "auto");
  authorization.searchParams.set("scope", STRAVA_READ_SCOPES);
  authorization.searchParams.set("state", state);
  return json({ authorizationUrl: authorization.toString() });
}
async function finishStravaConnection(request: Request, env: Env) {
  const url = new URL(request.url);
  if (request.method !== "GET") return json({ error: "Método no permitido." }, 405);
  if (url.searchParams.has("error")) return stravaRedirect(request, "denied");
  const state = url.searchParams.get("state") || "";
  const code = url.searchParams.get("code") || "";
  if (!state || !code || !stravaConfigured(env)) return stravaRedirect(request, "error");
  try {
    const pendingRows = await readRows<{ state: string; user_id: string; expires_at: string }>(
      env, "strava_oauth_states?state=eq." + encodeURIComponent(state) + "&select=state,user_id,expires_at&limit=1",
    );
    const pending = pendingRows[0];
    if (!pending || Date.parse(pending.expires_at) <= Date.now()) return stravaRedirect(request, "error");
    const removed = await supabaseFetch(env, "strava_oauth_states?state=eq." + encodeURIComponent(state), { method: "DELETE" });
    if (!removed.ok) return stravaRedirect(request, "error");
    const tokenBody = new URLSearchParams({
      client_id: String(env.STRAVA_CLIENT_ID), client_secret: String(env.STRAVA_CLIENT_SECRET),
      code, grant_type: "authorization_code",
    });
    const tokenResponse = await fetch("https://www.strava.com/oauth/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: tokenBody.toString(), signal: AbortSignal.timeout(12000),
    });
    if (!tokenResponse.ok) return stravaRedirect(request, "error");
    const tokens = await tokenResponse.json() as any;
    if (!tokens.access_token || !tokens.refresh_token || !tokens.athlete?.id || !Number(tokens.expires_at)) return stravaRedirect(request, "error");
    const scopes = String(tokens.scope || url.searchParams.get("scope") || "").split(/[\s,]+/).map((scope) => scope.trim()).filter(Boolean);
    if (!scopes.includes("activity:read") && !scopes.includes("activity:read_all")) return stravaRedirect(request, "denied");
    const athleteName = [tokens.athlete.firstname, tokens.athlete.lastname].filter(Boolean).join(" ").trim();
    const connection = {
      user_id: pending.user_id, athlete_id: String(tokens.athlete.id), athlete_name: athleteName || null, scopes,
      access_token_ciphertext: await encryptToken(env.STRAVA_TOKEN_ENCRYPTION_KEY!, String(tokens.access_token)),
      refresh_token_ciphertext: await encryptToken(env.STRAVA_TOKEN_ENCRYPTION_KEY!, String(tokens.refresh_token)),
      token_expires_at: new Date(Number(tokens.expires_at) * 1000).toISOString(), last_synced_at: null,
    };
    const saved = await supabaseFetch(env, "strava_connections?on_conflict=user_id", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=representation" }, body: JSON.stringify(connection),
    });
    if (!saved.ok) return stravaRedirect(request, "error");
    return stravaRedirect(request, "connected");
  } catch (error) {
    console.error("[strava] OAuth callback failed", error instanceof Error ? error.message : "unknown error");
    return stravaRedirect(request, "error");
  }
}
async function stravaStatus(request: Request, env: Env) {
  if (request.method !== "GET") return json({ error: "Método no permitido." }, 405);
  const user = await userFromBearer(request, env);
  if (!user) return json({ error: "Tu sesión de POS no es válida. Inicia sesión de nuevo." }, 401);
  if (!stravaConfigured(env)) return json({ error: "La integración Strava necesita sus credenciales en los secretos del Worker." }, 503);
  try {
    const connection = await readStravaConnection(env, user.id);
    if (!connection) return json({ connected: false });
    const year = new URL(request.url).searchParams.get("year") || String(new Date().getFullYear());
    if (!/^\d{4}$/.test(year)) return json({ error: "El año solicitado no es válido." }, 400);
    return json({ connected: true, summary: await buildStravaSummary(env, user.id, year, connection) });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "No se pudo consultar la conexión Strava." }, 503);
  }
}
async function stravaSync(request: Request, env: Env) {
  if (request.method !== "POST") return json({ error: "Método no permitido." }, 405);
  const user = await userFromBearer(request, env);
  if (!user) return json({ error: "Tu sesión de POS no es válida. Inicia sesión de nuevo." }, 401);
  if (!stravaConfigured(env)) return json({ error: "Configura los secretos de Strava en el Worker de POS antes de sincronizar." }, 503);
  let body: any = {};
  try { body = await request.json(); } catch { return json({ error: "JSON no válido." }, 400); }
  const year = String(body.year || new Date().getFullYear());
  const force = body.force === true;
  if (!/^\d{4}$/.test(year) || Number(year) < 2000 || Number(year) > 2100) return json({ error: "El año de sincronización no es válido." }, 400);
  try {
    const connection = await readStravaConnection(env, user.id);
    if (!connection) return json({ error: "Primero conecta Strava con tu cuenta." }, 409);
    const lastSync = Date.parse(String(connection.last_synced_at || ""));
    if (!force && Number.isFinite(lastSync) && Date.now() - lastSync < 15 * 60 * 1000) {
      return json({ summary: await buildStravaSummary(env, user.id, year, connection), skipped: "recent-sync" });
    }
    let accessToken = await decryptToken(env.STRAVA_TOKEN_ENCRYPTION_KEY!, connection.access_token_ciphertext);
    const expiry = Date.parse(connection.token_expires_at || "");
    if (!Number.isFinite(expiry) || expiry <= Date.now() + 60 * 60 * 1000) {
      const refreshBody = new URLSearchParams({
        client_id: String(env.STRAVA_CLIENT_ID), client_secret: String(env.STRAVA_CLIENT_SECRET),
        grant_type: "refresh_token",
        refresh_token: await decryptToken(env.STRAVA_TOKEN_ENCRYPTION_KEY!, connection.refresh_token_ciphertext),
      });
      const refreshed = await fetch("https://www.strava.com/oauth/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: refreshBody.toString(), signal: AbortSignal.timeout(12000),
      });
      if (!refreshed.ok) return json({ error: "Strava no pudo renovar el permiso. Desconecta y vuelve a conectar la cuenta." }, 502);
      const next = await refreshed.json() as any;
      if (!next.access_token || !next.refresh_token || !Number(next.expires_at)) return json({ error: "Strava devolvió una renovación incompleta." }, 502);
      accessToken = String(next.access_token);
      const updated = await supabaseFetch(env, "strava_connections?user_id=eq." + encodeURIComponent(user.id), {
        method: "PATCH",
        body: JSON.stringify({
          access_token_ciphertext: await encryptToken(env.STRAVA_TOKEN_ENCRYPTION_KEY!, String(next.access_token)),
          refresh_token_ciphertext: await encryptToken(env.STRAVA_TOKEN_ENCRYPTION_KEY!, String(next.refresh_token)),
          token_expires_at: new Date(Number(next.expires_at) * 1000).toISOString(),
        }),
      });
      if (!updated.ok) throw new Error("No se pudo guardar la renovación segura del token de Strava.");
    }
    // Strava makes the new host available on 2027-01-04; the previous host remains
    // supported until the required migration date of 2027-06-01.
    const apiBase = Date.now() >= Date.UTC(2027, 0, 4) ? "https://www.api-v3.strava.com" : "https://www.strava.com/api/v3";
    let imported = 0;
    let exhausted = false;
    for (let page = 1; page <= 25; page++) {
      const endpoint = new URL(apiBase + "/athlete/activities");
      endpoint.searchParams.set("page", String(page));
      endpoint.searchParams.set("per_page", "200");
      const response = await fetch(endpoint.toString(), {
        headers: { Authorization: "Bearer " + accessToken, Accept: "application/json" },
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) return json({ error: "Strava respondió con el estado " + response.status + " al consultar tus actividades." }, 502);
      const activities = await response.json() as any[];
      if (!Array.isArray(activities) || activities.length === 0) { exhausted = true; break; }
      const start = year + "-01-01";
      const rows = activities
        .filter((activity) => String(activity.start_date_local || activity.start_date || "").slice(0, 4) === year)
        .map((activity) => ({
          user_id: user.id,
          activity_id: String(activity.id_str || activity.id),
          sport_type: String(activity.sport_type || activity.type || "").slice(0, 80),
          start_date_local: String(activity.start_date_local || activity.start_date),
          distance_m: Math.max(0, Number(activity.distance) || 0),
          moving_time_s: Math.max(0, Math.trunc(Number(activity.moving_time) || 0)),
        }))
        .filter((activity) => activity.activity_id && activity.start_date_local && activity.start_date_local.slice(0, 10) >= start);
      if (rows.length) {
        const saved = await supabaseFetch(env, "strava_activities?on_conflict=user_id%2Cactivity_id", {
          method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(rows),
        });
        if (!saved.ok) throw new Error("No se pudieron guardar las actividades de Strava.");
        imported += rows.length;
      }
      // Keep one unified activity history for Deportes, VIDA goals and the timeline.
      // The (user_id, source_record_id) constraint makes repeated Strava syncs idempotent.
      const sportRows = activities
        .filter((activity) => String(activity.start_date_local || activity.start_date || "").slice(0, 4) === year &&
          String(activity.start_date_local || activity.start_date || "").slice(0, 10) >= start)
        .map((activity) => mapStravaSportActivity(user.id, activity))
        .filter((activity): activity is NonNullable<typeof activity> => Boolean(activity));
      if (sportRows.length) {
        const savedSports = await supabaseFetch(env, "sport_activities?on_conflict=user_id%2Csource_record_id", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify(sportRows),
        });
        if (!savedSports.ok) throw new Error("No se pudieron integrar las actividades de Strava en el historial de Deportes.");
      }
      const oldest = String(activities[activities.length - 1]?.start_date_local || activities[activities.length - 1]?.start_date || "");
      if (activities.length < 200 || oldest.slice(0, 4) < year) { exhausted = true; break; }
    }
    if (!exhausted) return json({ error: "La sincronización encontró más de 5.000 actividades y necesita continuar en otra pasada. Vuelve a pulsar Sincronizar." }, 503);
    const lastSyncedAt = new Date().toISOString();
    const marked = await supabaseFetch(env, "strava_connections?user_id=eq." + encodeURIComponent(user.id), {
      method: "PATCH", body: JSON.stringify({ last_synced_at: lastSyncedAt }),
    });
    if (!marked.ok) throw new Error("No se pudo guardar la fecha de sincronización de Strava.");
    const nextConnection = { ...connection, last_synced_at: lastSyncedAt };
    return json({ summary: await buildStravaSummary(env, user.id, year, nextConnection), imported });
  } catch (error) {
    console.error("[strava] sync failed", error instanceof Error ? error.message : "unknown error");
    return json({ error: error instanceof Error ? error.message : "No fue posible sincronizar Strava." }, 503);
  }
}
async function disconnectStrava(request: Request, env: Env) {
  if (request.method !== "POST") return json({ error: "Método no permitido." }, 405);
  const user = await userFromBearer(request, env);
  if (!user) return json({ error: "Tu sesión de POS no es válida. Inicia sesión de nuevo." }, 401);
  if (stravaConfigured(env)) {
    try {
      const connection = await readStravaConnection(env, user.id);
      if (connection) {
        const refreshToken = await decryptToken(env.STRAVA_TOKEN_ENCRYPTION_KEY!, connection.refresh_token_ciphertext);
        const basicCredentials = btoa(String(env.STRAVA_CLIENT_ID) + ":" + String(env.STRAVA_CLIENT_SECRET));
        await fetch("https://www.strava.com/oauth/revoke", {
          method: "POST",
          headers: {
            Authorization: "Basic " + basicCredentials,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({ token: refreshToken, token_type_hint: "refresh_token" }).toString(),
          signal: AbortSignal.timeout(10000),
        });
      }
    } catch (error) {
      console.warn("[strava] remote revoke could not be confirmed", error instanceof Error ? error.message : "unknown error");
    }
  }
  const removed = await supabaseFetch(env, "strava_connections?user_id=eq." + encodeURIComponent(user.id), {
    method: "DELETE", headers: { Prefer: "return=minimal" },
  });
  if (!removed.ok) return json({ error: "No se pudo desconectar Strava." }, 503);
  return json({ disconnected: true, historyRetained: true });
}

export async function handlePlatformIntegrations(request: Request, rawEnv: unknown): Promise<Response | null> {
  const env = rawEnv as Env;
  const path = new URL(request.url).pathname;
  try {
    switch (path) {
      case "/api/steam/connect": return await startSteamConnection(request, env);
      case "/api/steam/callback": return await finishSteamConnection(request, env);
      case "/api/steam/status": return await steamStatus(request, env);
      case "/api/steam/disconnect": return await disconnectSteam(request, env);
      case "/api/steam/library": return await steamLibrary(request, env);
      case "/api/steam/achievements": return await steamAchievements(request, env);
      case "/api/strava/connect": return await startStravaConnection(request, env);
      case "/api/strava/callback": return await finishStravaConnection(request, env);
      case "/api/strava/status": return await stravaStatus(request, env);
      case "/api/strava/sync": return await stravaSync(request, env);
      case "/api/strava/disconnect": return await disconnectStrava(request, env);
      default: return null;
    }
  } catch (error) {
    console.error("[platform-integrations] request failed", path, error instanceof Error ? error.message : "unknown error");
    return json({ error: error instanceof Error ? error.message : "No se pudo completar la integración." }, 503);
  }
}
