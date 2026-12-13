const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const dashboardSession = require("./src/services/dashboard-session.cjs");
const { Pool } = require("pg");
const bongacash = require("./bongacash");
const { isSameOriginRequest } = require("./src/services/country-settings-origin.cjs");
const { validateCountryPlatformPayload } = require("./src/services/country-settings-validation.cjs");
const { isValidIsoDate, validateDailyEntry } = require("./src/services/bongacash-reconciliation.cjs");
const { classifyUserAgent, normalizeEvent, nairobiWeekBounds, createEngagementRateLimiter, VISIT_EVENTS } = require("./src/services/traffic-quality.cjs");
const { classifySourceChannel, normalizeSpikeThreshold, classifyClickEvidence } = require("./src/services/traffic-reporting.cjs");
const clickOrigins = require("./src/services/click-origins.cjs");
const ownerTrafficCookie = require("./src/services/owner-traffic-cookie.cjs");
const { displaySource } = require("./src/services/source-evidence.cjs");
const campaignPerformance = require("./src/services/campaign-performance.cjs");
const conversionRevenue = require("./src/services/conversion-revenue.cjs");
const { invalidCallbackPredicate, unresolvedMacroPredicate, unsupportedEventTypePredicate } = require("./src/services/callback-integrity.cjs");
const { buildAffiliateConversionHealth } = require("./src/services/affiliate-conversion-health.cjs");
const { buildUnmatchedCallbackDiagnosticsQuery, toSafeDiagnosticRows } = require("./src/services/unmatched-callback-diagnostics.cjs");
const providerHealth = require("./src/services/provider-attribution-health.cjs");
const trafficRevenuePerformance = require("./src/services/traffic-revenue-performance.cjs");
const organicLandingRevenue = require("./src/services/organic-landing-revenue.cjs");
const telegramCampaignPerformance = require("./src/services/telegram-campaign-performance.cjs");
const repeatedClickIntelligence = require("./src/services/repeated-click-intelligence.cjs");
const { cleanRoomTitle, filterDisplayableRooms } = require("./src/services/room-quality.cjs");
const { isIso3166Alpha2 } = require("./src/services/iso-country-codes.cjs");
const allowEngagement = createEngagementRateLimiter();
let lastTrafficSpikeAlertAt = 0;

const originalCreateServer = http.createServer;
const BONGA_CAMPAIGN = process.env.BONGACAMS_CAMPAIGN || "840970";
const databaseUrl = process.env.DATABASE_URL;
const pool = databaseUrl ? new Pool({
  connectionString: databaseUrl,
  ssl: process.env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: false },
  max: 5
}) : null;

const ADMIN_USER = process.env.ADMIN_USER || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || process.env.DASHBOARD_PASSWORD || "";
const SESSION_SECRET = process.env.SESSION_SECRET || "";
const { isPriorityMarket } = require("./src/config/market-countries.cjs");
const { guardProviderFeedDiagnostics } = require("./src/services/provider-diagnostics-access.cjs");

async function ensureAffiliateSchema() {
  if (!pool) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS affiliate_clicks (
    id BIGSERIAL PRIMARY KEY,
    clicked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    country VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN',
    category VARCHAR(40) NOT NULL DEFAULT 'unknown',
    source VARCHAR(40) NOT NULL DEFAULT 'direct',
    campaign VARCHAR(80) NOT NULL DEFAULT 'unknown',
    placement VARCHAR(80) NOT NULL DEFAULT 'unknown',
    platform VARCHAR(30) NOT NULL DEFAULT 'chaturbate'
  )`);
  await pool.query("ALTER TABLE affiliate_clicks ALTER COLUMN country TYPE VARCHAR(16)");
  await pool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS platform VARCHAR(30) NOT NULL DEFAULT 'chaturbate'");
  await pool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS medium VARCHAR(80) NOT NULL DEFAULT 'unknown'");
  await pool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS content VARCHAR(120) NOT NULL DEFAULT ''");
  await pool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS device VARCHAR(32) NOT NULL DEFAULT 'unknown'");
  await pool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS click_id VARCHAR(128)");
  await pool.query("CREATE INDEX IF NOT EXISTS affiliate_clicks_click_id_idx ON affiliate_clicks(click_id)");
  await pool.query("CREATE INDEX IF NOT EXISTS affiliate_clicks_country_idx ON affiliate_clicks(country)");
  await pool.query("CREATE INDEX IF NOT EXISTS affiliate_clicks_clicked_at_idx ON affiliate_clicks(clicked_at)");
  await pool.query("CREATE INDEX IF NOT EXISTS affiliate_clicks_platform_idx ON affiliate_clicks(platform)");
}

// Run safe, additive migrations when the service starts rather than waiting for the first admin login.
ensureAffiliateSchema()
  .then(() => { if (pool) console.log("NightCamFinds affiliate attribution schema ready"); })
  .catch(err => console.error("NightCamFinds affiliate schema migration failed:", err.message));


function getJson(url) {
  return new Promise((resolve, reject) => {
    const transport = new URL(url).protocol === "http:" ? http : https;
    const req = transport.get(url, { headers: { "User-Agent": "NightCamFinds/1.0", "Accept": "application/json,text/plain,*/*" } }, res => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", chunk => { body += chunk; });
      res.on("end", () => {
        if (res.statusCode < 200 || res.statusCode >= 300) return reject(new Error(`Bonga API HTTP ${res.statusCode}: ${body.slice(0, 300)}`));
        try { resolve(JSON.parse(body)); } catch { reject(new Error(`Bonga API returned non-JSON: ${body.slice(0, 300)}`)); }
      });
    });
    req.setTimeout(10000, () => req.destroy(new Error("Bonga API timeout")));
    req.on("error", reject);
  });
}

function text(value) {
  return String(value ?? "").replace(/https?:\/\/\S+/gi, "").replace(/\s+/g, " ").trim();
}

function imageFrom(room) {
  const p = room.profile_images || room.images || {};
  if (typeof p === "string") return p;
  return p.profile_image || p.thumbnail_image_big || p.thumbnail_image_medium || p.thumbnail_image_small || p.thumbnail_image_big_live || p.thumbnail_image_medium_live || room.image_url || room.thumbnail || room.avatar || "";
}

function normalizeBonga(room) {
  const username = text(room.username || room.user_name || room.nickname || room.model || room.id);
  if (!username) return null;
  const rawGender = String(room.gender || room.sex || "").trim().toLowerCase();
  const gender = /^(?:trans|transgender|t)$/.test(rawGender) ? "trans"
    : /^(?:male|man|men|m)$/.test(rawGender) ? "male"
    : /^(?:female|woman|women|f)$/.test(rawGender) ? "female"
    : /^(?:couple|couples|c)$/.test(rawGender) ? "couples" : "";
  const rawCountry = String(room.homecountry || room.country || room.country_code || "").trim().toUpperCase();
  const country = isIso3166Alpha2(rawCountry) ? rawCountry : "";
  const viewers = Number(room.members_count ?? room.num_users ?? room.viewers ?? room.viewer_count ?? 0) || 0;
  const topic = cleanRoomTitle(text(room.chat_topic || room.room_subject || room.topic || (Array.isArray(room.tags) ? room.tags.join(", ") : room.tags)));
  const href = room.chat_url || room.direct_chat_url || room.room_url || room.url || "";
  return { id: `bongacams:${username}`, platform: "bongacams", platformName: "BongaCams", username, displayName: cleanRoomTitle(text(room.display_name || room.name || username)) || username, gender, country, countryName: country, location: text(room.hometown || room.location || room.homecountry), viewerCount: viewers, isLive: true, freshness: "FRESH", isHd: Boolean(room.hd_cam || room.hd || /\bhd\b/i.test(topic)), isNew: Boolean(room.is_new || room.new), image: imageFrom(room), roomSubject: topic, languages: text(room.primary_language || room.language || room.languages), href };
}

async function bongaRooms() {
  const api = process.env.BONGACAMS_API_BASE || "https://bngprm.com/promo.php";
  const query = new URLSearchParams({ c: BONGA_CAMPAIGN, type: "api", api_v: "1", limit: "10", api_type: "json" });
  const data = await getJson(`${api}?${query.toString()}`);
  const rows = Array.isArray(data) ? data : (data.results || data.rooms || data.data || data.models || []);
  const normalized = rows.map(normalizeBonga).filter(Boolean);
  const rooms = filterDisplayableRooms(normalized);
  console.log(`BongaCams API returned ${rooms.length} validated rooms`);
  return rooms;
}

function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.end(JSON.stringify(data));
}

function parseCookies(req) {
  return dashboardSession.parseCookies(req.headers.cookie);
}

function safeEqual(a, b) {
  const aa = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

function validDashboardSession(req) {
  return dashboardSession.isValidSession(req.headers.cookie, { secret: SESSION_SECRET, username: ADMIN_USER });
}

function rangeClause(incoming, column = "received_at") {
  const params = [];
  const where = [];
  const from = incoming.searchParams.get("from");
  const to = incoming.searchParams.get("to");
  if (from) { params.push(`${from}T00:00:00.000Z`); where.push(`${column} >= $${params.length}`); }
  if (to) { params.push(`${to}T23:59:59.999Z`); where.push(`${column} <= $${params.length}`); }
  return { params, where: where.length ? `WHERE ${where.join(" AND ")}` : "" };
}

async function dashboardStats(incoming) {
  if (!pool) throw new Error("Database is not configured");
  // Ensure analytics schema exists in the server that actually handles dashboard requests.
  await pool.query(`CREATE TABLE IF NOT EXISTS affiliate_clicks (
    id BIGSERIAL PRIMARY KEY,
    clicked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    country VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN',
    category VARCHAR(40) NOT NULL DEFAULT 'unknown',
    source VARCHAR(40) NOT NULL DEFAULT 'direct',
    campaign VARCHAR(80) NOT NULL DEFAULT 'unknown',
    placement VARCHAR(80) NOT NULL DEFAULT 'unknown',
    platform VARCHAR(30) NOT NULL DEFAULT 'chaturbate'
  )`);
  await pool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS platform VARCHAR(30) NOT NULL DEFAULT 'chaturbate'");
  await pool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS medium VARCHAR(80) NOT NULL DEFAULT 'unknown'");
  await pool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS content VARCHAR(120) NOT NULL DEFAULT ''");
  await pool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS device VARCHAR(32) NOT NULL DEFAULT 'unknown'");
  await pool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS click_id VARCHAR(128)");
  await pool.query("CREATE INDEX IF NOT EXISTS affiliate_clicks_click_id_idx ON affiliate_clicks(click_id)");

  const cb = rangeClause(incoming, "clicked_at");
  const internalTrafficExclusion = "COALESCE(is_owner_traffic,FALSE) IS FALSE AND LOWER(COALESCE(source, '')) <> 'test' AND LOWER(COALESCE(campaign, '')) NOT IN ('test_female_01', 'revshare_audit_01')";
  const businessClickWhere = cb.where ? cb.where + " AND " + internalTrafficExclusion : "WHERE " + internalTrafficExclusion;
  const conv = rangeClause(incoming, "received_at");
  await bongacash.ensureTable(pool);

  let cbClicks = 0;
  let bongaClicks = 0;
  try {
    const r = await pool.query(`SELECT platform, COUNT(*)::int AS clicks FROM affiliate_clicks ${businessClickWhere} GROUP BY platform`, cb.params);
    for (const row of r.rows) {
      if (String(row.platform).toLowerCase() === "bongacams") bongaClicks = Number(row.clicks || 0);
      if (String(row.platform).toLowerCase() === "chaturbate") cbClicks = Number(row.clicks || 0);
    }
  } catch {
    try {
      const legacyExclusion = "LOWER(COALESCE(source, '')) <> 'test' AND LOWER(COALESCE(campaign, '')) NOT IN ('test_female_01', 'revshare_audit_01') AND NOT EXISTS (SELECT 1 FROM affiliate_clicks owner_click WHERE owner_click.click_id=cb_clicks.click_id AND owner_click.is_owner_traffic IS TRUE)";
      const legacyWhere = cb.where ? cb.where + " AND " + legacyExclusion : "WHERE " + legacyExclusion;
      const r = await pool.query(`SELECT COUNT(*)::int AS clicks FROM cb_clicks ${legacyWhere}`, cb.params);
      cbClicks = Number(r.rows[0]?.clicks || 0);
    } catch {}
  }

  const bonga = await bongacash.stats(pool, incoming.searchParams.get("from"), incoming.searchParams.get("to"));
  let cbRegs = 0, cbPurchases = 0, cbEarnings = 0;
  const cbEarningsByCurrency = {};
  try {
    const testCallbackExclusion = invalidCallbackPredicate("cc");
    const ownerCallbackExclusion = "NOT EXISTS (SELECT 1 FROM affiliate_clicks owner_click WHERE owner_click.click_id=cc.click_id AND owner_click.is_owner_traffic IS TRUE)";
    const conversionWhere = conv.where ? conv.where + " AND NOT " + testCallbackExclusion + " AND " + ownerCallbackExclusion : "WHERE NOT " + testCallbackExclusion + " AND " + ownerCallbackExclusion;
    const conversionSql = [
      "SELECT UPPER(COALESCE(NULLIF(cc.currency,''),'UNSPECIFIED')) AS currency,",
      "COUNT(*) FILTER (WHERE LOWER(cc.conversion_type) IN ('tokens_signup-referral','ppr_signup-referral','revshare_signup-referral'))::int AS registrations,",
      "COUNT(*) FILTER (WHERE LOWER(cc.conversion_type)='revshare_purchase')::int AS purchases,",
      "COALESCE(SUM(cc.payout) FILTER (WHERE LOWER(cc.conversion_type) IN ('tokens_signup-referral','tokens_broadcaster-referral','ppr_signup-referral','ppr_broadcaster-referral','revshare_signup-referral','revshare_broadcaster-referral','revshare_purchase','revshare_webmaster-commission','revshare_payout-adjustment')),0)::numeric AS earnings",
      "FROM cb_conversions cc",
      conversionWhere,
      "GROUP BY 1"
    ].join(" ");
    const r = await pool.query(conversionSql, conv.params);
    for (const row of r.rows) {
      const currency = String(row.currency || "UNSPECIFIED").toUpperCase();
      const earnings = Number(row.earnings || 0);
      cbEarningsByCurrency[currency] = { earnings };
      cbRegs += Number(row.registrations || 0);
      cbPurchases += Number(row.purchases || 0);
      if (currency === "USD") cbEarnings = earnings;
    }
  } catch {}

  let cbTier1 = 0, bongaTier1 = 0;
  try {
    const r = await pool.query(`SELECT platform, country, COUNT(*)::int AS clicks FROM affiliate_clicks ${businessClickWhere} GROUP BY platform, country`, cb.params);
    for (const row of r.rows) {
      if (!isPriorityMarket(row.country)) continue;
      if (String(row.platform).toLowerCase() === "bongacams") bongaTier1 += Number(row.clicks || 0);
      if (String(row.platform).toLowerCase() === "chaturbate") cbTier1 += Number(row.clicks || 0);
    }
  } catch {}

  const totalClicks = cbClicks + bongaClicks;
  const now = new Date();
  const iso = d => d.toISOString().slice(0,10);
  const day = new URL(incoming); day.searchParams.set("from", iso(now)); day.searchParams.set("to", iso(now));
  const seven = new URL(incoming); const d7 = new Date(now); d7.setDate(d7.getDate()-6); seven.searchParams.set("from", iso(d7)); seven.searchParams.set("to", iso(now));
  const thirty = new URL(incoming); const d30 = new Date(now); d30.setDate(d30.getDate()-29); thirty.searchParams.set("from", iso(d30)); thirty.searchParams.set("to", iso(now));
  const countClicks = async u => {
    const x = rangeClause(u, "clicked_at");
    const where = x.where ? x.where + " AND " + internalTrafficExclusion : "WHERE " + internalTrafficExclusion;
    try { const r = await pool.query(`SELECT COUNT(*)::int AS clicks FROM affiliate_clicks ${where}`, x.params); return Number(r.rows[0]?.clicks || 0); } catch { return 0; }
  };

  const sources = {};
  const countries = {};
  const placements = {};
  const devices = {};
  try {
    const r = await pool.query(`SELECT platform, source, source_evidence, country, placement, device, COUNT(*)::int AS clicks
      FROM affiliate_clicks ${businessClickWhere}
      GROUP BY platform, source, source_evidence, country, placement, device`, cb.params);
    for (const row of r.rows) {
      const platform = String(row.platform || "unknown");
      const source = displaySource(row.source, row.source_evidence);
      const country = String(row.country || "UNKNOWN").toUpperCase();
      const placement = String(row.placement || "unknown");
      const device = String(row.device || "unknown");
      const clicks = Number(row.clicks || 0);
      sources[`${platform}:${source}`] = (sources[`${platform}:${source}`] || 0) + clicks;
      countries[country] = (countries[country] || 0) + clicks;
      placements[`${platform}:${placement}`] = (placements[`${platform}:${placement}`] || 0) + clicks;
      devices[device] = (devices[device] || 0) + clicks;
    }
  } catch (err) {
    // Keep dashboard operational if expanded metadata has not been migrated yet.
    try {
      const r = await pool.query(`SELECT platform, source, country, placement, COUNT(*)::int AS clicks
        FROM affiliate_clicks ${businessClickWhere}
        GROUP BY platform, source, country, placement`, cb.params);
      for (const row of r.rows) {
        const platform = String(row.platform || "unknown");
        const source = displaySource(row.source);
        const country = String(row.country || "UNKNOWN").toUpperCase();
        const placement = String(row.placement || "unknown");
        const clicks = Number(row.clicks || 0);
        sources[`${platform}:${source}`] = (sources[`${platform}:${source}`] || 0) + clicks;
        countries[country] = (countries[country] || 0) + clicks;
        placements[`${platform}:${placement}`] = (placements[`${platform}:${placement}`] || 0) + clicks;
      }
    } catch (inner) { console.error("Attribution aggregation unavailable:", inner.message); }
  }

  const combinedCountries = { ...countries };
  return {
    totalClicks,
    chaturbateClicks: cbClicks,
    bongacamsClicks: bongaClicks,
    tier1Clicks: cbTier1 + bongaTier1,
    bongaTier1Clicks: bongaTier1,
    today: await countClicks(day),
    week: await countClicks(seven),
    month: await countClicks(thirty),
    registrations: cbRegs,
    purchases: cbPurchases,
    earnings: cbEarnings,
    earningsByCurrency: cbEarningsByCurrency,
    bongacamsRegistrations: bonga.registrations,
    bongacamsPurchases: bonga.purchases,
    bongacamsEarnings: bonga.earnings,
    bongacamsPurchaseSpend: bonga.spend,
    bongacashTrackingVerified: false,
    platforms: { chaturbate: cbClicks, bongacams: bongaClicks },
    sources,
    countries: combinedCountries,
    placements,
    devices
  };
}

http.createServer = function routeDashboard(handler) {
  return originalCreateServer.call(http, async (req, res) => {
    const incoming = new URL(req.url, "http://localhost");
    // Provider-feed diagnostics are operational metadata, not part of the public room summary.
    // Keep ordinary /api/rooms requests public, but require the same admin session as dashboard APIs.
    if (guardProviderFeedDiagnostics({
      pathname: incoming.pathname,
      searchParams: incoming.searchParams,
      req,
      res,
      isValidSession: validDashboardSession,
      sendJson
    })) return;

    if (incoming.pathname === "/api/owner-traffic") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET" && req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed." });
      if (!pool || !SESSION_SECRET) return sendJson(res, 503, { error: "Owner traffic mode requires the database and dashboard session secret." });
      if (req.method === "POST" && !isSameOriginRequest(req.headers)) return sendJson(res, 403, { error: "Origin check failed." });
      let enabled;
      if (req.method === "POST") {
        if (!String(req.headers["content-type"] || "").toLowerCase().includes("application/json")) return sendJson(res, 415, { error: "Use application/json." });
        let body = "";
        for await (const chunk of req) { body += chunk; if (body.length > 1000) return sendJson(res, 413, { error: "Request too large." }); }
        let payload;
        try { payload = JSON.parse(body || "{}"); } catch { return sendJson(res, 400, { error: "Invalid JSON." }); }
        if (!payload || typeof payload.enabled !== "boolean") return sendJson(res, 400, { error: "enabled must be true or false." });
        enabled = payload.enabled;
      }
      try {
        const schema = await pool.query("SELECT to_regclass('public.affiliate_clicks') IS NOT NULL AS clicks_table, to_regclass('public.traffic_visits') IS NOT NULL AS visits_table, EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='affiliate_clicks' AND column_name='is_owner_traffic') AS clicks_column, EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='traffic_visits' AND column_name='is_owner_traffic') AS visits_column");
        const ready = schema.rows[0] && schema.rows[0].clicks_table && schema.rows[0].visits_table && schema.rows[0].clicks_column && schema.rows[0].visits_column;
        if (!ready) return sendJson(res, 503, { error: "Owner traffic migration 011 is not installed. No cookie was changed." });
        const secure = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https" || Boolean(req.socket && req.socket.encrypted);
        if (req.method === "POST") {
          const cookie = enabled
            ? ownerTrafficCookie.cookieHeader(ownerTrafficCookie.createOwnerCookie(SESSION_SECRET), secure, false)
            : ownerTrafficCookie.cookieHeader("", secure, true);
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Set-Cookie": [cookie, "ncf_visit_id=; Path=/; SameSite=Lax; Max-Age=0" + (secure ? "; Secure" : "")] });
          return res.end(JSON.stringify({ enabled, expiresInSeconds: enabled ? ownerTrafficCookie.DEFAULT_TTL_SECONDS : 0 }));
        }
        const token = parseCookies(req)[ownerTrafficCookie.COOKIE_NAME];
        return sendJson(res, 200, { enabled: ownerTrafficCookie.verifyOwnerCookie(token, SESSION_SECRET) });
      } catch (err) {
        console.error("Owner traffic control failed:", err.message);
        return sendJson(res, 500, { error: "Could not check owner traffic mode." });
      }
    }
    if (incoming.pathname === "/api/engage") {
      if (req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed." });
      if (!isSameOriginRequest(req.headers)) return sendJson(res, 403, { error: "Origin check failed." });
      if (!String(req.headers["content-type"] || "").toLowerCase().includes("application/json")) return sendJson(res, 415, { error: "Use application/json." });
      if (!pool) return sendJson(res, 503, { error: "Traffic engagement storage is not configured." });
      let body = "";
      for await (const chunk of req) { body += chunk; if (body.length > 2500) return sendJson(res, 413, { error: "Request too large." }); }
      let payload;
      try { payload = JSON.parse(body || "{}"); } catch { return sendJson(res, 400, { error: "Invalid JSON." }); }
      const validation = normalizeEvent(payload);
      if (validation.error) return sendJson(res, 400, { error: validation.error });
      const event = validation.value;
      if (!allowEngagement(event.visitId)) return sendJson(res, 429, { error: "Engagement event rate limit reached." });
      const cleanLabel = (value, fallback, max) => String(value || "").trim().replace(/[^a-z0-9._-]/gi, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, max) || fallback;
      const country = String(req.headers["cf-ipcountry"] || req.headers["x-vercel-ip-country"] || req.headers["cloudfront-viewer-country"] || req.headers["x-country-code"] || "UNKNOWN").trim().toUpperCase().match(/^(?!XX$)[A-Z]{2}$/)?.[0] || "UNKNOWN";
      const trafficClass = classifyUserAgent(req.headers["user-agent"]);
      const landingPath = String(payload.landingPath || event.pagePath).trim();
      const safeLandingPath = landingPath.startsWith("/") && !landingPath.startsWith("//") && landingPath.length <= 255 && !/[\\r\\n]/.test(landingPath) ? landingPath : event.pagePath;
      try {
        const visit = await pool.query(
          `INSERT INTO traffic_visits (visit_id,country,platform,source,medium,campaign,content,placement,landing_path,traffic_class,last_seen_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())
           ON CONFLICT (visit_id) DO UPDATE SET
             traffic_class = CASE
               WHEN traffic_visits.traffic_class = 'known_bot' OR EXCLUDED.traffic_class = 'known_bot' THEN 'known_bot'
               WHEN traffic_visits.traffic_class = 'suspected_bot' OR EXCLUDED.traffic_class = 'suspected_bot' THEN 'suspected_bot'
               ELSE 'unverified'
             END,
             last_seen_at=NOW()
           RETURNING traffic_class`,
          [event.visitId,country,cleanLabel(payload.platform,"unknown",30),cleanLabel(payload.source,"direct",40),cleanLabel(payload.medium,"unknown",80),cleanLabel(payload.campaign,"unknown",80),cleanLabel(payload.content,"",120),cleanLabel(payload.placement,"unknown",80),safeLandingPath,trafficClass]
        );
        const effectiveTrafficClass = visit.rows[0]?.traffic_class || trafficClass;
        // A page_view creates/refreshes the visit record but is not an engagement event.
        // This avoids changing the database event constraint or inflating engagement metrics.
        const saved = VISIT_EVENTS.has(event.eventType) ? { rowCount: 0 } : await pool.query(
          `INSERT INTO traffic_engagement_events (visit_id,event_type,page_path)
           SELECT $1,$2,$3 WHERE $4 = 'unverified'
           ON CONFLICT (visit_id,event_type,page_path) DO NOTHING RETURNING event_id`,
          [event.visitId,event.eventType,event.pagePath,effectiveTrafficClass]
        );
        return sendJson(res, 202, { accepted: true, visitRecorded: true, visitEvent: VISIT_EVENTS.has(event.eventType), eligibleForEngagementMetrics: effectiveTrafficClass === "unverified" && !VISIT_EVENTS.has(event.eventType), duplicate: saved.rowCount === 0, trafficClass: effectiveTrafficClass });
      } catch (err) {
        if (err.code === "42P01" || err.code === "42703") return sendJson(res, 503, { error: "Traffic quality database migration 006 is not installed. No production migration has been applied." });
        console.error("Traffic engagement failed:", err.message);
        return sendJson(res, 500, { error: "Could not record engagement." });
      }
    }
    if (incoming.pathname === "/api/traffic-quality-analytics") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed." });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      const bounds = nairobiWeekBounds();
      try {
        const visits = await pool.query(
          `SELECT traffic_class, COUNT(*)::int AS visits
           FROM traffic_visits WHERE COALESCE(is_owner_traffic,FALSE) IS FALSE AND first_seen_at >= $1 AND first_seen_at < $2
           GROUP BY traffic_class`, [bounds.from, bounds.toExclusive]
        );
        const engagement = await pool.query(
          `SELECT
             COUNT(DISTINCT e.visit_id) FILTER (
               WHERE e.event_type IN ('active_10s','scroll_50')
             )::int AS engaged_visits,
             COUNT(*) FILTER (
               WHERE e.event_type IN ('active_10s','scroll_50')
             )::int AS events,
             COUNT(DISTINCT e.visit_id) FILTER (
               WHERE e.event_type IN ('active_10s','scroll_50')
                 AND EXISTS (
                   SELECT 1 FROM affiliate_clicks c
                   WHERE c.visit_id=e.visit_id
                     AND c.clicked_at >= $1 AND c.clicked_at < $2
                 )
             )::int AS engaged_visits_with_affiliate_click,
             COUNT(*) FILTER (
               WHERE e.event_type IN (
                 'bonga_banner_loaded','bonga_banner_viewable',
                 'bonga_static_banner_loaded','bonga_static_banner_viewable',
                 'bonga_category_widget_loaded','bonga_category_widget_viewable'
               )
             )::int AS bonga_banner_events
           FROM traffic_engagement_events e
           JOIN traffic_visits v ON v.visit_id=e.visit_id
           WHERE e.occurred_at >= $1 AND e.occurred_at < $2
             AND v.traffic_class='unverified' AND COALESCE(v.is_owner_traffic,FALSE) IS FALSE`, [bounds.from, bounds.toExclusive]
        );
        const clickQuality = await pool.query(
          `SELECT CASE
                    WHEN c.is_bot IS TRUE OR c.bot_reason = 'known_bot_user_agent' THEN 'known_bot'
                    WHEN c.bot_reason = 'suspected_automation_user_agent' THEN 'suspected_bot'
                    WHEN v.traffic_class IN ('known_bot','suspected_bot','unverified') THEN v.traffic_class
                    ELSE 'unclassified'
                  END AS traffic_class,
                  CASE
                    WHEN c.visit_id IS NULL THEN 'missing_visit_id'
                    WHEN v.visit_id IS NULL THEN 'missing_visit_record'
                    ELSE 'linked'
                  END AS linkage_status,
                  COUNT(*)::int AS clicks
           FROM affiliate_clicks c
           LEFT JOIN traffic_visits v ON v.visit_id=c.visit_id
           WHERE c.clicked_at >= $1 AND c.clicked_at < $2 AND COALESCE(c.is_owner_traffic,FALSE) IS FALSE
           GROUP BY 1, 2`, [bounds.from, bounds.toExclusive]
        );
        const clickCounts = {};
        const unlinkedClickCounts = { missingVisitId: 0, missingVisitRecord: 0 };
        for (const row of clickQuality.rows) {
          clickCounts[row.traffic_class] = (clickCounts[row.traffic_class] || 0) + Number(row.clicks || 0);
          if (row.linkage_status === 'missing_visit_id') unlinkedClickCounts.missingVisitId += Number(row.clicks || 0);
          if (row.linkage_status === 'missing_visit_record') unlinkedClickCounts.missingVisitRecord += Number(row.clicks || 0);
        }
        const counts = Object.fromEntries(visits.rows.map(row => [row.traffic_class, Number(row.visits || 0)]));
        return sendJson(res, 200, {
          timezone: "Africa/Nairobi", from: bounds.from, toExclusive: bounds.toExclusive,
          knownBots: counts.known_bot || 0, suspectedBots: counts.suspected_bot || 0,
          unverifiedBrowserVisits: counts.unverified || 0,
          unverifiedEngagedVisits: Number(engagement.rows[0]?.engaged_visits || 0),
          engagementEvents: Number(engagement.rows[0]?.events || 0),
          engagedVisitsWithAffiliateClick: Number(engagement.rows[0]?.engaged_visits_with_affiliate_click || 0),
          bongaBannerEvents: Number(engagement.rows[0]?.bonga_banner_events || 0),
          trackedAffiliateRedirects: Object.values(clickCounts).reduce((sum, value) => sum + value, 0),
          knownBotAffiliateClicks: clickCounts.known_bot || 0,
          suspectedBotAffiliateClicks: clickCounts.suspected_bot || 0,
          unverifiedAffiliateClicks: clickCounts.unverified || 0,
          unclassifiedAffiliateClicks: clickCounts.unclassified || 0,
          clicksWithoutVisitId: unlinkedClickCounts.missingVisitId,
          clicksWithMissingVisitRecord: unlinkedClickCounts.missingVisitRecord,
          note: "Engaged visits count distinct unverified visit IDs with active_10s or scroll_50 signals only. BongaCash banner load/viewability telemetry is reported separately and is not counted as engagement. Engaged visits with affiliate clicks are distinct visit IDs with at least one tracked redirect in this reporting week. These signals are client-reported and do not prove a human visitor or a conversion. Affiliate redirects are not verified human clicks. Known and suspected automation are separated. New affiliate redirects store user-agent classification directly on the click record, including redirects without a visit ID. Older redirects without stored classification remain unclassified unless a linked visit record provides classification. Unclassified redirects are clicks without usable classification evidence. Most missing-visit-ID clicks may be legacy records from before visit tracking was introduced; they cannot be retrospectively classified. A missing visit record with an ID indicates a linkage issue that should be investigated."
        });
      } catch (err) {
        if (err.code === "42P01" || err.code === "42703") return sendJson(res, 503, { error: "Traffic quality database migration 006 is not installed. No production migration has been applied." });
        console.error("Traffic quality analytics failed:", err.message);
        return sendJson(res, 500, { error: "Could not load traffic quality analytics." });
      }
    }
    if (incoming.pathname === "/api/traffic-quality-since-cutoff") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed." });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      const cutoff = "2026-11-10T00:00:00.000Z";
      const threshold = normalizeSpikeThreshold(process.env.NCF_CLICK_SPIKE_THRESHOLD, 60);
      try {
        const result = await pool.query("SELECT c.is_bot, c.bot_reason, v.traffic_class AS visit_class, c.source, c.source_evidence, CASE WHEN c.visit_id IS NULL THEN 'missing_visit_id' WHEN v.visit_id IS NULL THEN 'missing_visit_record' ELSE 'linked' END AS linkage_status, COUNT(*)::int AS clicks FROM affiliate_clicks c LEFT JOIN traffic_visits v ON v.visit_id=c.visit_id WHERE c.clicked_at >= $1::timestamptz AND COALESCE(c.is_owner_traffic,FALSE) IS FALSE AND LEFT(LOWER(COALESCE(c.source, '')), 5) <> 'test_' AND LOWER(COALESCE(c.source, '')) <> 'test' AND LEFT(LOWER(COALESCE(c.campaign, '')), 5) <> 'test_' AND LOWER(COALESCE(c.campaign, '')) NOT IN ('test_female_01', 'revshare_audit_01') GROUP BY 1, 2, 3, 4, 5, 6", [cutoff]);
        const summary = { total: 0, knownBot: 0, suspectedBot: 0, notFlaggedAsBot: 0, clicksWithVisitId: 0, clicksWithoutVisitId: 0, clicksWithVisitRecord: 0, clicksWithMissingVisitRecord: 0, bySourceChannel: {} };
        for (const row of result.rows) {
          const clicks = Number(row.clicks || 0);
          summary.total += clicks;
          const classification = classifyClickEvidence({ isBot: row.is_bot, botReason: row.bot_reason, visitClass: row.visit_class });
          if (classification === "known_bot") summary.knownBot += clicks;
          else if (classification === "suspected_bot") summary.suspectedBot += clicks;
          else summary.notFlaggedAsBot += clicks;
          if (row.linkage_status === "linked") {
            summary.clicksWithVisitId += clicks;
            summary.clicksWithVisitRecord += clicks;
          } else if (row.linkage_status === "missing_visit_record") {
            summary.clicksWithVisitId += clicks;
            summary.clicksWithMissingVisitRecord += clicks;
          } else summary.clicksWithoutVisitId += clicks;
          const channel = classifySourceChannel(row.source, row.source_evidence);
          summary.bySourceChannel[channel] = (summary.bySourceChannel[channel] || 0) + clicks;
        }
        const spike = await pool.query("SELECT date_trunc('minute', clicked_at) AS minute, COUNT(*)::int AS clicks FROM affiliate_clicks WHERE clicked_at >= NOW() - INTERVAL '15 minutes' AND COALESCE(is_owner_traffic,FALSE) IS FALSE AND LEFT(LOWER(COALESCE(source, '')), 5) <> 'test_' AND LOWER(COALESCE(source, '')) <> 'test' AND LEFT(LOWER(COALESCE(campaign, '')), 5) <> 'test_' AND LOWER(COALESCE(campaign, '')) NOT IN ('test_female_01', 'revshare_audit_01') GROUP BY 1 ORDER BY clicks DESC LIMIT 1");
        const peakMinute = spike.rows[0] || null;
        const peakClicksPerMinute = Number(peakMinute?.clicks || 0);
        const alertActive = peakClicksPerMinute >= threshold;
        const now = Date.now();
        if (alertActive && now - lastTrafficSpikeAlertAt >= 10 * 60 * 1000) {
          console.warn(JSON.stringify({ event: "affiliate_click_spike", threshold, peakClicksPerMinute, windowMinutes: 15 }));
          lastTrafficSpikeAlertAt = now;
        }
        return sendJson(res, 200, { cutoff, timezone: "UTC", ...summary, botSharePercent: summary.total ? Math.round(((summary.knownBot + summary.suspectedBot) / summary.total) * 10000) / 100 : 0, spike: { active: alertActive, threshold, peakClicksPerMinute, peakMinute: peakMinute?.minute || null, windowMinutes: 15 }, note: "Reporting includes recorded affiliate redirects since 10 November 2026 00:00 UTC. Not flagged as bot is not human verification. Suspected automation is shown separately and is not silently counted as confirmed bot traffic. Source channels are normalized reporting groups; URL-provided source labels are self-reported. Rows labelled test are excluded, but this is not an owner-cookie mechanism." });
      } catch (err) {
        if (err.code === "42P01" || err.code === "42703") return sendJson(res, 503, { error: "Traffic reporting requires the existing affiliate click and traffic-quality schema." });
        console.error("Traffic reporting since cutoff failed:", err.message);
        return sendJson(res, 500, { error: "Could not load traffic reporting since cutoff." });
      }
    }
    if (incoming.pathname === "/api/provider-attribution-health") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed." });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      const queries = providerHealth.buildQueries(Object.fromEntries(incoming.searchParams.entries()));
      if (queries.error) return sendJson(res, 400, { error: queries.error });
      try {
        const [callbacks, clicks, orphans] = await Promise.all([
          pool.query(queries.callbacks.text, queries.callbacks.params),
          pool.query(queries.clicks.text, queries.clicks.params),
          pool.query(queries.orphans.text, queries.orphans.params)
        ]);
        const c = callbacks.rows[0] || {};
        const byPlatform = { chaturbate: 0, bongacams: 0, other: 0 };
        const clickTracking = {
          chaturbate: { clicks: 0, clickIdsGenerated: 0, clicksWithoutClickId: 0, localLedgerEntries: 0, orphanedLedgerEntries: 0 },
          bongacams: { clicks: 0, clickIdsGenerated: 0, clicksWithoutClickId: 0, localLedgerEntries: 0, orphanedLedgerEntries: 0 },
          other: { clicks: 0, clickIdsGenerated: 0, clicksWithoutClickId: 0, localLedgerEntries: 0, orphanedLedgerEntries: 0 }
        };
        for (const row of clicks.rows) {
          const platform = String(row.platform || "").toLowerCase();
          const count = Number(row.clicks || 0);
          const key = Object.prototype.hasOwnProperty.call(clickTracking, platform) ? platform : "other";
          byPlatform[key] += count;
          clickTracking[key].clicks += count;
          clickTracking[key].clickIdsGenerated += Number(row.click_ids_generated || 0);
          clickTracking[key].clicksWithoutClickId += Number(row.clicks_without_click_id || 0);
          clickTracking[key].localLedgerEntries += Number(row.local_ledger_entries || 0);
        }
        for (const row of orphans.rows) {
          const platform = String(row.platform || "").toLowerCase();
          const key = Object.prototype.hasOwnProperty.call(clickTracking, platform) ? platform : "other";
          clickTracking[key].orphanedLedgerEntries += Number(row.orphaned_ledger_entries || 0);
        }
        for (const entry of Object.values(clickTracking)) {
          entry.clickIdsMissingFromLedger = Math.max(0, entry.clickIdsGenerated - entry.localLedgerEntries);
          entry.ledgerCoveragePercent = entry.clickIdsGenerated > 0
            ? Math.round((entry.localLedgerEntries / entry.clickIdsGenerated) * 10000) / 100
            : null;
        }
        return sendJson(res, 200, {
          callbacks: {
            total: Number(c.total || 0), real: Number(c.real || 0), test: Number(c.test || 0),
            invalidCallbacks: Number(c.invalid_callback || 0),
            matched: Number(c.matched || 0), missingClickId: Number(c.missing_click_id || 0),
            clickIdNotFound: Number(c.click_id_not_found || 0)
          },
          clicks: byPlatform,
          clickTracking,
          filters: queries.filters,
          timezone: "UTC",
          notes: {
            chaturbate: "Callback counts describe received postback rows, not verified cash received. A matched callback must return the exact NightCamFinds click ID. Local click-ledger coverage is shown separately from partner acceptance.",
            bongacash: "Automatic BongaCash postbacks are disabled. The current model-specific Direct Link carries the campaign and model name but does not pass the locally generated click ID. BongaCash's public FAQ points affiliates to account-specific Promo Tools but does not document a unique click-ID parameter or callback macro. Do not append guessed parameters; use manual daily reconciliation until BongaCash confirms the exact inbound tracking field and outbound callback macros."
          },
          bongacashPostback: { enabled: false, clickIdPassThroughConfigured: false, reconciliation: "manual" }
        });
      } catch (err) {
        if (err.code === "42P01" || err.code === "42703") return sendJson(res, 503, { error: "Attribution health requires the existing affiliate click and Chaturbate conversion tables." });
        console.error("Provider attribution health failed:", err.message);
        return sendJson(res, 500, { error: "Could not load provider attribution health." });
      }
    }
    if (incoming.pathname === "/api/campaign-performance") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed." });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      const query = campaignPerformance.buildQuery(Object.fromEntries(incoming.searchParams.entries()));
      if (query.error) return sendJson(res, 400, { error: query.error });
      try {
        const result = await pool.query(query.text, query.params);
        return sendJson(res, 200, {
          rows: result.rows.map(row => ({
            country: row.country,
            platform: row.platform,
            source: row.source,
            campaign: row.campaign,
            clicks: Number(row.clicks || 0)
          })),
          filters: query.filters,
          truncated: result.rows.length === 2000,
          timezone: "UTC",
          note: "Recorded affiliate redirects grouped by country, platform, source and campaign. These are not verified human visitors or confirmed conversions."
        });
      } catch (err) {
        if (err.code === "42P01" || err.code === "42703") return sendJson(res, 503, { error: "Campaign performance report requires the existing affiliate click attribution columns." });
        console.error("Campaign performance analytics failed:", err.message);
        return sendJson(res, 500, { error: "Could not load campaign performance." });
      }
    }
    if (incoming.pathname === "/api/traffic-revenue-performance") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed." });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      const query = trafficRevenuePerformance.buildQuery(Object.fromEntries(incoming.searchParams.entries()));
      if (query.error) return sendJson(res, 400, { error: query.error });
      try {
        const clicks = await pool.query(query.text, query.params.clicks);
        return sendJson(res, 200, {
          rows: clicks.rows.map(row => ({
            country: row.country,
            platform: row.platform,
            source: row.source,
            campaign: row.campaign,
            clicks: Number(row.clicks || 0),
            clicksWithVisitId: Number(row.clicks_with_visit_id || 0),
            clicksWithoutVisitId: Number(row.clicks_without_visit_id || 0),
            knownBotClicks: Number(row.known_bot_clicks || 0),
            suspectedBotClicks: Number(row.suspected_bot_clicks || 0),
            unverifiedNotFlaggedClicks: Number(row.unverified_not_flagged_clicks || 0),
            unclassifiedClicks: Number(row.unclassified_clicks || 0),
            visits: Number(row.visits || 0),
            engagedVisits: Number(row.engaged_visits || 0),
            visitsWithAffiliateClick: Number(row.visits_with_affiliate_click || 0),
            matchedConversions: Number(row.matched_conversions || 0),
            conversionRate: Number(row.clicks || 0) > 0 ? Number(row.matched_conversions || 0) / Number(row.clicks) : 0,
            reportedPayoutsByCurrency: row.reported_payouts_by_currency || {}
          })),
          filters: query.filters,
          dateBasis: "click_date_visit_first_seen_conversion_received_at_africa_nairobi",
          truncated: clicks.rows.length === 2000,
          timezone: "Africa/Nairobi",
          note: "Visits are grouped by first-seen date, affiliate redirects by click date and Chaturbate callbacks by received date. Raw recorded redirects are preserved. Known and suspected bot clicks are separate; unverifiedNotFlaggedClicks means clicks with a linked unverified visit and no stored bot flag, not verified humans. Unclassified clicks lack a linked visit record and are not included in that unverified count. Engaged visits are distinct unverified visit IDs with active_10s or scroll_50 signals. Visits with affiliate redirects are distinct visit IDs with at least one linked redirect. Redirects are not verified human clicks. Only non-test Chaturbate postback events with a stored matched click ID are attributed to campaign groups. BongaCams earnings remain manually reconciled and are not assigned to campaigns. Payouts remain separated by currency and are provider-reported, not verified cash received."
        });
      } catch (err) {
        if (err.code === "42P01" || err.code === "42703") return sendJson(res, 503, { error: "Traffic-to-revenue report requires the existing affiliate click and Chaturbate conversion attribution tables." });
        console.error("Traffic-to-revenue performance failed:", err.message);
        return sendJson(res, 500, { error: "Could not load traffic-to-revenue performance." });
      }
    }
    if (incoming.pathname === "/api/organic-landing-revenue") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed." });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      const query = organicLandingRevenue.buildQuery(Object.fromEntries(incoming.searchParams.entries()));
      if (query.error) return sendJson(res, 400, { error: query.error });
      try {
        const result = await pool.query(query.text, query.params);
        return sendJson(res, 200, {
          rows: result.rows.map(row => ({
            landingPath: row.landing_path || "unknown",
            category: row.category || "unknown",
            country: row.country || "UNKNOWN",
            platform: row.platform || "unknown",
            source: row.source || "unknown",
            campaign: row.campaign || "unknown",
            clicks: Number(row.clicks || 0),
            visits: Number(row.visits || 0),
            engagedVisits: Number(row.engaged_visits || 0),
            knownBotClicks: Number(row.known_bot_clicks || 0),
            suspectedBotClicks: Number(row.suspected_bot_clicks || 0),
            unverifiedNotFlaggedClicks: Number(row.unverified_not_flagged_clicks || 0),
            unclassifiedClicks: Number(row.unclassified_clicks || 0),
            matchedConversions: Number(row.matched_conversions || 0),
            reportedPayoutsByCurrency: row.reported_payouts_by_currency || {}
          })),
          filters: query.filters,
          dateBasis: query.dateBasis,
          truncated: result.rows.length === 2000,
          timezone: "Africa/Nairobi",
          note: "Landing pages are taken from the original stored landing_path on affiliate clicks and visits. Category is attributed from the affiliate click and its matched Chaturbate conversion; traffic_visits does not store category, so visit counts are explicitly grouped as unknown category rather than inferred. Only matched, non-test Chaturbate postbacks with a stored click ID are attributed to a landing page and category. Payouts are provider-reported, not verified cash received, and currencies are kept separate. BongaCash earnings remain manual and are not automatically attributed to landing pages. Clicks are redirects, not verified human visits; known bots, suspected bots, unverified-not-flagged and unclassified clicks remain separate."
        });
      } catch (err) {
        if (err.code === "42P01" || err.code === "42703") return sendJson(res, 503, { error: "Organic landing-page reporting requires the existing affiliate click, traffic visit and Chaturbate conversion attribution columns." });
        console.error("Organic landing-page revenue report failed:", err.message);
        return sendJson(res, 500, { error: "Could not load organic landing-page revenue." });
      }
    }
    if (incoming.pathname === "/api/telegram-campaign-performance") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed." });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      const query = telegramCampaignPerformance.buildQuery(Object.fromEntries(incoming.searchParams.entries()));
      if (query.error) return sendJson(res, 400, { error: query.error });
      try {
        const result = await pool.query(query.text, query.params);
        const rows = result.rows.filter(row => classifySourceChannel(row.source, "url_parameter") === "social_telegram");
        return sendJson(res, 200, {
          rows: rows.map(row => ({
            country: row.country,
            source: row.source,
            sourceChannel: "social_telegram",
            medium: row.medium,
            campaign: row.campaign,
            content: row.content,
            clicks: Number(row.clicks || 0),
            chaturbateClicks: Number(row.chaturbate_clicks || 0),
            bongacamsClicks: Number(row.bongacams_clicks || 0),
            knownBotClicks: Number(row.known_bot_clicks || 0),
            suspectedBotClicks: Number(row.suspected_bot_clicks || 0),
            unclassifiedClicks: Number(row.unclassified_clicks || 0),
            visits: Number(row.visits || 0),
            engagedVisits: Number(row.engaged_visits || 0),
            visitsWithAffiliateClick: Number(row.visits_with_affiliate_click || 0),
            matchedConversions: Number(row.matched_conversions || 0),
            reportedPayoutsByCurrency: row.reported_payouts_by_currency || {}
          })),
          filters: query.filters,
          truncated: result.rows.length === 2000,
          timezone: "UTC",
          note: "Telegram rows are grouped by country, campaign and UTM content label. Redirects are separated by Chaturbate and BongaCams. Visit totals are grouped at the campaign-content level, not assigned to an individual platform. Known bots, suspected bots and unclassified clicks are separate. UTM labels are self-reported. Only matched Chaturbate postbacks produce conversion and payout attribution. BongaCash revenue remains manual and is not automatically attributable to a Telegram group."
        });
      } catch (err) {
        if (err.code === "42P01" || err.code === "42703") return sendJson(res, 503, { error: "Telegram campaign reporting requires the existing affiliate click, traffic visit and Chaturbate conversion tables." });
        console.error("Telegram campaign performance failed:", err.message);
        return sendJson(res, 500, { error: "Could not load Telegram campaign performance." });
      }
    }
    if (incoming.pathname === "/api/unmatched-chaturbate-callbacks") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed." });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      const from = incoming.searchParams.get("from") || "";
      const to = incoming.searchParams.get("to") || "";
      const validDate = value => !value || /^\d{4}-\d{2}-\d{2}$/.test(value);
      if (!validDate(from) || !validDate(to) || (from && to && from > to)) {
        return sendJson(res, 400, { error: "Invalid reporting date range." });
      }
      const query = buildUnmatchedCallbackDiagnosticsQuery({ from, to, limit: 50 });
      try {
        const result = await pool.query(query.text, query.params);
        const total = Number(result.rows[0]?.total_in_range || 0);
        return sendJson(res, 200, {
          rows: toSafeDiagnosticRows(result.rows),
          total,
          returned: result.rows.length,
          truncated: total > result.rows.length,
          limit: query.limit,
          filters: { from: from || null, to: to || null },
          timezone: "UTC",
          privacy: "Click IDs, transaction IDs, raw callback payloads, secrets and payout values are never returned."
        });
      } catch (err) {
        if (err.code === "42P01" || err.code === "42703") return sendJson(res, 503, { error: "Unmatched callback diagnostics require the existing Chaturbate conversion and click-ledger schema." });
        console.error("Unmatched Chaturbate callback diagnostics failed:", err.message);
        return sendJson(res, 500, { error: "Could not load unmatched callback diagnostics." });
      }
    }
    if (incoming.pathname === "/api/affiliate-conversion-health") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed." });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      const cbRange = rangeClause(incoming, "cc.received_at");
      const bongaRange = rangeClause(incoming, "report_date");
      try {
        const invalid = invalidCallbackPredicate("cc");
        const unresolvedMacro = unresolvedMacroPredicate("cc");
        const unsupportedType = unsupportedEventTypePredicate("cc");
        const callbackSql = [
          "SELECT COUNT(*)::int AS total_events,",
          "COUNT(*) FILTER (WHERE NOT " + invalid + ")::int AS eligible_events,",
          "COUNT(*) FILTER (WHERE NOT " + invalid + " AND cc.matched_click IS TRUE)::int AS matched_events,",
          "COUNT(*) FILTER (WHERE NOT " + invalid + " AND cc.matched_click IS NOT TRUE)::int AS unmatched_events,",
          "COUNT(*) FILTER (WHERE NOT " + invalid + " AND (cc.click_id IS NULL OR BTRIM(cc.click_id) = ''))::int AS missing_click_id,",
          "COUNT(*) FILTER (WHERE NOT " + unresolvedMacro + " AND " + unsupportedType + ")::int AS unsupported_event_types,",
          "COUNT(*) FILTER (WHERE " + unresolvedMacro + ")::int AS unresolved_macro_events",
          "FROM cb_conversions cc",
          cbRange.where
        ].filter(Boolean).join(" ");
        const callbackResult = await pool.query(callbackSql, cbRange.params);
        let reconciliation = { schemaReady: true, daysReported: 0, latestReportDate: null };
        try {
          const bongaSql = [
            "SELECT COUNT(*)::int AS days_reported, MAX(report_date)::text AS latest_report_date",
            "FROM bongacash_daily_reconciliation",
            bongaRange.where
          ].filter(Boolean).join(" ");
          const bongaResult = await pool.query(bongaSql, bongaRange.params);
          reconciliation.daysReported = Number(bongaResult.rows[0]?.days_reported || 0);
          reconciliation.latestReportDate = bongaResult.rows[0]?.latest_report_date || null;
        } catch (err) {
          if (err.code === "42P01") reconciliation = { schemaReady: false, daysReported: 0, latestReportDate: null };
          else throw err;
        }
        const row = callbackResult.rows[0] || {};
        const health = buildAffiliateConversionHealth({
          postbackSecretConfigured: Boolean(String(process.env.CB_POSTBACK_SECRET || "").trim()),
          callbackCounts: {
            totalEvents: row.total_events,
            eligibleEvents: row.eligible_events,
            matchedEvents: row.matched_events,
            unmatchedEvents: row.unmatched_events,
            missingClickId: row.missing_click_id,
            unsupportedEventTypes: row.unsupported_event_types,
            unresolvedMacroEvents: row.unresolved_macro_events
          },
          reconciliation
        });
        return sendJson(res, 200, {
          ...health,
          filters: { from: incoming.searchParams.get("from") || null, to: incoming.searchParams.get("to") || null },
          timezone: "UTC",
          note: "Health indicators describe stored callback and manual reconciliation records. A configured secret does not prove Chaturbate is sending valid callbacks; reported earnings are not proof of payment."
        });
      } catch (err) {
        if (err.code === "42P01" || err.code === "42703") return sendJson(res, 503, { error: "Affiliate conversion health requires the existing Chaturbate conversion and attribution schema." });
        console.error("Affiliate conversion health failed:", err.message);
        return sendJson(res, 500, { error: "Could not load affiliate conversion health." });
      }
    }
    if (incoming.pathname === "/api/conversion-revenue") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed." });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      const query = conversionRevenue.buildQuery(Object.fromEntries(incoming.searchParams.entries()));
      if (query.error) return sendJson(res, 400, { error: query.error });
      try {
        const result = await pool.query(query.text, query.params);
        return sendJson(res, 200, {
          rows: result.rows.map(row => ({
            country: row.country,
            platform: row.platform,
            source: row.source,
            campaign: row.campaign,
            conversionType: row.conversion_type,
            eventClass: row.event_class,
            currency: row.currency,
            matchStatus: row.match_status,
            isTest: Boolean(row.is_test),
            conversions: Number(row.conversions || 0),
            matchedConversions: Number(row.matched_conversions || 0),
            unmatchedConversions: Number(row.unmatched_conversions || 0),
            reportedPayout: String(row.reported_payout || "0"),
            reportedSpend: String(row.reported_spend || "0")
          })),
          filters: query.filters,
          dateBasis: query.dateBasis,
          truncated: result.rows.length === 2000,
          timezone: "UTC",
          note: "Chaturbate postback events only. Payouts remain separated by currency. Matched means the stored postback was linked to a tracked click ID. BongaCash manual daily reconciliation is displayed separately and is not included in this event report."
        });
      } catch (err) {
        if (err.code === "42P01" || err.code === "42703") return sendJson(res, 503, { error: "Conversion report requires the existing Chaturbate postback tables and click attribution schema." });
        console.error("Conversion revenue report failed:", err.message);
        return sendJson(res, 500, { error: "Could not load conversion and revenue report." });
      }
    }
    if (incoming.pathname === "/api/click-origins") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed." });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      const parsed = clickOrigins.parseFilters(incoming.searchParams);
      if (parsed.error) return sendJson(res, 400, { error: parsed.error });
      try {
        const query = clickOrigins.buildQuery(parsed.value);
        const result = await pool.query(query.text, query.params);
        return sendJson(res, 200, {
          rows: result.rows.map(row => ({
            date: String(row.date).slice(0, 10),
            country: row.country,
            platform: row.platform,
            category: row.category,
            source: row.source,
            sourceChannel: classifySourceChannel(row.source, row.source_evidence),
            sourceEvidence: row.source_evidence,
            medium: row.medium,
            campaign: row.campaign,
            content: row.content,
            placement: row.placement,
            landingPath: row.landing_path,
            device: row.device,
            clicks: Number(row.clicks || 0)
          })),
          filters: parsed.value,
          truncated: result.rows.length === 2000,
          timezone: "UTC",
          note: "These are recorded affiliate redirects, not verified human visitors or confirmed conversions. Source evidence identifies whether the source label came from URL parameters, a browser-reported referrer, first-party stored attribution, or is unknown. URL parameters are self-reported; legacy rows predate evidence capture."
        });
      } catch (err) {
        if (err.code === "42P01" || err.code === "42703") return sendJson(res, 503, { error: "Click origins report requires the existing affiliate click attribution columns." });
        console.error("Click origins analytics failed:", err.message);
        return sendJson(res, 500, { error: "Could not load click origins report." });
      }
    }
    if (incoming.pathname === "/api/individual-click-trace") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed." });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      const individualClickTrace = require("./src/services/individual-click-trace.cjs");
      const parsed = individualClickTrace.parseFilters(incoming.searchParams);
      if (parsed.error) return sendJson(res, 400, { error: parsed.error });
      try {
        const query = individualClickTrace.buildQuery(parsed.value);
        const result = await pool.query(query.text, query.params);
        return sendJson(res, 200, {
          rows: result.rows.map(individualClickTrace.mapRow),
          filters: parsed.value,
          limit: parsed.value.limit,
          truncated: result.rows.length === parsed.value.limit,
          timezone: "UTC",
          note: "Each row is one NightCamFinds affiliate redirect. Source and campaign tags may be self-reported URL parameters. Country is proxy-supplied. No raw IP address, full user-agent, or raw referrer URL is stored or exposed. Missing historical values are shown as unknown or unclassified."
        });
      } catch (err) {
        if (err.code === "42P01" || err.code === "42703") return sendJson(res, 503, { error: "Individual click trace requires the existing traffic-quality and click-attribution migrations." });
        console.error("Individual click trace failed:", err.message);
        return sendJson(res, 500, { error: "Could not load individual click trace." });
      }
    }
    if (incoming.pathname === "/api/repeated-click-intelligence") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed." });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      const parsed = repeatedClickIntelligence.parseFilters(incoming.searchParams);
      if (parsed.error) return sendJson(res, 400, { error: parsed.error });
      const filters = parsed.value;
      if (!filters.from && !filters.to) filters.from = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
      try {
        const query = repeatedClickIntelligence.buildQuery(filters);
        const result = await pool.query(query.text, query.params);
        return sendJson(res, 200, {
          ...repeatedClickIntelligence.summarize(result.rows),
          filters,
          thresholds: query.thresholds,
          timezone: "UTC",
          truncated: result.rows.length === 500,
          note: "Repeated-click anomalies are statistical signals, not proof of bots or malicious intent. High burst means at least 8 redirects for one visit ID in a minute; repeated means at least 40 in an hour. Owner traffic and clicks without visit IDs are excluded. Raw affiliate click records and existing revenue totals are unchanged. Historical click timestamps are grouped into UTC minute and hour buckets."
        });
      } catch (err) {
        if (err.code === "42P01" || err.code === "42703") return sendJson(res, 503, { error: "Repeated-click intelligence requires the existing affiliate click attribution schema." });
        console.error("Repeated-click intelligence failed:", err.message);
        return sendJson(res, 500, { error: "Could not load repeated-click intelligence." });
      }
    }
    if (incoming.pathname === "/api/recent-room-clicks") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET") return sendJson(res, 405, { error: "Method not allowed." });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      const platform = String(incoming.searchParams.get("platform") || "ALL").trim().toLowerCase();
      if (!["all", "chaturbate", "bongacams"].includes(platform)) return sendJson(res, 400, { error: "Platform must be ALL, chaturbate or bongacams." });
      const rawLimit = incoming.searchParams.get("limit");
      const limit = rawLimit === null ? 50 : Number(rawLimit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return sendJson(res, 400, { error: "Limit must be a whole number from 1 to 100." });
      const params = [];
      const platformClause = platform === "all" ? "" : (params.push(platform), " AND LOWER(platform) = $" + params.length);
      params.push(limit);
      try {
        const result = await pool.query(
          "SELECT clicked_at, country, category, LOWER(platform) AS platform, source, source_evidence, campaign, placement, content, landing_path, click_id FROM affiliate_clicks WHERE COALESCE(is_owner_traffic,FALSE) IS FALSE AND (LOWER(content) LIKE 'room-%' OR LOWER(content) LIKE '%:room-%')" + platformClause + " ORDER BY clicked_at DESC, id DESC LIMIT $" + params.length,
          params
        );
        return sendJson(res, 200, {
          rows: result.rows.map(row => ({
            clickedAt: row.clicked_at,
            country: row.country,
            category: row.category,
            platform: row.platform,
            source: row.source_evidence === "legacy" && String(row.source || "").toLowerCase() === "direct" ? "unknown" : row.source,
            sourceEvidence: row.source_evidence || "legacy",
            campaign: row.campaign,
            placement: row.placement,
            room: (String(row.content || "").match(/(?:^|:)room-([a-z0-9_-]{1,64})(?::|$)/i) || [])[1] || "",
            landingPath: row.landing_path || null,
            clickId: row.click_id || null
          })),
          limit,
          timezone: "UTC",
          note: "Recent room-level affiliate redirects only. These are recorded clicks, not verified human visitors or confirmed conversions. No IP address or raw user-agent data is exposed."
        });
      } catch (err) {
        if (err.code === "42P01" || err.code === "42703") return sendJson(res, 503, { error: "Recent room clicks require the current affiliate click attribution schema." });
        console.error("Recent room click report failed:", err.message);
        return sendJson(res, 500, { error: "Could not load recent room clicks." });
      }
    }
    // Delegate to server.js so the canonical feed-health response is not shadowed here.
    if (incoming.pathname === "/api/health") return handler(req, res);

    if (incoming.pathname === "/telegram-campaigns.html") {
      if (!validDashboardSession(req)) {
        res.writeHead(302, { "Location": "/dashboard", "Cache-Control": "no-store" });
        return res.end();
      }
      const html = fs.readFileSync(path.join(__dirname, "public", "telegram-campaigns.html"), "utf8");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      return res.end(html);
    }
    if (incoming.pathname === "/dashboard" || incoming.pathname === "/dashboard/") {
      const html = fs.readFileSync(path.join(__dirname, "public", "dashboard.html"), "utf8");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
      return res.end(html);
    }
    if (incoming.pathname === "/api/bonga-rooms") {
      try { return sendJson(res, 200, { rooms: await bongaRooms(), platform: "bongacams" }); }
      catch (err) { console.error("BongaCams feed error:", err.message); return sendJson(res, 502, { rooms: [], platform: "bongacams", error: err.message }); }
    }
    if (incoming.pathname === "/api/bongacash/postback") {
      if (req.method !== "GET") return sendJson(res, 405, { error: "GET required." });
      if (process.env.BONGACASH_POSTBACK_ENABLED !== "true") return sendJson(res, 503, { error: "BongaCash automatic postbacks are not enabled yet." });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      try {
        const result = await bongacash.save(pool, incoming.searchParams);
        return sendJson(res, 200, { ok: true, duplicate: result.duplicate });
      } catch (error) {
        const reason = String(error.message || "");
        const status = reason === "unmatched_click_id" ? 404
          : ["missing_click_id","missing_transaction_id","missing_payout","invalid_payout","invalid_amount","invalid_currency","unsupported_event_type"].includes(reason) ? 400
          : 503;
        console.warn(JSON.stringify({ event: "bongacash_postback_rejected", reason: reason.slice(0, 64) }));
        return sendJson(res, status, { ok: false, error: status === 503 ? "Postback could not be stored." : reason });
      }
    }
    if (incoming.pathname === "/api/country-platform-settings") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (req.method !== "GET" && req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed." });
      if (req.method === "POST") {
        if (!isSameOriginRequest(req.headers)) return sendJson(res, 403, { error: "Origin check failed." });
        if (!String(req.headers["content-type"] || "").toLowerCase().includes("application/json")) return sendJson(res, 415, { error: "Use application/json." });
      }
      let payload;
      if (req.method === "POST") {
        let body = "";
        for await (const chunk of req) { body += chunk; if (body.length > 12000) return sendJson(res, 413, { error: "Request too large." }); }
        try { payload = JSON.parse(body || "{}"); } catch { return sendJson(res, 400, { error: "Invalid JSON." }); }
        const validation = validateCountryPlatformPayload(payload);
        if (validation.error) return sendJson(res, 400, { error: validation.error });
      }
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      try {
        if (req.method === "GET") {
          const result = await pool.query("SELECT country_code, preferred_platform, status, hypothesis, approved_at, updated_at FROM country_platform_settings WHERE country_code = ANY($1::char(2)[]) ORDER BY country_code", [["US","GB","CA","AU","DE","FR","NL"]]);
          const byCountry = Object.fromEntries(result.rows.map(row => [String(row.country_code).trim(), row]));
          return sendJson(res, 200, { settings: ["US","GB","CA","AU","DE","FR","NL"].map(country => byCountry[country] || { country_code: country, preferred_platform: null, status: "hypothesis", hypothesis: "", approved_at: null, notConfigured: true }) });
        }
        const { country, platform, action, hypothesis, status } = payload ? validateCountryPlatformPayload(payload).value : {};
        const approvedAt = action === "approve" ? new Date() : null;
        const saved = await pool.query(
          `INSERT INTO country_platform_settings (country_code, preferred_platform, status, hypothesis, approved_at, updated_by, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,NOW())
           ON CONFLICT (country_code) DO UPDATE SET preferred_platform=EXCLUDED.preferred_platform,status=EXCLUDED.status,
             hypothesis=EXCLUDED.hypothesis,approved_at=EXCLUDED.approved_at,updated_by=EXCLUDED.updated_by,updated_at=NOW()
           RETURNING country_code,preferred_platform,status,hypothesis,approved_at,updated_at`,
          [country, platform, status, hypothesis, approvedAt, ADMIN_USER]
        );
        return sendJson(res, 200, { setting: saved.rows[0] });
      } catch (err) {
        if (err.code === "42P01") return sendJson(res, 503, { error: "Country settings schema is not installed. Production migration has not been applied." });
        console.error("Country platform settings failed:", err.message);
        return sendJson(res, 500, { error: "Could not process country settings." });
      }
    }
    if (incoming.pathname === "/api/bongacash-reconciliation") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      if (!pool) return sendJson(res, 503, { error: "Database is not configured." });
      if (req.method !== "GET" && req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed." });
      if (req.method === "POST") {
        if (!isSameOriginRequest(req.headers)) return sendJson(res, 403, { error: "Origin check failed." });
        if (!String(req.headers["content-type"] || "").toLowerCase().includes("application/json")) return sendJson(res, 415, { error: "Use application/json." });
      }
      try {
        if (req.method === "POST") {
          let body = "";
          for await (const chunk of req) { body += chunk; if (body.length > 4000) return sendJson(res, 413, { error: "Request too large." }); }
          let payload;
          try { payload = JSON.parse(body || "{}"); } catch { return sendJson(res, 400, { error: "Invalid JSON." }); }
          const validation = validateDailyEntry(payload);
          if (validation.error) return sendJson(res, 400, { error: validation.error });
          const { date: reportDate, registrations, purchases, earnings, notes } = validation.value;
          const saved = await pool.query(
            `INSERT INTO bongacash_daily_reconciliation
              (report_date, registrations, purchases, earnings, notes, updated_by, updated_at)
             VALUES ($1::date, $2, $3, $4, $5, $6, NOW())
             ON CONFLICT (report_date) DO UPDATE SET
               registrations=EXCLUDED.registrations, purchases=EXCLUDED.purchases,
               earnings=EXCLUDED.earnings, notes=EXCLUDED.notes,
               updated_by=EXCLUDED.updated_by, updated_at=NOW()
             RETURNING report_date, registrations, purchases, earnings, notes, updated_at`,
            [reportDate, registrations, purchases, earnings, notes, ADMIN_USER]
          );
          return sendJson(res, 200, { saved: saved.rows[0] });
        }
        const from = incoming.searchParams.get("from");
        const to = incoming.searchParams.get("to");
        if ((from && !isValidIsoDate(from)) || (to && !isValidIsoDate(to))) return sendJson(res, 400, { error: "Invalid date range." });
        if (from && to && from > to) return sendJson(res, 400, { error: "Start date must be on or before end date." });
        const clauses = [], params = [];
        if (from) { params.push(from); clauses.push(`report_date >= $${params.length}::date`); }
        if (to) { params.push(to); clauses.push(`report_date <= $${params.length}::date`); }
        const where = clauses.length ? "WHERE " + clauses.join(" AND ") : "";
        const totals = await pool.query(
          `SELECT COALESCE(SUM(registrations),0)::int AS registrations,
                  COALESCE(SUM(purchases),0)::int AS purchases,
                  COALESCE(SUM(earnings),0)::numeric AS earnings,
                  COUNT(*)::int AS days_reported
           FROM bongacash_daily_reconciliation ${where}`, params
        );
        const entries = await pool.query(
          `SELECT report_date, registrations, purchases, earnings, notes, updated_at
           FROM bongacash_daily_reconciliation ${where}
           ORDER BY report_date DESC LIMIT 90`, params
        );
        return sendJson(res, 200, { totals: totals.rows[0], entries: entries.rows });
      } catch (err) {
        if (err.code === "42P01") return sendJson(res, 503, { error: "BongaCash reconciliation schema is not installed. Production migration 005 has not been applied." });
        console.error("BongaCash reconciliation failed:", err.message);
        return sendJson(res, 500, { error: "Could not process BongaCash reconciliation." });
      }
    }
    if (incoming.pathname === "/api/dashboard-stats") {
      if (!validDashboardSession(req)) return sendJson(res, 401, { error: "Unauthorized" });
      try {
        const result = await dashboardStats(incoming);
        if (result?.error) return sendJson(res, 400, { error: result.error });
        return sendJson(res, 200, result);
      } catch (err) {
        console.error("Dashboard stats failed:", err.message);
        return sendJson(res, 500, { error: "Could not load dashboard analytics." });
      }
    }
    const originalWriteHead = res.writeHead.bind(res);
    // NIGHTCAMFINDS_BONGA_REVSHARE_V1: enforce BongaCash campaign on provider track redirects.
    res.writeHead = function affiliateAwareWriteHead(statusCode, headers, ...rest) {
      if (incoming.pathname.startsWith("/bgo/") && headers && headers.Location) {
        try {
          const target = new URL(headers.Location);
          if (target.hostname === "bongacams4.com" && target.pathname === "/track") {
            target.searchParams.set("v", "2");
            target.searchParams.set("c", BONGA_CAMPAIGN);
            headers = { ...headers, Location: target.toString() };
          }
        } catch (_) {}
      }
      return originalWriteHead(statusCode, headers, ...rest);
    };
    return handler(req, res);
  });
};

/* NIGHTCAMFINDS_CB_POSTBACK_PATCH_V6 */
require("./start.js");