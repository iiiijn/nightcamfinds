const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");
const { rankRoomsByPreferredPlatform, interleavePlatforms } = require("./src/services/platform-ranking.cjs");
const { applyChaturbateEarnRoom } = require("./src/config/chaturbate-earn-link.cjs");
const { buildTopRoomsByProviderCategory } = require("./src/services/homepage-room-ranking.cjs");
const { normalizeViewerCount, firstValidViewerCount } = require("./src/services/viewer-count.cjs");
const { getCountryPage, COUNTRIES: COUNTRY_PAGE_CONTENT } = require("./country-pages.js");
const { resolveChaturbateCountry, normalizeRegion, normalizeLanguages, buildHtmlSitemap } = require("./src/services/country-directory.cjs");
const { summarizeCountryRouteHealth } = require("./src/services/country-route-health.cjs");
const { getEligibleCountrySitemapSlugs, getCountrySitemapDiagnostics } = require("./src/services/country-sitemap-eligibility.cjs");
const { renderCategorySeoHtml } = require("./src/services/category-seo-renderer.cjs");
const { renderRoomCards, renderHeroCopy, plainText } = require("./src/services/room-page-renderer.cjs");
const { classifyUserAgent } = require("./src/services/traffic-quality.cjs");
const { createPostgresRedirectRateLimiter, createInMemoryRedirectRateLimiter, normalizeClientIp } = require("./src/services/redirect-rate-limiter.cjs");
const { buildChaturbateUrl } = require("./src/services/chaturbate-revshare.cjs");
const { fetchStripchatRooms } = require("./src/services/stripchat-feed.cjs");
const { resolveVisitIdentity, buildVisitCookieHeaders } = require("./src/services/visit-id-attribution.cjs");
const { COOKIE_NAME: OWNER_COOKIE_NAME, verifyOwnerCookie } = require("./src/services/owner-traffic-cookie.cjs");
const { normalizeClickAttribution, resolvePageType } = require("./src/services/attribution-metadata.cjs");
const { isPriorityMarket, MARKET_META, MARKET_PRIORITY_CODES } = require("./src/config/market-countries.cjs");
const { fetchPagedResults } = require("./src/services/paged-feed.cjs");
const { resolveRegionalMaxPages } = require("./src/services/regional-feed-config.cjs");
const { resolveChaturbateRegionMaxPages } = require("./src/services/chaturbate-region-pagination.cjs");
const { filterDisplayableRooms, normalizeRoomGender } = require("./src/services/room-quality.cjs");
const { CHATURBATE_API_REGIONS, REGION_ORDER, getDiscoveryRegion, buildRegionalRoomGroups } = require("./src/services/regional-discovery.cjs");
const { createFeedSnapshotCache } = require("./src/services/feed-snapshot-cache.cjs");
const { buildFeedCacheKey } = require("./src/services/feed-cache-identity.cjs");
const { summarizeRoomCoverage } = require("./src/services/room-coverage.cjs");
const { summarizeProviderFeedQuality } = require("./src/services/feed-quality-diagnostics.cjs");
const { buildFeedHealthSnapshot } = require("./src/services/feed-health.cjs");
const { summarizeFeedIngestion } = require("./src/services/feed-ingestion-diagnostics.cjs");
const { summarizeBongaRawFields, summarizeBongaFieldValues, summarizeBongaCountryCoverage, summarizeBongaCountryValueMapping } = require("./src/services/bonga-feed-diagnostics.cjs");
const { normalizeBongaCountry } = require("./src/services/bonga-country-normalizer.cjs");
const { createProviderDiagnosticsSnapshot } = require("./src/services/provider-diagnostics-snapshot.cjs");
const { hasAuthenticatedOrigin, resolveTrustedClientIpv4, buildModelsOnlineUrl, parseModelsOnlineResponse, normalizeTags, resolveBongaRoomImage, isBongaHd } = require("./src/services/bongacash-api-v2.cjs");
let latestProviderDiagnosticsSnapshot = null;
let latestFeedRefreshState = { lastAttemptAt: null, lastCompletedAt: null, lastSuccessfulAt: null, providerHealth: { chaturbate: "unknown", bongacams: "unknown" }, bonga: { configuredVersion: "1", activeVersion: null, fallbackUsed: false } };

let pgPool = null;
try {
  if (process.env.DATABASE_URL) {
    const { Pool } = require("pg");
    pgPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: false },
      max: 5
    });
  }
} catch (err) {
  console.warn("Postgres tracking unavailable:", err.message);
}

const PORT = process.env.PORT || 3000;
const CAMPAIGN = process.env.CB_CAMPAIGN || process.env.CHATURBATE_WM || "C6yxN";
const TOUR = process.env.CB_TOUR || "LQps";
const BONGA_CAMPAIGN = process.env.BONGACAMS_CAMPAIGN || process.env.BONGACASH_CAMPAIGN || "840970";
const BONGA_API_BASE = process.env.BONGACAMS_API_BASE || "https://bngprm.com/promo.php";
// V1 remains the default. V2 requires an explicitly configured trusted proxy header.
const BONGA_API_VERSION = process.env.BONGACAMS_API_VERSION === "2" ? "2" : "1";
const BONGA_TRUSTED_CLIENT_IP_HEADER = String(process.env.BONGACAMS_TRUSTED_CLIENT_IP_HEADER || "").trim().toLowerCase();
const BONGA_ORIGIN_AUTH_SECRET = process.env.BONGACAMS_ORIGIN_AUTH_SECRET || "";
const BONGA_ENABLED = process.env.BONGACAMS_ENABLED !== "false";
const BONGA_LIMIT = Math.max(10, Math.min(500, Number(process.env.BONGACAMS_LIMIT || 100)));
const NCF_CLOUDFLARE_ORIGIN_SECRET = String(process.env.NCF_CLOUDFLARE_ORIGIN_SECRET || "");
const redirectRateLimiter = pgPool && typeof process.env.SESSION_SECRET === "string" && process.env.SESSION_SECRET.length >= 32
  ? createPostgresRedirectRateLimiter({ pool: pgPool, secret: process.env.SESSION_SECRET })
  : null;
const emergencyRedirectRateLimiter = createInMemoryRedirectRateLimiter();
let redirectRateLimitDegradedLogged = false;
function trustedCloudflareClientIp(req) {
  const supplied = String(req.headers["x-ncf-cloudflare-auth"] || "");
  if (!NCF_CLOUDFLARE_ORIGIN_SECRET || !supplied) return null;
  const expected = Buffer.from(NCF_CLOUDFLARE_ORIGIN_SECRET);
  const actual = Buffer.from(supplied);
  const crypto = require("node:crypto");
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
  return normalizeClientIp(req.headers["cf-connecting-ip"]);
}
const CHATURBATE_PAGE_SIZE = 500;
const CHATURBATE_MAX_PAGES = Math.max(1, Math.min(20, Number(process.env.CHATURBATE_MAX_PAGES || 10)));
const CHATURBATE_REGION_MAX_PAGES = resolveRegionalMaxPages(process.env.CHATURBATE_REGION_MAX_PAGES, CHATURBATE_MAX_PAGES);
const CHATURBATE_SOUTHAMERICA_MAX_PAGES = process.env.CHATURBATE_SOUTHAMERICA_MAX_PAGES;
const CONTACT = process.env.CONTACT_EMAIL || "contactnightcamfinds@gmail.com";
const PUBLIC = path.join(__dirname, "public");
// Static guide pages live in /guides (outside /public). Only files present at
// startup are routable; names are validated so no path traversal is possible.
const GUIDES_DIR = path.join(__dirname, "guides");
const guideRegistry = require("./src/config/guide-registry.cjs");
const GUIDE_PAGES = (() => { try { return fs.readdirSync(GUIDES_DIR).filter((name) => /^[a-z0-9-]+\.html$/.test(name) && name !== "index.html").sort(); } catch { return []; } })();

const MARKET_NAMES = Object.freeze({
  US: "United States", GB: "United Kingdom", NO: "Norway", CH: "Switzerland",
  SE: "Sweden", DK: "Denmark", AU: "Australia", CA: "Canada", DE: "Germany",
  NL: "Netherlands", FR: "France", IE: "Ireland", FI: "Finland", AT: "Austria",
  BE: "Belgium", NZ: "New Zealand", IS: "Iceland", LU: "Luxembourg"
});
// Keep the sitemap and country-route priority list aligned with the canonical
// market configuration so Tier 1 additions cannot silently drift.
const MARKETS = MARKET_PRIORITY_CODES.map((code) => [code.toLowerCase(), code, MARKET_NAMES[code]]);

const GENDER = { f: "female", m: "male", t: "trans", c: "couples", s: "trans" };
const BLOCKED = /\b(teen|teens|teenage|underage|preteen|lolita|child|children|kid|kids|young|barely\s*legal|18\s*yo|19\s*yo|#18\b|#19\b)\b/gi;
const NAMES = {
  US:"United States", CA:"Canada", GB:"United Kingdom", IE:"Ireland", AU:"Australia", NZ:"New Zealand",
  DE:"Germany", AT:"Austria", CH:"Switzerland", FR:"France", BE:"Belgium", NL:"Netherlands", LU:"Luxembourg",
  SE:"Sweden", NO:"Norway", DK:"Denmark", FI:"Finland", IS:"Iceland", JP:"Japan", SG:"Singapore",
  BR:"Brazil", CO:"Colombia", MX:"Mexico", AR:"Argentina", CL:"Chile", PE:"Peru", VE:"Venezuela",
  PH:"Philippines", TH:"Thailand", CN:"China", RO:"Romania", UA:"Ukraine", IT:"Italy", ES:"Spain",
  PL:"Poland", CZ:"Czechia", HU:"Hungary", KE:"Kenya", KZ:"Kazakhstan", IN:"India", RU:"Russia", ZA:"South Africa"
};

const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, "data");
const STATS = path.join(DATA_DIR, "clicks.json");
const STATS_KEY = process.env.STATS_KEY || "";
let feedSnapshotTableReady = null;
async function ensureFeedSnapshotTable() {
 if (!pgPool) return;
 if (!feedSnapshotTableReady) feedSnapshotTableReady = pgPool.query("CREATE TABLE IF NOT EXISTS room_feed_snapshots (cache_key VARCHAR(96) PRIMARY KEY, snapshot JSONB NOT NULL, refreshed_at TIMESTAMPTZ NOT NULL)").catch(error => { feedSnapshotTableReady = null; throw error; });
 await feedSnapshotTableReady;
}
const roomCache = createFeedSnapshotCache({
 ttlMs: Math.max(15000, Number(process.env.ROOM_FEED_CACHE_TTL_MS) || 60000),
 staleMs: Math.max(60000, Number(process.env.ROOM_FEED_CACHE_STALE_MS) || 300000),
 loadSnapshot: async key => {
  if (!pgPool || String(key).startsWith("ip:")) return null;
  await ensureFeedSnapshotTable();
  const staleMs = Math.max(60000, Number(process.env.ROOM_FEED_CACHE_STALE_MS) || 300000);
  const result = await pgPool.query("SELECT snapshot, refreshed_at FROM room_feed_snapshots WHERE cache_key = $1 AND refreshed_at > NOW() - ($2 * INTERVAL '1 millisecond')", [key, staleMs]);
  const row = result.rows[0];
  return row ? { ...row.snapshot, at: new Date(row.refreshed_at).getTime() } : null;
 },
 saveSnapshot: async (key, snapshot) => {
  if (!pgPool || String(key).startsWith("ip:")) return;
  await ensureFeedSnapshotTable();
  await pgPool.query("INSERT INTO room_feed_snapshots (cache_key, snapshot, refreshed_at) VALUES ($1, $2::jsonb, $3) ON CONFLICT (cache_key) DO UPDATE SET snapshot = EXCLUDED.snapshot, refreshed_at = EXCLUDED.refreshed_at", [key, JSON.stringify(snapshot), new Date(snapshot.at)]);
  await pgPool.query("DELETE FROM room_feed_snapshots WHERE refreshed_at < NOW() - INTERVAL '1 day'");
 }
});

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const transport = new URL(url).protocol === "http:" ? http : https;
    transport.get(url, { headers: { "User-Agent": "NightCamFinds/2.0", Accept: "application/json" } }, res => {
      let body = ""; res.on("data", c => { body += c; });
      res.on("end", () => { if (res.statusCode >= 400) return reject(new Error("Feed " + res.statusCode)); try { resolve(JSON.parse(body)); } catch (err) { reject(err); } });
    }).on("error", reject);
  });
}
function clean(value) {
  return plainText(value).replace(/https?:\/\/\S+/gi, "").replace(/\b[\w.-]+\.(com|net|tv|xxx|ai)\b\S*/gi, "").replace(/\(\s*1[89]\s*\)/g, "").replace(BLOCKED, "").replace(/\b(beat|barely)\s*18\b/gi, "").replace(/#[^\s#]+/g, "").replace(/\s{2,}/g, " ").replace(/^[\s\-|#]+|[\s\-|#]+$/g, "").trim();
}
function cleanLabel(value, fallback = "unknown", max = 40) { const cleaned = String(value || "").trim().replace(/[^a-z0-9._-]/gi, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, max); return cleaned || fallback; }
function visitorCountry(req) { for (const value of [req.headers["cf-ipcountry"], req.headers["x-vercel-ip-country"], req.headers["cloudfront-viewer-country"], req.headers["x-country-code"]]) { const iso = String(value || "").trim().toUpperCase(); if (/^[A-Z]{2}$/.test(iso) && iso !== "XX") return iso; } return "UNKNOWN"; }
function writeStats(stats) { fs.mkdirSync(DATA_DIR, { recursive: true }); const tmp = `${STATS}.tmp`; fs.writeFileSync(tmp, JSON.stringify(stats, null, 2)); fs.renameSync(tmp, STATS); }
function readStats() { try { return JSON.parse(fs.readFileSync(STATS, "utf8")); } catch { return { total:0,countries:{},byCategory:{},byCountryCategory:{},bySource:{},byCampaign:{},byCountrySource:{},byCountryCampaign:{},byPlacement:{},byPlatform:{},updatedAt:null }; } }
let trackingReady = false;
async function ensureTrackingTable() {
  if (!pgPool || trackingReady) return;
  await pgPool.query(`CREATE TABLE IF NOT EXISTS affiliate_clicks (id BIGSERIAL PRIMARY KEY, clicked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), country VARCHAR(16) NOT NULL, category VARCHAR(40) NOT NULL, source VARCHAR(40) NOT NULL, campaign VARCHAR(80) NOT NULL, placement VARCHAR(80) NOT NULL, platform VARCHAR(30) NOT NULL DEFAULT 'chaturbate')`);
  await pgPool.query("ALTER TABLE affiliate_clicks ALTER COLUMN country TYPE VARCHAR(16)");
  await pgPool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS platform VARCHAR(30) NOT NULL DEFAULT 'chaturbate'");
  await pgPool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS medium VARCHAR(80) NOT NULL DEFAULT 'unknown'");
  await pgPool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS content VARCHAR(120) NOT NULL DEFAULT ''");
  await pgPool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS device VARCHAR(32) NOT NULL DEFAULT 'unknown'");
  await pgPool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS source_evidence VARCHAR(32) NOT NULL DEFAULT 'legacy'");
  await pgPool.query("ALTER TABLE affiliate_clicks ALTER COLUMN source SET DEFAULT 'unknown'");
  const evidenceConstraint = await pgPool.query(
    "SELECT 1 FROM pg_constraint WHERE conname = $1 AND conrelid = to_regclass('public.affiliate_clicks')",
    ["affiliate_clicks_source_evidence_check"]
  );
  if (!evidenceConstraint.rowCount) {
    await pgPool.query("ALTER TABLE affiliate_clicks ADD CONSTRAINT affiliate_clicks_source_evidence_check CHECK (source_evidence IN ('url_parameter', 'browser_referrer', 'stored_attribution', 'unknown', 'legacy'))");
  }
  await pgPool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS click_id VARCHAR(128)");
  await pgPool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS is_bot BOOLEAN NOT NULL DEFAULT FALSE");
  await pgPool.query("ALTER TABLE affiliate_clicks ADD COLUMN IF NOT EXISTS bot_reason VARCHAR(80)");
  await pgPool.query("CREATE INDEX IF NOT EXISTS affiliate_clicks_click_id_idx ON affiliate_clicks(click_id)");
  await pgPool.query("CREATE INDEX IF NOT EXISTS affiliate_clicks_country_idx ON affiliate_clicks(country)");
  await pgPool.query("CREATE INDEX IF NOT EXISTS affiliate_clicks_clicked_at_idx ON affiliate_clicks(clicked_at)");
  await pgPool.query("CREATE INDEX IF NOT EXISTS affiliate_clicks_platform_idx ON affiliate_clicks(platform)");
  trackingReady = true;
}
async function ensureAffiliateLedgers() {
  if (!pgPool) return;
  await pgPool.query(`CREATE TABLE IF NOT EXISTS cb_clicks (click_id VARCHAR(128) PRIMARY KEY, clicked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), country VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN', category VARCHAR(40) NOT NULL DEFAULT 'unknown', source VARCHAR(80) NOT NULL DEFAULT 'direct', campaign VARCHAR(80) NOT NULL DEFAULT 'unknown', placement VARCHAR(80) NOT NULL DEFAULT 'unknown')`);
  await pgPool.query("ALTER TABLE cb_clicks ALTER COLUMN country TYPE VARCHAR(16)");
  await pgPool.query("ALTER TABLE cb_clicks ADD COLUMN IF NOT EXISTS category VARCHAR(40) NOT NULL DEFAULT 'unknown'");
  await pgPool.query("ALTER TABLE cb_clicks ADD COLUMN IF NOT EXISTS source VARCHAR(80) NOT NULL DEFAULT 'direct'");
  await pgPool.query("ALTER TABLE cb_clicks ADD COLUMN IF NOT EXISTS campaign VARCHAR(80) NOT NULL DEFAULT 'unknown'");
  await pgPool.query("ALTER TABLE cb_clicks ADD COLUMN IF NOT EXISTS placement VARCHAR(80) NOT NULL DEFAULT 'unknown'");
  await pgPool.query(`CREATE TABLE IF NOT EXISTS bonga_clicks (id BIGSERIAL PRIMARY KEY, affiliate_click_id BIGINT, click_id VARCHAR(128) UNIQUE, clicked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), country VARCHAR(16) NOT NULL DEFAULT 'UNKNOWN', category VARCHAR(40) NOT NULL DEFAULT 'unknown', source VARCHAR(80) NOT NULL DEFAULT 'direct', campaign VARCHAR(80) NOT NULL DEFAULT 'unknown', placement VARCHAR(80) NOT NULL DEFAULT 'unknown', medium VARCHAR(80) NOT NULL DEFAULT 'unknown', content VARCHAR(120) NOT NULL DEFAULT '', device VARCHAR(32) NOT NULL DEFAULT 'unknown')`);
  await pgPool.query("CREATE INDEX IF NOT EXISTS cb_clicks_clicked_at_idx ON cb_clicks(clicked_at)");
  await pgPool.query("CREATE INDEX IF NOT EXISTS bonga_clicks_clicked_at_idx ON bonga_clicks(clicked_at)");
}
async function countClick({ src, country, category="unknown", source="unknown", sourceEvidence="unknown", campaign="unknown", medium="unknown", content="", device="unknown", clickId, platform="chaturbate", visitId=null, landingPath="/", pageType="unknown", trafficClass="unverified", isOwnerTraffic=false }) {
  if (pgPool) {
    let client = null;
    try {
      await ensureTrackingTable();
      await ensureAffiliateLedgers();
      client = await pgPool.connect();
      await client.query("BEGIN");
      const inserted = await client.query(
        "INSERT INTO affiliate_clicks (country,category,source,campaign,placement,platform,medium,content,device,source_evidence,click_id,visit_id,landing_path,is_bot,bot_reason,page_type,is_owner_traffic) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id",
        [country,category,source,campaign,src,platform,medium,content,device,sourceEvidence,clickId||null,visitId,landingPath,trafficClass === "known_bot", trafficClass === "known_bot" ? "known_bot_user_agent" : trafficClass === "suspected_bot" ? "suspected_automation_user_agent" : null, pageType,isOwnerTraffic]
      );
      if (visitId) {
        await client.query(
          "INSERT INTO traffic_visits (visit_id,country,platform,source,medium,campaign,content,placement,landing_path,traffic_class,last_seen_at,is_owner_traffic) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW(),$11) ON CONFLICT (visit_id) DO UPDATE SET is_owner_traffic = traffic_visits.is_owner_traffic OR EXCLUDED.is_owner_traffic, traffic_class = CASE WHEN traffic_visits.traffic_class = 'known_bot' OR EXCLUDED.traffic_class = 'known_bot' THEN 'known_bot' WHEN traffic_visits.traffic_class = 'suspected_bot' OR EXCLUDED.traffic_class = 'suspected_bot' THEN 'suspected_bot' ELSE 'unverified' END, last_seen_at=NOW()",
          [visitId,country,platform,source,medium,campaign,content,src,landingPath,trafficClass,isOwnerTraffic]
        );
      }
      if (platform === "chaturbate" && clickId) {
        await client.query(
          "INSERT INTO cb_clicks (click_id,country,category,source,campaign,placement) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (click_id) DO NOTHING",
          [clickId,country,category,source,campaign,src]
        );
      } else if (platform === "bongacams" && clickId) {
        await client.query(
          "INSERT INTO bonga_clicks (affiliate_click_id,click_id,country,category,source,campaign,placement,medium,content,device) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (click_id) DO NOTHING",
          [inserted.rows[0]?.id||null,clickId,country,category,source,campaign,src,medium,content,device]
        );
      }
      await client.query("COMMIT");
      return;
    } catch (err) {
      if (client) {
        try { await client.query("ROLLBACK"); } catch (rollbackError) {
          console.error("Postgres click tracking rollback failed:", rollbackError.message);
        }
      }
      if (client && ["42P01", "42703"].includes(err.code)) {
        // Migration 006 is intentionally separate. Preserve the legacy persistent
        // click ledger until visit/landing columns and traffic tables are approved.
        let fallbackClient = null;
        try {
          fallbackClient = await pgPool.connect();
          await fallbackClient.query("BEGIN");
          const legacy = await fallbackClient.query(
            "INSERT INTO affiliate_clicks (country,category,source,campaign,placement,platform,medium,content,device,source_evidence,click_id,is_bot,bot_reason,page_type,is_owner_traffic) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id",
            [country,category,source,campaign,src,platform,medium,content,device,sourceEvidence,clickId||null,trafficClass === "known_bot", trafficClass === "known_bot" ? "known_bot_user_agent" : trafficClass === "suspected_bot" ? "suspected_automation_user_agent" : null, pageType,isOwnerTraffic]
          );
          if (platform === "chaturbate" && clickId) {
            await fallbackClient.query(
              "INSERT INTO cb_clicks (click_id,country,category,source,campaign,placement) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (click_id) DO NOTHING",
              [clickId,country,category,source,campaign,src]
            );
          } else if (platform === "bongacams" && clickId) {
            await fallbackClient.query(
              "INSERT INTO bonga_clicks (affiliate_click_id,click_id,country,category,source,campaign,placement,medium,content,device) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (click_id) DO NOTHING",
              [legacy.rows[0]?.id||null,clickId,country,category,source,campaign,src,medium,content,device]
            );
          }
          await fallbackClient.query("COMMIT");
          console.warn(JSON.stringify({
      event: "affiliate_click_saved_without_visit_linkage",
      clickId: clickId || null,
      platform,
      reason: "traffic_quality_schema_unavailable",
      databaseCode: String(err.code || "unknown").slice(0, 32),
      visitIdPresent: Boolean(visitId)
    }));
          return;
        } catch (fallbackError) {
          if (fallbackClient) { try { await fallbackClient.query("ROLLBACK"); } catch {} }
          console.error("Legacy persistent affiliate click fallback failed:", fallbackError.message);
          throw fallbackError;
        } finally {
          if (fallbackClient) fallbackClient.release();
        }
      }
      console.error("Postgres click tracking failed; falling back to local storage:", err.message);
    } finally {
      if (client) client.release();
    }
  }
  if (isOwnerTraffic) { console.warn("Owner traffic was not persisted because database tracking is unavailable."); return; }
  const stats=readStats(); stats.total=(stats.total||0)+1; stats.countries=stats.countries||{}; stats.countries[country]=(stats.countries[country]||0)+1; stats.byCategory=stats.byCategory||{}; stats.byCategory[category]=(stats.byCategory[category]||0)+1; stats.byCountryCategory=stats.byCountryCategory||{}; stats.byCountryCategory[`${country}:${category}`]=(stats.byCountryCategory[`${country}:${category}`]||0)+1; stats.bySource=stats.bySource||{}; stats.bySource[source]=(stats.bySource[source]||0)+1; stats.byCampaign=stats.byCampaign||{}; stats.byCampaign[campaign]=(stats.byCampaign[campaign]||0)+1; stats.byCountrySource=stats.byCountrySource||{}; stats.byCountrySource[`${country}:${source}`]=(stats.byCountrySource[`${country}:${source}`]||0)+1; stats.byCountryCampaign=stats.byCountryCampaign||{}; stats.byCountryCampaign[`${country}:${campaign}`]=(stats.byCountryCampaign[`${country}:${campaign}`]||0)+1; stats.byPlacement=stats.byPlacement||{}; stats.byPlacement[`${platform}:${src}`]=(stats.byPlacement[`${platform}:${src}`]||0)+1; stats.byPlatform=stats.byPlatform||{}; stats.byPlatform[platform]=(stats.byPlatform[platform]||0)+1; stats.byMedium=stats.byMedium||{}; stats.byMedium[medium]=(stats.byMedium[medium]||0)+1; stats.byRoom=stats.byRoom||{}; const roomMatch=String(content||"").match(/(?:^|:)room-([a-z0-9_-]{1,64})(?::|$)/i); if(roomMatch) stats.byRoom[`${platform}:${roomMatch[1]}`]=(stats.byRoom[`${platform}:${roomMatch[1]}`]||0)+1; stats.byDevice=stats.byDevice||{}; stats.byDevice[device]=(stats.byDevice[device]||0)+1; stats.updatedAt=new Date().toISOString(); writeStats(stats);
}
async function statsFromDb() { if (!pgPool) return null; try { await ensureTrackingTable(); const q=async(sql,params=[]) => (await pgPool.query(sql,params)).rows; const countries={}; for(const r of await q("SELECT country, COUNT(*)::int AS count FROM affiliate_clicks WHERE COALESCE(is_owner_traffic,FALSE) IS FALSE GROUP BY country ORDER BY count DESC")) countries[r.country]=r.count; const byCountryCategory={}; for(const r of await q("SELECT country, category, COUNT(*)::int AS count FROM affiliate_clicks WHERE COALESCE(is_owner_traffic,FALSE) IS FALSE GROUP BY country, category ORDER BY count DESC")) byCountryCategory[`${r.country}:${r.category}`]=r.count; const byCountrySource={}; for(const r of await q("SELECT country, source, COUNT(*)::int AS count FROM affiliate_clicks WHERE COALESCE(is_owner_traffic,FALSE) IS FALSE GROUP BY country, source ORDER BY count DESC")) byCountrySource[`${r.country}:${r.source}`]=r.count; const byPlatform={}; for(const r of await q("SELECT platform, COUNT(*)::int AS count FROM affiliate_clicks WHERE COALESCE(is_owner_traffic,FALSE) IS FALSE GROUP BY platform ORDER BY count DESC")) byPlatform[r.platform]=r.count; const total=Number((await q("SELECT COUNT(*)::int AS count FROM affiliate_clicks WHERE COALESCE(is_owner_traffic,FALSE) IS FALSE"))[0]?.count||0); const updated=await q("SELECT MAX(clicked_at) AS updated_at FROM affiliate_clicks WHERE COALESCE(is_owner_traffic,FALSE) IS FALSE"); return {total,countries,byCountryCategory,byCountrySource,byPlatform,updatedAt:updated[0]?.updated_at||null,persistent:true}; } catch(err) { console.error("Postgres stats read failed:",err.message); return null; } }
function clientIp(req) { const fwd=String(req.headers["x-forwarded-for"]||"").split(",")[0].trim(); if (/^\d{1,3}(\.\d{1,3}){3}$/.test(fwd)||fwd.includes(":")) return fwd; return "8.8.8.8"; }
function normalizeChaturbateRoom(room,apiRegion="") {
 const country=resolveChaturbateCountry(room.country,room.location);
 const partnerRegion=normalizeRegion(room.region||room.region_name||room.state||room.province);
 return {id:"chaturbate:"+room.username,platform:"chaturbate",platformName:"Chaturbate",username:room.username,displayName:clean(room.display_name||room.username)||room.username,gender:normalizeRoomGender(room.gender),country,countryName:NAMES[country]||country,partnerRegion,apiRegion:normalizeRegion(apiRegion),region:getDiscoveryRegion({country,partnerRegion,apiRegion}),location:clean(room.location),viewerCount:normalizeViewerCount(room.num_users),isLive:true,freshness:"FRESH",isHd:!!room.is_hd,isNew:!!room.is_new,image:room.image_url_360x270||room.image_url||"",roomSubject:clean(room.room_subject),tags:normalizeTags(room.tags).map(tag=>tag.slice(0,40)),languages:normalizeLanguages(room.spoken_languages||room.languages||room.language),href:room.chat_room_url_revshare||room.chat_room_url||""};
}
function bongaGender(value) { return normalizeRoomGender(value); }
function normalizeBongaRoom(room) { const username=clean(room.username||room.user_name||room.nickname||room.model||room.id); if(!username)return null; const rawImages=room.profile_images||room.images||{}; const images=typeof rawImages==="string"?{}:rawImages; const age=Number(room.display_age||room.age||0); const tags=normalizeTags(room.tags); if(Number.isFinite(age)&&age>0&&age<18)return null; const country=normalizeBongaCountry(room); const viewers=firstValidViewerCount(room.members_count,room.num_users,room.viewers,room.viewer_count); const rawImage=(typeof rawImages==="string"?rawImages:"")||resolveBongaRoomImage(room); const image=typeof rawImage==="string"&&rawImage.startsWith("//")?"https:"+rawImage:rawImage; return {id:"bongacams:"+username,platform:"bongacams",platformName:"BongaCams",username,displayName:clean(room.display_name||room.name||username)||username,gender:bongaGender(room.gender||room.sex),country:country.match(/^[A-Z]{2}$/)?.[0]||"",countryName:NAMES[country]||clean(country),location:clean(room.hometown||room.location||country),viewerCount:viewers,isLive:true,freshness:"FRESH",isHd:isBongaHd(room)||/\bhd\b/i.test(tags.join(" ")),isNew:!!room.is_new||!!room.new,image,roomSubject:clean(room.chat_topic||room.room_subject||room.topic||tags.join(" ")),tags:tags.map(tag=>tag.slice(0,40)),languages:normalizeLanguages([room.primary_language,room.secondary_language,room.language,room.languages,room.spoken_languages]),href:room.chat_url||room.direct_chat_url||room.room_url||room.url||""}; }
async function fetchChaturbateRegion(req,apiRegion,diagnosticsCollector) {
 const ip=encodeURIComponent(clientIp(req));
 const maxPages=resolveChaturbateRegionMaxPages(apiRegion,{globalMaxPages:CHATURBATE_MAX_PAGES,regionalMaxPages:CHATURBATE_REGION_MAX_PAGES,southAmericaMaxPages:CHATURBATE_SOUTHAMERICA_MAX_PAGES});
 const pages=await fetchPagedResults(async ({offset,limit})=>{
  const data=await fetchJson(`https://chaturbate.com/api/public/affiliates/onlinerooms/?wm=${encodeURIComponent(CAMPAIGN)}&client_ip=${ip}&format=json&limit=${limit}&offset=${offset}&region=${encodeURIComponent(apiRegion)}`);
  if(!data||!Array.isArray(data.results))throw new TypeError("Chaturbate regional feed response did not contain a results array.");
  return data.results;
 },{pageSize:CHATURBATE_PAGE_SIZE,maxPages,getKey:room=>room&&room.username});
 console.info("Chaturbate "+apiRegion+" feed pagination.",JSON.stringify({pagesFetched:pages.pagesFetched,receivedCount:pages.receivedCount,uniqueCount:pages.uniqueCount,duplicateCount:pages.duplicateCount,truncated:pages.truncated,pageSize:CHATURBATE_PAGE_SIZE,maxPages,stopReason:pages.stopReason,pageMetrics:pages.pageMetrics}));
 const entries=pages.items.map(room=>({normalized:normalizeChaturbateRoom(room,apiRegion),rawText:[room.username,room.display_name,room.room_subject,...normalizeTags(room.tags)].filter(Boolean).join(" ")}));
 const diagnostics=summarizeFeedIngestion({provider:"chaturbate",rawRows:pages.items,entries,pagination:{...pages,pageSize:CHATURBATE_PAGE_SIZE,maxPages}});
 diagnosticsCollector.chaturbateRegions.push({...diagnostics,apiRegion});
 console.info("[provider-feed-diagnostics]",JSON.stringify({...diagnostics,apiRegion}));
 return filterDisplayableRooms(entries);
}
async function fetchChaturbateRooms(req,diagnosticsCollector) {
 const results=await Promise.allSettled(CHATURBATE_API_REGIONS.map(apiRegion=>fetchChaturbateRegion(req,apiRegion,diagnosticsCollector)));
 const successful=results.filter(result=>result.status==="fulfilled");
 const failed=results.map((result,index)=>result.status==="rejected"?CHATURBATE_API_REGIONS[index]:null).filter(Boolean);
 if(!successful.length)throw new Error("All Chaturbate regional feeds failed.");
 const unique=new Map();
 for(const result of successful)for(const room of result.value)if(room&&room.id&&!unique.has(room.id))unique.set(room.id,room);
 return {rooms:[...unique.values()],notice:failed.length?"Some Chaturbate regional feeds are temporarily unavailable: "+failed.join(", "):""};
}
async function fetchBongaV1Rooms(diagnosticsCollector) {
 const params=new URLSearchParams({c:BONGA_CAMPAIGN,type:"api",api_v:"1",limit:String(BONGA_LIMIT),api_type:"json"});
 const data=await fetchJson(`${BONGA_API_BASE}?${params.toString()}`);
 const candidateRows=Array.isArray(data)?data:(data.results||data.rooms||data.data||data.models||[]);
 const rawRows=Array.isArray(candidateRows)?candidateRows:[];
 diagnosticsCollector.bongaRawFieldSchema={...summarizeBongaRawFields(rawRows),valueSummary:summarizeBongaFieldValues(rawRows),countryCoverage:summarizeBongaCountryCoverage(rawRows,normalizeBongaCountry),countryValueMapping:summarizeBongaCountryValueMapping(rawRows,normalizeBongaCountry)};
 const entries=rawRows.map(room => {
  const tagsText=typeof room.tags==="string"?room.tags:Array.isArray(room.tags)?room.tags.join(" "):"";
  return {normalized:normalizeBongaRoom(room),rawText:[room.username,room.user_name,room.nickname,room.display_name,room.name,room.chat_topic,room.room_subject,room.topic,tagsText].filter(Boolean).map(value=>plainText(value)).join(" ")};
 });
 const diagnostics=summarizeFeedIngestion({provider:"bongacams",rawRows,entries,pagination:{pagesFetched:1,receivedCount:rawRows.length,uniqueCount:null,duplicateCount:null,truncated:false,stopReason:"unknown"}});
 diagnosticsCollector.bongacams=diagnostics;
 console.info("[provider-feed-diagnostics]",JSON.stringify(diagnostics));
 return filterDisplayableRooms(entries);
}
async function fetchBongaV2Rooms(req,diagnosticsCollector) {
 if(!hasAuthenticatedOrigin(req,BONGA_ORIGIN_AUTH_SECRET))throw new Error("Cloudflare origin authentication failed; BongaCash V2 request was not sent.");
 const clientIp=resolveTrustedClientIpv4(req,BONGA_TRUSTED_CLIENT_IP_HEADER);
 if(!clientIp)throw new Error("No valid visitor IPv4 found in the configured trusted proxy header; BongaCash V2 request was not sent.");
 const pageSize=Math.min(100,BONGA_LIMIT);
 const maxPages=Math.max(1,Math.ceil(BONGA_LIMIT/pageSize));
 let providerMetadata=null;
 const pages=await fetchPagedResults(async ({offset,limit})=>{
  const remainingLimit=Math.max(1,Math.min(limit,BONGA_LIMIT-offset));
  const requestUrl=buildModelsOnlineUrl({campaignId:BONGA_CAMPAIGN,clientIp,limit:remainingLimit,offset});
  const response=parseModelsOnlineResponse(await fetchJson(requestUrl));
  if(offset===0)providerMetadata=response;
  return response.models;
 },{pageSize,maxPages,getKey:room=>room&&room.username});
 const rawRows=pages.items;
 diagnosticsCollector.bongaRawFieldSchema={...summarizeBongaRawFields(rawRows),valueSummary:summarizeBongaFieldValues(rawRows),countryCoverage:summarizeBongaCountryCoverage(rawRows,normalizeBongaCountry),countryValueMapping:summarizeBongaCountryValueMapping(rawRows,normalizeBongaCountry),providerOnlineModels:providerMetadata&&providerMetadata.onlineModels,hasRandomChatUrl:Boolean(providerMetadata&&providerMetadata.randomChatUrl),hasPopularChatUrl:Boolean(providerMetadata&&providerMetadata.popularChatUrl)};
 console.info("BongaCash V2 feed pagination.",JSON.stringify({providerOnlineModels:providerMetadata&&providerMetadata.onlineModels,pagesFetched:pages.pagesFetched,receivedCount:pages.receivedCount,uniqueCount:pages.uniqueCount,duplicateCount:pages.duplicateCount,truncated:pages.truncated,stopReason:pages.stopReason}));
 const entries=rawRows.map(room=>{
  const tagsText=typeof room.tags==="string"?room.tags:Array.isArray(room.tags)?room.tags.join(" "):"";
  return {normalized:normalizeBongaRoom(room),rawText:[room.username,room.display_name,room.chat_topic,room.room_subject,tagsText].filter(Boolean).map(value=>plainText(value)).join(" ")};
 });
 const diagnostics=summarizeFeedIngestion({provider:"bongacams",rawRows,entries,pagination:pages});
 diagnosticsCollector.bongacams=diagnostics;
 console.info("[provider-feed-diagnostics]",JSON.stringify(diagnostics));
 return filterDisplayableRooms(entries);
}
async function fetchBongaRooms(req,diagnosticsCollector) {
 latestFeedRefreshState.bonga = { configuredVersion: BONGA_API_VERSION, activeVersion: null, fallbackUsed: false };
 console.info("BongaCams feed configuration.",JSON.stringify({enabled:BONGA_ENABLED,configuredApiVersion:BONGA_API_VERSION,limit:BONGA_LIMIT,trustedClientIpHeaderConfigured:Boolean(BONGA_TRUSTED_CLIENT_IP_HEADER),originAuthConfigured:Boolean(BONGA_ORIGIN_AUTH_SECRET)}));
 if(!BONGA_ENABLED)return[];
 if(BONGA_API_VERSION==="2") {
  try {
   const rooms = await fetchBongaV2Rooms(req,diagnosticsCollector);
   latestFeedRefreshState.bonga = { configuredVersion: "2", activeVersion: "2", fallbackUsed: false };
   return rooms;
  } catch(error) {
   latestFeedRefreshState.bonga = { configuredVersion: "2", activeVersion: "1", fallbackUsed: true };
   console.warn("BongaCash V2 feed failed; falling back to V1:",error.message);
  }
 }
 const rooms = await fetchBongaV1Rooms(diagnosticsCollector);
 latestFeedRefreshState.bonga.activeVersion = "1";
 return rooms;
}
async function rooms(req) {
 const visitor=visitorCountry(req);
 const rawIp=clientIp(req);
 const cacheKey=buildFeedCacheKey({country:visitor,clientIp:rawIp});
 return roomCache.get(cacheKey,async()=>{
  const startedAt=Date.now();
  latestFeedRefreshState.lastAttemptAt = new Date(startedAt).toISOString();
  const diagnosticsCollector={chaturbateRegions:[],bongacams:null,bongaRawFieldSchema:null};
  const results=await Promise.allSettled([fetchChaturbateRooms(req,diagnosticsCollector),Promise.resolve([]),fetchStripchatRooms()]);
  latestProviderDiagnosticsSnapshot=createProviderDiagnosticsSnapshot({refreshId:require("crypto").randomUUID(),refreshedAt:new Date().toISOString(),bongaRawFieldSchema:results[1].status==="fulfilled"?diagnosticsCollector.bongaRawFieldSchema:null,providerIngestion:{chaturbateRegions:results[0].status==="fulfilled"?diagnosticsCollector.chaturbateRegions:[],bongacams:results[1].status==="fulfilled"?diagnosticsCollector.bongacams:null}});
  const ch=results[0].status==="fulfilled"?results[0].value.rooms:[];
  const bc=results[1].status==="fulfilled"?results[1].value:[];
  const scRaw=results[2].status==="fulfilled"?results[2].value:[];
  const sc=scRaw.map(r=>({...r, gender: r.gender||"female"}));
  const notices=[];
  if(results[0].status==="rejected")notices.push("Chaturbate regional feeds unavailable");
  else if(results[0].value.notice)notices.push(results[0].value.notice);
  if(results[1].status==="rejected"&&BONGA_ENABLED){console.warn("[bongacams-feed-unavailable]",results[1].reason&&results[1].reason.message?results[1].reason.message:"unknown feed error");notices.push("BongaCams feed unavailable");}
  const combined=filterDisplayableRooms([...ch,...sc].map(normalized=>({normalized,rawText:""})));
  const completedAt = Date.now();
  const providerHealth = { chaturbate: results[0].status === "fulfilled" ? "available" : "unavailable", stripchat: results[2].status === "fulfilled" ? "available" : "unavailable", bongacams: !BONGA_ENABLED ? "disabled" : results[1].status === "fulfilled" ? "available" : "unavailable" };
  const cacheable = results[0].status !== "rejected" && (!BONGA_ENABLED || results[1].status !== "rejected") && !notices.length;
  latestFeedRefreshState = { ...latestFeedRefreshState, lastCompletedAt: new Date(completedAt).toISOString(), lastSuccessfulAt: cacheable ? new Date(completedAt).toISOString() : latestFeedRefreshState.lastSuccessfulAt, providerHealth, regions: diagnosticsCollector.chaturbateRegions.map(({ apiRegion, pagination }) => ({ apiRegion, truncated: Boolean(pagination && pagination.truncated), stopReason: pagination && pagination.stopReason || "unknown", pagesFetched: pagination && pagination.pagesFetched || 0, receivedCount: pagination && pagination.receivedCount || 0 })) };
  const entry={at:completedAt,rooms:combined,notice:notices.length?notices.join(" · "):(combined.length?"":"Live rooms are temporarily unavailable."),providerHealth,cacheable:results[0].status!=="rejected"&&(!BONGA_ENABLED||results[1].status!=="rejected")&&!notices.length};
  console.info("[room-feed-refresh]",JSON.stringify({elapsedMs:Date.now()-startedAt,cacheScope:"visitor-ip",chaturbateStatus:results[0].status,bongacamsStatus:BONGA_ENABLED?results[1].status:"disabled",chaturbateRooms:ch.length,bongacamsRooms:bc.length,totalRooms:combined.length}));
  return entry;
 });
}
async function approvedCountryPlatformPreference(countryCode) {
  const country = String(countryCode || "").trim().toUpperCase();
  if (!pgPool || !["US", "GB", "CA", "AU", "DE", "FR", "NL"].includes(country)) return null;
  try {
    const result = await pgPool.query(
      "SELECT preferred_platform FROM country_platform_settings WHERE country_code = $1 AND status = 'approved' AND approved_at IS NOT NULL LIMIT 1",
      [country]
    );
    const platform = String(result.rows[0]?.preferred_platform || "").toLowerCase();
    return ["chaturbate", "bongacams"].includes(platform) ? platform : null;
  } catch (err) {
    // Migration 004 is separate from production startup. Missing settings schema
    // must never prevent room discovery or affiliate redirects.
    if (!/does not exist|undefined table|relation .* does not exist/i.test(String(err.message))) {
      console.warn("Country platform preference unavailable:", err.message);
    }
    return null;
  }
}
function langFor(country) { const iso=String(country||"").toUpperCase(); if(["FR","BE","LU","MC"].includes(iso))return"fr"; if(["DE","AT"].includes(iso))return"de"; if(iso==="CH")return"de"; if(iso==="NL")return"nl"; return"en"; }
function pageOrigin(_req) { return "https://nightcamfinds.com"; }
function cookieValue(req, name) {
  const prefix = name + "=";
  const entry = String(req.headers.cookie || "").split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
  if (!entry) return "";
  try { return decodeURIComponent(entry.slice(prefix.length)); } catch (_) { return ""; }
}
function visitCookieHeaders(req, pathname) {
  const currentVisitId = cookieValue(req, "ncf_visit_id");
  const visitId = /^[a-f0-9]{32}$/i.test(currentVisitId) ? currentVisitId : require("crypto").randomBytes(16).toString("hex");
  const currentLandingPath = cookieValue(req, "ncf_landing_path");
  const validLandingPath = value => typeof value === "string" && value.startsWith("/") && !value.startsWith("//") && value.length <= 255 && !/[\r\n]/.test(value);
  const landingPath = validLandingPath(currentLandingPath) ? currentLandingPath : (validLandingPath(pathname) ? pathname : "/");
  const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
  const secure = forwardedProto === "https" || Boolean(req.socket && req.socket.encrypted);
  const attributes = "; Path=/; SameSite=Lax" + (secure ? "; Secure" : "");
  const cookies = [];
  if (!/^[a-f0-9]{32}$/i.test(currentVisitId)) cookies.push("ncf_visit_id=" + encodeURIComponent(visitId) + attributes);
  if (!validLandingPath(currentLandingPath)) cookies.push("ncf_landing_path=" + encodeURIComponent(landingPath) + attributes);
  return cookies.length ? { "Set-Cookie": cookies } : {};
}
function send(res,status,body,type,extraHeaders={}) {
  res.writeHead(status,{"Content-Type":type,"X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY",...extraHeaders});
  res.end(body);
}
const LEGAL_PAGE_META = {
  "About NightCamFinds": { title: "About NightCamFinds | Independent Live Room Directory", description: "Learn how NightCamFinds helps adults discover public live rooms through an independent directory of partner-platform listings." },
  "Affiliate disclosure": { title: "Affiliate Disclosure | How NightCamFinds Earns", description: "Read how NightCamFinds uses affiliate links, tracks room referrals and may earn commissions from partner platforms." },
  "Privacy policy": { title: "Privacy Policy | NightCamFinds", description: "Read how NightCamFinds handles browser storage, visit identifiers, referral analytics, server logs and partner-platform links." },
  "Terms": { title: "Terms of Use | NightCamFinds", description: "Review the age requirements, acceptable use rules, external platform terms and limitations that apply to NightCamFinds." },
  "Contact": { title: "Contact NightCamFinds | Support and Privacy Requests", description: "Contact NightCamFinds about privacy, corrections, takedown requests, affiliate matters or questions about this directory." }
};
// Operator details for the legal pages. Set OPERATOR_NAME, OPERATOR_ADDRESS and
// CONTACT_EMAIL in the environment; until then the pages show clearly marked
// Operator details. Defaults to NightCamFinds and contactnightcamfinds@gmail.com
// is preferable to a personal Gmail for legal and privacy contact.
const OPERATOR_NAME = String(process.env.OPERATOR_NAME || "NightCamFinds").trim();
const OPERATOR_ADDRESS = String(process.env.OPERATOR_ADDRESS || "00100 Kangundo Road, Nairobi, Kenya").trim();
const escapeLegal = value => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function operatorDetailsHtml() {
  const name = escapeLegal(OPERATOR_NAME || "NightCamFinds");
  const address = escapeLegal(OPERATOR_ADDRESS || "00100 Kangundo Road, Nairobi, Kenya");
  const email = `<a href="mailto:${escapeLegal(CONTACT)}">${escapeLegal(CONTACT)}</a>`;
  return `<ul class="operator-details"><li>Operator: ${name}</li><li>Address: ${address}</li><li>Contact email: ${email}</li></ul>`;
}
const LEGAL_FOOTER = '<footer><span><strong>18+ only.</strong> Independent directory. Some links are affiliate links.</span><a href="/">Live rooms</a><a href="/broadcast" data-ncf-path="model" data-ncf-placement="legal-footer">Become a model</a><a href="/about">About</a><a href="/affiliate-disclosure">Affiliate disclosure</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/contact">Contact</a><a href="/sitemap/">Site map</a></footer>';
function legal(title,body) {
  const meta = LEGAL_PAGE_META[title] || { title: title + " | NightCamFinds", description: "Information about NightCamFinds, an independent adult live-room discovery directory." };
  const escapeAttr = value => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const slug = ({ "About NightCamFinds": "about", "Affiliate disclosure": "affiliate-disclosure", "Privacy policy": "privacy", "Terms": "terms", "Contact": "contact" })[title] || "";
  const origin = "https://nightcamfinds.com";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${meta.title}</title><meta name="description" content="${escapeAttr(meta.description)}"><meta name="robots" content="index,follow"><link rel="canonical" href="${origin}/${slug}"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/styles.css"></head><body><main class="wrap legal"><h1>${title}</h1>${body}<p><a href="/">Back to rooms</a></p>${LEGAL_FOOTER}</main></body></html>`;
}
const pages={
  "/about":legal("About NightCamFinds",`<p>NightCamFinds is an independent directory for adults aged 18 and over who want to discover publicly listed live rooms. It brings together room information supplied by partner platforms and helps visitors browse by category, country, language, viewer activity and recency when those details are available.</p><p>NightCamFinds does not host or transmit live video, operate broadcaster accounts, provide chat or moderation, or process payments for partner-platform services. When you select a room, you leave this directory and continue to the platform that operates the room.</p><p>Room titles, thumbnails, viewer counts, category labels and country information come from external partner feeds. Feeds can be incomplete, delayed or inaccurate. A country label is a discovery aid, not independent verification of a person’s identity, residence or nationality. A room marked live may go offline before you open it.</p><p>We aim to make discovery clearer through useful filters, transparent room information and direct links to the platforms hosting each listing. We do not guarantee room availability, performer conduct, partner-platform features or results from using an external service.</p><p>Some links are affiliate links. See our <a href="/affiliate-disclosure">affiliate disclosure</a> for details. Questions and correction requests can be sent to <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`),
  "/affiliate-disclosure":legal("Affiliate disclosure",`<p>NightCamFinds participates in affiliate programs for adult live-cam platforms, including Chaturbate and BongaCams. Some room links and promotional links use tracking information so the partner can attribute a referral to this directory or to a particular placement.</p><p>If you register, make a purchase or complete another eligible action after following an affiliate link, NightCamFinds may receive a commission or referral payment from the partner. The amount and eligibility depend on the partner programme and its terms. We do not promise that every click, registration or purchase will generate a commission.</p><p>Affiliate compensation does not add a separate charge to the price shown by the partner platform. Any tokens, tips, private shows, subscriptions or other paid features are priced and charged by the partner platform, not by NightCamFinds.</p><p>Affiliate relationships do not mean that NightCamFinds owns, operates or endorses every listed room. Listings are supplied by partner feeds and may change. Room ordering can reflect availability, filters, viewer activity, platform preferences or other directory criteria; it should not be treated as an independent review or guarantee of quality.</p><p>Before registering or spending, review the partner platform’s own age requirements, privacy policy, community rules and payment terms. Questions about this disclosure can be sent to <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`),
  "/privacy":legal("Privacy policy",`<p><strong>Last updated 12 December 2026.</strong></p><p>NightCamFinds stores an age-notice flag in your browser’s localStorage after you confirm you are 18 or older. For first-party affiliate attribution, it uses a temporary first-party session cookie containing a random visit identifier so directory visits can be linked to affiliate redirects and basic engagement events. The identifier is not designed to identify you by name. The server keeps standard logs for security and debugging. The site records aggregate redirect clicks by visitor country, category, traffic label, and platform when a trusted CDN/proxy provides a country code. The site does not need to store a visitor’s name or exact location for this reporting.</p><p>NightCamFinds also offers optional Google Analytics 4 measurement to understand page visits and affiliate-link clicks. Google Analytics is not loaded unless you choose “Allow analytics” in the on-site analytics preference notice. If you reject optional analytics, or have not made a choice, the Google Analytics tag is not loaded. You can change your choice using the “Analytics preferences” link in the footer of the directory, category, country and model pages. When enabled, the site sends page paths and affiliate-link event details such as the partner platform and page path to Google Analytics. It does not intentionally send visit IDs, affiliate click IDs, room usernames, names, email addresses, payment details or other personal information to Google Analytics. Advertising signals and ad personalization are disabled in this configuration.</p><p>Clicking a room sends you to a partner platform. Those sites set their own cookies and have their own privacy policies. NightCamFinds does not control their account, moderation or payment practices. Do not send passwords, payment-card details or sensitive account information to this site by email.</p><p>Browser settings can be used to manage or clear cookies and local storage. Disabling these technologies may affect visit attribution or some convenience features. For a privacy question or request relating to this directory, contact <a href="mailto:${CONTACT}">${CONTACT}</a>. For information held by a partner platform, contact that platform directly.</p><h2>Who is responsible for your data</h2><p>The data controller for this directory is:</p>${operatorDetailsHtml()}<h2>Legal bases</h2><p>Where the EU or UK GDPR applies, we rely on: your consent for optional Google Analytics (you can withdraw it at any time through “Analytics preferences”); our legitimate interests in keeping the site secure, debugging it and measuring affiliate referrals in aggregate; and what is strictly necessary to remember your 18+ notice choice. The site is hosted on Render (render.com). If you allow Google Analytics, data is processed by Google, which may involve transfers outside the UK/EEA under Google's own safeguards. Retention period for server logs and click records: <strong>up to 90 days unless a longer period is required for security, legal or partner-programme reasons</strong>.</p><h2>Your rights</h2><p>Depending on where you live, you may have the right to access the personal data we hold about you, to have it corrected or erased, to restrict or object to its processing, to data portability, and to withdraw consent at any time without affecting earlier processing. Because the directory does not ask for your name or account details, we may need information such as the approximate date and time of your visit to find any records. To exercise these rights, contact us using the details above. You also have the right to lodge a complaint with a data protection supervisory authority, for example the authority in the country where you live or work (in the UK, the Information Commissioner's Office; in the EU, your national data protection authority).</p><h2 id="report">Report illegal content or make a complaint</h2><p>To report a listing you believe is illegal or harmful (for example, content that may involve a person under 18, non-consensual content, solicitation, or impersonation), or to make a complaint about this directory, email the contact address above with the subject line “Content report” or “Complaint”. Include the page address, the room or platform name and why you are reporting it. We review reports and can remove or hide a listing from this directory; the stream itself is controlled by the partner platform, so please also report it to that platform using its own reporting tools.</p><p>If you believe a child is at risk or you have found child sexual abuse material, do not share or download it. Report it to the partner platform, to your local police, and to a hotline such as the NCMEC CyberTipline (report.cybertip.org) or the Internet Watch Foundation (report.iwf.org.uk).</p><p>Privacy questions: <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`),
  "/terms":legal("Terms",`<p><strong>Last updated 12 December 2026.</strong></p><p>You must be at least 18 years old, or the age of majority where you live if that is higher, to use NightCamFinds. Do not access or use this site if adult material is unlawful where you are. You are responsible for complying with the laws that apply to you.</p><p>NightCamFinds is a directory. Streams, chat, tips, and accounts belong to partner platforms. Do not scrape the site in a way that overloads it, attempt to access admin tools, or use the directory to find anyone under 18.</p><p>The directory is provided on an as-available basis. Information is offered for discovery and may change without notice. Nothing on this site guarantees a particular outcome, performer availability or partner-platform approval. NightCamFinds is not responsible for performer conduct, partner-platform services or charges.</p><h2>Who operates NightCamFinds</h2>${operatorDetailsHtml()}<h2 id="report">Report illegal content or make a complaint</h2><p>To report a listing you believe is illegal or harmful (for example, content that may involve a person under 18, non-consensual content, solicitation, or impersonation), or to make a complaint about this directory, email the contact address above with the subject line “Content report” or “Complaint”. Include the page address, the room or platform name and why you are reporting it. We review reports and can remove or hide a listing from this directory; the stream itself is controlled by the partner platform, so please also report it to that platform using its own reporting tools.</p><p>If you believe a child is at risk or you have found child sexual abuse material, do not share or download it. Report it to the partner platform, to your local police, and to a hotline such as the NCMEC CyberTipline (report.cybertip.org) or the Internet Watch Foundation (report.iwf.org.uk).</p><h2>Governing law</h2><p>These terms are governed by the laws of Kenya. Nothing in these terms limits rights you have under the consumer or data protection laws of the place where you live.</p>`),
  "/contact":legal("Contact",`<p>For questions about NightCamFinds, email the site operator at <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>${operatorDetailsHtml()}<p>You can use this address for privacy requests, correction requests, accessibility feedback, takedown notices and questions about affiliate links or directory listings. When reporting a listing problem, include the page address and the room or platform name so we can understand what you are referring to. Do not include passwords, payment-card details or other sensitive account information.</p><p>NightCamFinds is a directory and does not host partner video or control performer accounts. If your request concerns a stream, a partner-platform account, a payment or a moderation decision, contact that platform directly because it controls those services.</p><p>We review messages as we are able, but we do not promise a particular response time. Sending a message does not guarantee that a listing can be changed or removed.</p><h2 id="report">Report illegal content or make a complaint</h2><p>To report a listing you believe is illegal or harmful (for example, content that may involve a person under 18, non-consensual content, solicitation, or impersonation), or to make a complaint about this directory, email the contact address above with the subject line “Content report” or “Complaint”. Include the page address, the room or platform name and why you are reporting it. We review reports and can remove or hide a listing from this directory; the stream itself is controlled by the partner platform, so please also report it to that platform using its own reporting tools.</p><p>If you believe a child is at risk or you have found child sexual abuse material, do not share or download it. Report it to the partner platform, to your local police, and to a hotline such as the NCMEC CyberTipline (report.cybertip.org) or the Internet Watch Foundation (report.iwf.org.uk).</p>`)
};
function sitemap(origin, eligibleCountrySlugs = []) { const paths = ["/", "/female/", "/male/", "/trans/", "/couples/", "/hd/", "/new/", "/popular/", "/countries/", "/broadcast", "/earn/", "/guides/", ...guideRegistry.publishedGuides().map((guide) => `/guides/${guide.slug}/`), ...GUIDE_PAGES.map((name) => `/guides/${name}`), "/sitemap/", "/about", "/affiliate-disclosure", "/privacy", "/terms", "/contact", ...eligibleCountrySlugs.map((slug) => `/country/$${slug}/`)]; return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map((pathname) => `<url><loc>${origin}${pathname}</loc></url>`).join("")}</urlset>`; }
function withTrack(url,track){try{const next=new URL(url);next.searchParams.set("track",track);return next.toString();}catch{return `https://chaturbate.com/in/?tour=${encodeURIComponent(TOUR)}&campaign=${encodeURIComponent(CAMPAIGN)}&track=${encodeURIComponent(track)}`;}}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,"http://localhost"); const pathname=url.pathname;
  // Stripcash / WhiteTraff postback
  if (pathname === "/postback/stripcash" || pathname === "/postback/stripchat") {
    const clickId = url.searchParams.get("click_id") || url.searchParams.get("clickid") || url.searchParams.get("subid") || url.searchParams.get("sid") || url.searchParams.get("memberId") || url.searchParams.get("member_id") || "";
    const payout = url.searchParams.get("payout") || url.searchParams.get("amount") || "";
    const type = url.searchParams.get("type") || url.searchParams.get("event") || "conversion";
    const country = url.searchParams.get("country") || "";
    const query = Object.fromEntries(url.searchParams.entries());
    console.info(JSON.stringify({ event: "stripcash_postback", clickId, payout, type, country, query }));
    // Store the conversion if the database is available
    if (pgPool && clickId) {
      try {
        await pgPool.query(
          `CREATE TABLE IF NOT EXISTS stripcash_conversions (
            id BIGSERIAL PRIMARY KEY,
            received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            click_id VARCHAR(128),
            member_id VARCHAR(128),
            payout NUMERIC,
            type VARCHAR(40),
            country VARCHAR(16),
            raw_query JSONB
          )`
        );
        const amount = Number(String(payout).replace(/[^0-9.-]/g, "")) || 0;
        await pgPool.query(
          `INSERT INTO stripcash_conversions (click_id, member_id, payout, type, country, raw_query)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
          [clickId, url.searchParams.get("memberId") || url.searchParams.get("member_id") || clickId, amount, type, country, JSON.stringify(query)]
        );
      } catch (err) {
        console.warn("stripcash_postback_store_failed", err.message);
      }
    }
    res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
    return res.end("ok");
  }
  if (pathname === "/healthz") return send(res, 200, JSON.stringify({ status: "ok", uptimeSeconds: Math.floor(process.uptime()) }), "application/json; charset=utf-8", { "Cache-Control": "no-store" });
  if (pathname === "/api/health") {
    const health = buildFeedHealthSnapshot({ ...latestFeedRefreshState, bonga: latestFeedRefreshState.bonga }, Date.now());
    return send(res, 200, JSON.stringify({ status: health.status, uptimeSeconds: Math.floor(process.uptime()), feed: health }), "application/json; charset=utf-8", { "Cache-Control": "no-store" });
  }
  if(pathname==="/robots.txt") return send(res,200,`User-agent: *\nAllow: /\nDisallow: /admin.html\nDisallow: /dashboard.html\nDisallow: /dashboard-hub.html\nDisallow: /dashboard-v2.html\nDisallow: /dashboard-ui.html\nDisallow: /analytics-dashboard.html\nDisallow: /campaign-center.html\nDisallow: /promotools.html\nDisallow: /revenue.html\nDisallow: /go/\nDisallow: /bgo/\nDisallow: /api/\nSitemap: ${pageOrigin(req)}/sitemap.xml\n`,"text/plain");
  if (pathname === "/sitemap.xml") {
    const feed = await rooms(req);
    const routeHealth = summarizeCountryRouteHealth({ providerHealth: feed.providerHealth, rooms: feed.rooms });
    const diagnostics = getCountrySitemapDiagnostics({
      marketMeta: MARKET_META,
      countryContent: COUNTRY_PAGE_CONTENT,
      rooms: feed.rooms,
      feedHealth: routeHealth.feedHealth,
      providerHealth: feed.providerHealth
    });
    console.info("[country-sitemap]", JSON.stringify({ status: 200, ...diagnostics }));
    return send(res, 200, sitemap(pageOrigin(req), diagnostics.eligibleCountrySlugs), "application/xml");
  }
  if (pathname === "/sitemap/" || pathname === "/sitemap") {
    const feed = await rooms(req);
    const countryEntries = Object.entries(COUNTRY_PAGE_CONTENT).map(([slug, country]) => ({ slug, code: country.code, name: country.name }));
    return send(res, 200, buildHtmlSitemap(pageOrigin(req), feed.rooms, countryEntries), "text/html; charset=utf-8");
  }
  if(pathname==="/broadcast"||pathname==="/broadcast/"){const html=fs.readFileSync(path.join(PUBLIC,"broadcast.html"),"utf8");return send(res,200,html,"text/html; charset=utf-8",visitCookieHeaders(req, pathname));}
  if(pages[pathname])return send(res,200,pages[pathname],"text/html; charset=utf-8");
  if(pathname==="/visits"){if(!STATS_KEY||url.searchParams.get("key")!==STATS_KEY)return send(res,404,"Not found","text/plain");const stats=(await statsFromDb())||readStats();const countryRows=Object.entries(stats.countries||{}).sort((a,b)=>b[1]-a[1]).map(([iso,count])=>`<tr><td>${NAMES[iso]||iso}</td><td>${iso}</td><td>${count}</td></tr>`).join("");const categoryRows=Object.entries(stats.byCountryCategory||{}).sort((a,b)=>b[1]-a[1]).map(([key,count])=>{const[iso,category]=key.split(":");return `<tr><td>${NAMES[iso]||iso}</td><td>${category}</td><td>${count}</td></tr>`;}).join("");const sourceRows=Object.entries(stats.byCountrySource||{}).sort((a,b)=>b[1]-a[1]).map(([key,count])=>{const[iso,source]=key.split(":");return `<tr><td>${NAMES[iso]||iso}</td><td>${source}</td><td>${count}</td></tr>`;}).join("");const platformRows=Object.entries(stats.byPlatform||{}).sort((a,b)=>b[1]-a[1]).map(([platform,count])=>`<tr><td>${platform}</td><td>${count}</td></tr>`).join("");return send(res,200,`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>NightCamFinds Click Stats</title><style>body{font-family:system-ui,sans-serif;max-width:1100px;margin:40px auto;padding:0 16px}table{border-collapse:collapse;width:100%;margin:12px 0 32px}th,td{border:1px solid #ddd;padding:8px;text-align:left}th{background:#f4f4f4}.muted{color:#666}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}.kpi{padding:16px;border:1px solid #ddd;border-radius:10px}.kpi strong{font-size:1.7rem;display:block}</style></head><body><h1>NightCamFinds affiliate click stats</h1><p class="muted">Aggregate redirect clicks only. Country comes from a trusted CDN/proxy header when available.</p><div class="grid"><div class="kpi"><span>Total clicks</span><strong>${stats.total||0}</strong></div><div class="kpi"><span>Countries seen</span><strong>${Object.keys(stats.countries||{}).filter(k=>k!=="UNKNOWN").length}</strong></div><div class="kpi"><span>Last updated</span><strong>${stats.updatedAt?new Date(stats.updatedAt).toLocaleString():"Never"}</strong></div></div><h2>Clicks by platform</h2><table><thead><tr><th>Platform</th><th>Clicks</th></tr></thead><tbody>${platformRows||'<tr><td colspan="2">No clicks yet.</td></tr>'}</tbody></table><h2>Clicks by visitor country</h2><table><thead><tr><th>Country</th><th>ISO</th><th>Clicks</th></tr></thead><tbody>${countryRows||'<tr><td colspan="3">No clicks yet.</td></tr>'}</tbody></table><h2>Clicks by country and category</h2><table><thead><tr><th>Country</th><th>Category</th><th>Clicks</th></tr></thead><tbody>${categoryRows||'<tr><td colspan="3">No clicks yet.</td></tr>'}</tbody></table><h2>Clicks by country and traffic source</h2><table><thead><tr><th>Country</th><th>Source</th><th>Clicks</th></tr></thead><tbody>${sourceRows||'<tr><td colspan="3">No clicks yet.</td></tr>'}</tbody></table><p><a href="/api/stats?key=${encodeURIComponent(STATS_KEY)}">JSON export</a> · <a href="/api/stats.csv?key=${encodeURIComponent(STATS_KEY)}">CSV export</a></p></body></html>`,`text/html; charset=utf-8");}
  if(pathname==="/api/stats"){if(!STATS_KEY||url.searchParams.get("key")!==STATS_KEY)return send(res,404,"Not found","text/plain");return send(res,200,JSON.stringify((await statsFromDb())||readStats()),"application/json");}
  if(pathname==="/api/stats.csv"){if(!STATS_KEY||url.searchParams.get("key")!==STATS_KEY)return send(res,404,"Not found","text/plain");const stats=(await statsFromDb())||readStats();const rows=[["country","category","source","clicks"]];for(const[key,count]of Object.entries(stats.byCountryCategory||{})){const[country,category]=key.split(":");rows.push([country,category,"all",count]);}const csv=rows.map(row=>row.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(",")).join("\n");res.writeHead(200,{"Content-Type":"text/csv; charset=utf-8","Content-Disposition":"attachment; filename=nightcamfinds-clicks.csv","X-Content-Type-Options":"nosniff","Cache-Control":"no-store"});return res.end(csv);}
  if(pathname==="/api/rooms"){
  const feed=await rooms(req);
  const coverage=url.searchParams.get("coverage")==="1"?summarizeRoomCoverage(feed.rooms):null;
  const category=url.searchParams.get("category")||"all";
  const country=(url.searchParams.get("country")||"").toUpperCase();
  const region=(url.searchParams.get("region")||"").trim();
  const roomSize=(url.searchParams.get("roomSize")||"").trim().toLowerCase();
  const language=(url.searchParams.get("language")||"").trim().toLowerCase();
  const tag=(url.searchParams.get("tag")||"").trim().toLowerCase();
  const platform=(url.searchParams.get("platform")||"").toLowerCase();
  const q=(url.searchParams.get("q")||"").toLowerCase();
  const sort=url.searchParams.get("sort")||"recommended";
  const limit=Math.max(1,Math.min(60,Number.parseInt(url.searchParams.get("limit")||"60",10)||60));
  const offset=Math.max(0,Math.min(100000,Number.parseInt(url.searchParams.get("offset")||"0",10)||0));
  const preferredPlatform=sort==="recommended"?await approvedCountryPlatformPreference(visitorCountry(req)):null;
  const regionFor=room=>getDiscoveryRegion({country:room.country,partnerRegion:room.partnerRegion,apiRegion:room.apiRegion});
  const languagesFor=room=>String(room.languages||"").split(/[,;|]/).map(value=>value.trim()).filter(Boolean);
  let list=feed.rooms.slice();
  if(["female","male","trans","couples"].includes(category)){
    list=list.filter(r=>r.gender===category);
    list=list.filter(r=>r.platform==="chaturbate"||r.platform==="stripchat");
  }
  if(category==="hd")list=list.filter(r=>r.isHd);
  if(category==="new")list=list.filter(r=>r.isNew);
  if(country)list=list.filter(r=>r.country===country);
  if(region)list=list.filter(r=>(r.region||regionFor(r))===region);
  if(roomSize==="intimate")list=list.filter(r=>Number(r.viewerCount||0)<=50);
  if(roomSize==="mid-sized")list=list.filter(r=>Number(r.viewerCount||0)>50&&Number(r.viewerCount||0)<=500);
  if(roomSize==="high-traffic")list=list.filter(r=>Number(r.viewerCount||0)>500);
  if(language)list=list.filter(r=>languagesFor(r).some(value=>value.toLowerCase()===language));
  if(tag)list=list.filter(r=>(Array.isArray(r.tags)?r.tags:[]).some(value=>String(value).toLowerCase()===tag));
  if(["chaturbate","bongacams","stripchat"].includes(platform))list=list.filter(r=>r.platform===platform);
  if(q)list=list.filter(r=>`${r.displayName} ${r.roomSubject} ${r.country} ${r.location} ${r.platformName} ${r.languages}`.toLowerCase().includes(q));
  list=rankRoomsByPreferredPlatform(list,preferredPlatform,sort);
  list=interleavePlatforms(list);
  const countries=[...new Set(feed.rooms.map(r=>r.country).filter(Boolean))].sort();
  const platforms=[...new Set(feed.rooms.map(r=>r.platform).filter(Boolean))].sort();
  const regions=[...new Set(feed.rooms.map(r=>r.region||regionFor(r)))].sort((a,b)=>{const ai=REGION_ORDER.indexOf(a),bi=REGION_ORDER.indexOf(b);return (ai<0?REGION_ORDER.length:ai)-(bi<0?REGION_ORDER.length:bi)||a.localeCompare(b);});
  const languages=[...new Set(feed.rooms.flatMap(languagesFor))].sort((a,b)=>a.localeCompare(b));
  const tagCounts=new Map();
  for(const room of feed.rooms)for(const value of Array.isArray(room.tags)?room.tags:[]){const cleanTag=String(value).normalize("NFKC").trim().replace(/^#/, "");if(cleanTag.length<2||cleanTag.length>30||/[<>\u0000-\u001f]/.test(cleanTag)||/\b(teen|underage|child|kid|preteen|lolita)\b/i.test(cleanTag))continue;const key=cleanTag.toLowerCase();tagCounts.set(key,(tagCounts.get(key)||0)+1);}
  const popularTags=[...tagCounts.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,18).map(([tag,count])=>({tag,count}));
  if (url.searchParams.get("summary") === "1") { const diagnostics = url.searchParams.get("diagnostics") === "1" ? { basis: "normalized_partner_feed_snapshot", rawProviderPayloadsAvailable: false, refreshId: latestProviderDiagnosticsSnapshot?.refreshId || null, refreshedAt: latestProviderDiagnosticsSnapshot?.refreshedAt || null, bongaRawFieldSchemaAvailable: Boolean(latestProviderDiagnosticsSnapshot?.bongaRawFieldSchema), providers: summarizeProviderFeedQuality(feed.rooms), ...(latestProviderDiagnosticsSnapshot?.bongaRawFieldSchema ? { bongaRawFieldSchema: latestProviderDiagnosticsSnapshot.bongaRawFieldSchema } : {}), providerIngestion: latestProviderDiagnosticsSnapshot?.providerIngestion || { chaturbateRegions: [], bongacams: null } } : null; return send(res,200,JSON.stringify({liveCount:list.length,platforms,regions,languages,notice:feed.notice,...(coverage?{coverage}:{}),...(diagnostics?{diagnostics}:{})}),"application/json"); }
  const page=list.slice(offset,offset+limit);
  const regionalRooms=buildRegionalRoomGroups(list,sort,8);
  const homepageTopRooms = buildTopRoomsByProviderCategory(feed.rooms);
  const topChaturbateByCategory = homepageTopRooms.chaturbate;
  const topBongaByCategory = homepageTopRooms.bongacams;
  return send(res,200,JSON.stringify({rooms:page,regionalRooms,topChaturbateByCategory,topBongaByCategory,liveCount:list.length,offset,limit,hasMore:offset+page.length<list.length,countries,platforms,regions,languages,notice:feed.notice,popularTags,tier1:isPriorityMarket(visitorCountry(req)),preferredPlatform,alternativePlatform:preferredPlatform?(preferredPlatform==="chaturbate"?"bongacams":"chaturbate"):null,...(coverage?{coverage}:{})}),"application/json");
}
if(pathname==="/api/surprise"){const feed=await rooms(req);const room=feed.rooms[Math.floor(Math.random()*Math.min(feed.rooms.length,40))]||null;return send(res,room?200:503,JSON.stringify({room}),"application/json");}
  if (pathname.startsWith("/bgo/") || pathname.startsWith("/go/")) {
    const isBonga = pathname.startsWith("/bgo/");
    const id = decodeURIComponent(pathname.slice(isBonga ? 5 : 4));
    const username = id.split(":").pop();
    const isStripchat = id.toLowerCase().startsWith("stripchat:");
    const platform = isBonga ? "bongacams" : isStripchat ? "stripchat" : "chaturbate";
    if (!username || ["directory", "featured"].includes(username.toLowerCase()) || username.length > 64 || !/^[a-z0-9_-]+$/i.test(username)) {
      return send(res, 404, "Room not found", "text/plain; charset=utf-8");
    }
    const src = cleanLabel(url.searchParams.get("src"), "cb-card", 80);
    const category = cleanLabel(url.searchParams.get("cat"), "unknown", 40);
    const rawSource = cleanLabel(url.searchParams.get("utm_source") || url.searchParams.get("source"), "unknown", 40);
    const rawMedium = cleanLabel(url.searchParams.get("utm_medium") || url.searchParams.get("medium"), "unknown", 80);
    const rawCampaign = cleanLabel(url.searchParams.get("utm_campaign") || url.searchParams.get("campaign"), "unknown", 80);
    const attribution = normalizeClickAttribution({ source: rawSource, medium: rawMedium, campaign: rawCampaign });
    const source = attribution.source;
    // Ignore the client-controlled evidence parameter. This records only how the label reached this endpoint.
    // URL-supplied source labels remain self-reported and are not proof of the visitor's true origin.
    const sourceEvidence = rawSource !== "unknown" ? "url_parameter" : "unknown";
    const medium = attribution.medium;
    const campaign = attribution.campaign;
    const suppliedContent = cleanLabel(url.searchParams.get("utm_content") || url.searchParams.get("content"), "", 72);
    // Keep the room identifier first so long promo labels cannot truncate it.
    const content = cleanLabel(["room-" + username, suppliedContent].filter(Boolean).join(":"), "room-" + username, 120);
    const country = visitorCountry(req);
    const agent = String(req.headers["user-agent"] || "").toLowerCase();
    const device = /mobile|android|iphone|ipad/.test(agent) ? "mobile" : "desktop";
    const clickId = "ncf_" + Date.now().toString(36) + "_" + require("crypto").randomBytes(8).toString("hex");
    const queryVisitId = url.searchParams.get("vid") || "";
    const cookieVisitId = cookieValue(req, "ncf_visit_id") || "";
    const visitIdentity = resolveVisitIdentity({
      queryVisitId,
      cookieVisitId,
      createVisitId: () => require("crypto").randomBytes(16).toString("hex")
    });
    const visitId = visitIdentity.visitId;
    const isOwnerTraffic = verifyOwnerCookie(cookieValue(req, OWNER_COOKIE_NAME), process.env.SESSION_SECRET || "");
    const visitIdOrigin = visitIdentity.origin;
    const rateLimitIdentity = {
      ip: trustedCloudflareClientIp(req),
      // Query-string visit IDs are visitor-controlled. Only an established
      // first-party visit cookie participates in the visit-key limit.
      visitId: visitIdOrigin === "cookie" ? visitId : null
    };
    let rateLimitResult;
    if (redirectRateLimiter) {
      try {
        rateLimitResult = await redirectRateLimiter(rateLimitIdentity);
      } catch (error) {
        if (!redirectRateLimitDegradedLogged) {
          redirectRateLimitDegradedLogged = true;
          console.warn(JSON.stringify({ event: "affiliate_redirect_rate_limit_storage_error_using_memory_fallback", platform, code: String(error.code || "unknown").slice(0, 32) }));
        }
        rateLimitResult = emergencyRedirectRateLimiter(rateLimitIdentity);
      }
    } else {
      if (!redirectRateLimitDegradedLogged) {
        redirectRateLimitDegradedLogged = true;
        console.warn(JSON.stringify({ event: "affiliate_redirect_rate_limit_unavailable_using_memory_fallback", platform }));
      }
      rateLimitResult = emergencyRedirectRateLimiter(rateLimitIdentity);
    }
    if (!rateLimitResult.allowed) {
      console.warn(JSON.stringify({ event: "affiliate_redirect_rate_limited", platform, scopes: rateLimitResult.limitedScopes }));
      return send(res, 429, "Too many requests. Please try again shortly.", "text/plain; charset=utf-8", { "Cache-Control": "no-store", "Retry-After": "60" });
    }
    const isSafeLandingPath = value => typeof value === "string" && value.startsWith("/") && !value.startsWith("//") && value.length <= 255 && !/[\r\n]/.test(value);
    const queryLandingPath = url.searchParams.get("lp") || "";
    const cookieLandingPath = cookieValue(req, "ncf_landing_path");
    const landingPath = isSafeLandingPath(queryLandingPath) ? queryLandingPath : isSafeLandingPath(cookieLandingPath) ? cookieLandingPath : pathname;
    const room = isBonga ? (await rooms(req)).rooms.find(r => r.platform === platform && r.username === username) : null;
    if (isBonga && !room) return send(res, 404, "Live room not found", "text/plain; charset=utf-8");
    await countClick({ src, country, category, source, sourceEvidence, campaign, medium, content, device, clickId, platform, visitId, landingPath, pageType: resolvePageType(landingPath), trafficClass: classifyUserAgent(agent), isOwnerTraffic });
    // This diagnostic records provenance without treating a fallback ID as a
    // previously established browsing session or storing raw visitor data.
    console.info(JSON.stringify({
      event: "affiliate_redirect_visit_identity",
      clickId,
      platform,
      visitIdOrigin,
      identityConflict: visitIdentity.identityConflict === true,
      landingPath
    }));
    let target;
    if (isBonga) {
      // Use the track link for room clicks (member traffic).
      // Model recruitment continues to use the separate model-ref link.
      const destination = new URL("https://bongacams4.com/track");
      destination.searchParams.set("c", BONGA_CAMPAIGN);
      // Optional: append username if the track endpoint supports it
      if (username) destination.searchParams.set("u", username);
      target = destination.toString();
    } else if (isStripchat) {
      const userId = "b1c1840c31389972a7e99d13ae71c1ec54e374f247fccab3864affe0a95eaeae";
      const base = new URL("https://go.septaent.com");
      base.searchParams.set("path", username);
      base.searchParams.set("userId", userId);
      base.searchParams.set("click_id", clickId);
      base.searchParams.set("sid", clickId);
      target = base.toString();
    } else {
      const built = buildChaturbateUrl({
        // Use the canonical affiliate entry point and bind the destination room
        // below. Feed URLs are deliberately not trusted as destination targets.
        roomUrl: "",
        campaign: CAMPAIGN,
        tour: TOUR,
        track: src,
        clickId,
        source,
        medium,
        utmCampaign: campaign
      });
      if (built.ok) {
        const destination = new URL(built.url);
        if (destination.pathname === "/in/") destination.searchParams.set("room", username);
        target = destination.toString();
      } else {
        target = "https://chaturbate.com/in/?tour=" + encodeURIComponent(TOUR)
          + "&campaign=" + encodeURIComponent(CAMPAIGN)
          + "&track=" + encodeURIComponent(src)
          + "&room=" + encodeURIComponent(username)
          + "&click_id=" + encodeURIComponent(clickId)
          + "&sid=" + encodeURIComponent(clickId)
          + "&source=" + encodeURIComponent(source)
          + "&utm_medium=" + encodeURIComponent(medium)
          + "&utm_campaign=" + encodeURIComponent(campaign);
      }
    }
    const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
    const secureCookies = forwardedProto === "https" || Boolean(req.socket && req.socket.encrypted);
    const setCookies = buildVisitCookieHeaders({
      existingVisitCookie: cookieVisitId,
      existingLandingCookie: cookieValue(req, "ncf_landing_path"),
      visitId,
      landingPath,
      secure: secureCookies
    });
    const redirectHeaders = { Location: target, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
    if (setCookies.length) redirectHeaders["Set-Cookie"] = setCookies;
    res.writeHead(302, redirectHeaders);
    return res.end();
  }
  // Serve the static guides before the generic trailing-slash SPA route.
  if (pathname === "/guides") {
    res.writeHead(301, { Location: "/guides/" + url.search, "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" });
    return res.end();
  }
  const guideRoute = pathname.match(/^\/guides\/(?:([a-z0-9-]+\.html))?$/);
  if (guideRoute) {
    const guideName = guideRoute[1] || "index.html";
    if (guideName !== "index.html" && !GUIDE_PAGES.includes(guideName)) return send(res, 404, "Not found", "text/plain");
    let guideHtml = fs.readFileSync(path.join(GUIDES_DIR, guideName), "utf8");
    // Registry guides (src/config/guide-registry.cjs) are listed only when published.
    if (guideName === "index.html") guideHtml = guideRegistry.injectGuidesIndex(guideHtml);
    return send(res, 200, guideHtml, "text/html; charset=utf-8");
  }
  // Published guides from the registry are served at /guides/<slug>/ (drafts 404).
  const registryGuideRoute = pathname.match(/^\/guides\/([a-z0-9-]+)(\/?)$/);
  if (registryGuideRoute) {
    const registryGuide = guideRegistry.findPublishedGuide(registryGuideRoute[1]);
    if (!registryGuide) return send(res, 404, "Not found", "text/plain");
    if (!registryGuideRoute[2]) {
      res.writeHead(301, { Location: pathname + "/" + url.search, "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" });
      return res.end();
    }
    return send(res, 200, guideRegistry.renderGuidePage(registryGuide, "https://nightcamfinds.com"), "text/html; charset=utf-8");
  }
  // Serve standalone earning content before the generic trailing-slash SPA route.
  // Otherwise /earn/ is treated as an unknown category and rendered from index.html.
  if (pathname === "/earn" || pathname === "/earn/") {
    // CHATURBATE_EARN_ROOM controls the room= parameter on this page (default masterteja).
    const earnHtml = applyChaturbateEarnRoom(fs.readFileSync(path.join(PUBLIC, "earn.html"), "utf8"));
    return send(res, 200, earnHtml, "text/html; charset=utf-8");
  }
  const countryRoute = pathname.match(/^\/country\/([a-z]{2})\/$/i);
  if (countryRoute) {
    const feed = await rooms(req);
    const iso = countryRoute[1].toUpperCase();
    const countryRooms = interleavePlatforms(rankRoomsByPreferredPlatform(feed.rooms.filter((room) => room.country === iso), null, "recommended"));
    const routeHealth = summarizeCountryRouteHealth({ providerHealth: feed.providerHealth, rooms: countryRooms });
    const roomMarkup = renderRoomCards(countryRooms.slice(0, 60), { category: "all", pagePath: pathname });
    const eligibleCountrySlugs = getEligibleCountrySitemapSlugs({ marketMeta: MARKET_META, countryContent: COUNTRY_PAGE_CONTENT, rooms: feed.rooms });
    const countryHtml = getCountryPage(countryRoute[1], pageOrigin(req), roomMarkup, routeHealth.indexable, eligibleCountrySlugs);
    if (!countryHtml) {
      console.info("[country-route]", JSON.stringify({ country: iso, status: 404, contentAvailable: false, feedHealth: routeHealth.feedHealth, roomCount: routeHealth.roomCount, qualifyingRoomCount: routeHealth.qualifyingRoomCount, indexable: routeHealth.indexable }));
      return send(res, 404, "Country page not found", "text/plain; charset=utf-8");
    }
    console.info("[country-route]", JSON.stringify({ country: iso, status: 200, contentAvailable: true, feedHealth: routeHealth.feedHealth, roomCount: routeHealth.roomCount, qualifyingRoomCount: routeHealth.qualifyingRoomCount, indexable: routeHealth.indexable }));
    return send(res, 200, countryHtml, "text/html; charset=utf-8", visitCookieHeaders(req, pathname));
  }
  const file=pathname==="/"||pathname.endsWith("/")?"/index.html":pathname;const safe=path.normalize(file).replace(/^(\.\.[/\\])+/,"");const full=path.join(PUBLIC,safe);const market=pathname.match(/^\/country\/([a-z]{2})\/$/);const forced=market?MARKETS.find(([slug])=>slug===market[1]):null;if(pathname.endsWith("/")||forced){
  let html=fs.readFileSync(path.join(PUBLIC,"index.html"),"utf8")
    .replaceAll("__ORIGIN__",pageOrigin(req))
    .replace("__COUNTRY__",visitorCountry(req))
    .replace("__FORCE__",forced?forced[1]:"")
    .replace("__LANG__",langFor(forced?forced[1]:visitorCountry(req)));
  const feed = await rooms(req);
  const routeKey = pathname.replace(/^\/+|\/+$/g, "") || "all";
  const pageCopy = {
    all:["Independent discovery","Free Live Cams Directory","Explore live webcam rooms from around the world. Free to browse; rooms open on Chaturbate or BongaCams.","Free Live Cams Directory | Chaturbate & BongaCams | NightCamFinds"],
    live:["Live now","Rooms that are live now","Currently online rooms from partner platforms. Counts and subjects come from the feed and can change every minute.","Live cams now — NightCamFinds"],
    female:["Female live rooms","Browse female live cam rooms online","Explore female live cam rooms currently listed on Chaturbate and BongaCams. Filter by country, compare viewer activity and room details, then follow a tracked link to the partner platform.","Female Live Cams Online | Chaturbate & BongaCams | NightCamFinds"],
    male:["Male live rooms","Find male live webcam rooms online","Browse male live webcam rooms currently listed by Chaturbate and BongaCams. Compare live viewer activity, country information and room details before opening a room on its partner platform.","Male Live Cams Online | Chaturbate & BongaCams | NightCamFinds"],
    trans:["Trans live rooms","Discover trans live webcam rooms","Explore public trans live cam rooms on NightCamFinds. Compare room activity and available details, then continue to the partner platform hosting the stream.","Trans Live Cams Online | Chaturbate & BongaCams | NightCamFinds"],
    couples:["Couples live rooms","Find couples live cam rooms online","Discover couples cams currently listed on Chaturbate and BongaCams. Compare viewer activity, room details and available country information, then continue to the partner platform to watch and chat.","Couples Live Cams Online | Chaturbate & BongaCams | NightCamFinds"],
    hd:["HD","Find HD live cams","Browse rooms the feed marks as HD. Quality can change with the broadcaster's connection.","HD live cams — NightCamFinds"],
    new:["New","Find new live broadcasters","Browse rooms marked new in the live feed. Availability changes as broadcasters come online and offline.","New live cams — NightCamFinds"],
    popular:["Popular","Find the most watched live rooms","Browse rooms sorted by current viewer count and continue to the broadcaster's room on its partner platform.","Popular live cams — NightCamFinds"],
    countries:["Countries","Find live cams by country","Browse Chaturbate and BongaCams rooms by country. Choose a country to compare currently listed live rooms, categories and viewer activity; country labels depend on partner-feed information and may be unavailable for some rooms.","Live Cams by Country | Chaturbate & BongaCams | NightCamFinds"]
  };
  const categorySeoContent = {
    countries: {
      name: "Live cam rooms by country",
      title: "Live Cams by Country | Chaturbate & BongaCams | NightCamFinds",
      description: "Find Chaturbate and BongaCams live cams by country. Browse current room listings, compare viewer activity and available categories, then open rooms on their partner platforms.",
      paragraphs: [
        "Find live cams by country using the location information supplied in Chaturbate and BongaCams partner feeds. Select a country to browse currently listed rooms, compare available categories and viewer activity, and continue to the platform hosting the room.",
        "Searches such as Chaturbate by country and Chaturbate Germany are useful starting points for country-based discovery. Country labels are supplied by partner feeds, may be missing or inaccurate, and do not verify a broadcaster's residence. Room availability changes frequently. NightCamFinds is an independent 18+ discovery directory and does not host streams or operate partner accounts."
      ]
    },
    female: {
      name: "Female live cam rooms online",
      title: "Female Live Cams Online | Chaturbate & BongaCams | NightCamFinds",
      description: "Browse female live cam rooms from Chaturbate and BongaCams. Compare viewer activity, country details and current listings.",
      paragraphs: [
        "Discover female live cam rooms online from the public listings supplied by Chaturbate and BongaCams. Compare current viewer activity, room subjects, country information and platform before choosing a listing. Rooms can go offline or change while you browse.",
        "Use the country and platform information shown with each room to narrow your discovery. Viewer counts are a snapshot, not a guarantee of what is happening inside a stream. Open a room on its partner platform to watch, chat and review that platform’s account, moderation and payment options.",
        "Female rooms on this page are mixed from Chaturbate and BongaCams so neither platform crowds out the other. Smaller rooms with a handful of viewers often mean more one-to-one chat, while the busiest rooms tend to be fast-moving group shows. Filters on the page let you narrow by country, language and room size."
      ]
    },
    male: {
      name: "Male live webcam rooms",
      title: "Male Live Cams Online | Chaturbate & BongaCams | NightCamFinds",
      description: "Find male live webcam rooms from Chaturbate and BongaCams. Compare viewer activity, country details and current listings.",
      paragraphs: [
        "Use the male live webcam directory to compare public rooms categorized as male by Chaturbate and BongaCams feeds. Viewer counts and room details are live-feed snapshots, so availability can change quickly.",
        "NightCamFinds is an independent directory. Streams, accounts, moderation and payments are provided by the external platform linked from each room.",
        "This page covers male performers, including gay and bi rooms, and solo guys. Most male rooms currently come from Chaturbate, whose feed carries a much larger male category; BongaCams rooms appear here whenever its feed lists male broadcasters. Sort by viewers to find busy shows, or browse quieter rooms for more direct chat.",
        "Country labels on male rooms come from the partner feeds and are optional, so the country filter may show fewer rooms than the full list. Room subjects and tags are written by broadcasters and are screened for prohibited wording before they are listed."
      ]
    },
    trans: {
      name: "Trans live webcam rooms",
      title: "Trans Live Cams Online | Chaturbate & BongaCams | NightCamFinds",
      description: "Discover public trans live webcam rooms and compare current room activity and available details across partner platforms.",
      paragraphs: [
        "Explore public rooms categorized as trans by partner feeds. Room availability and viewer activity are temporary feed details and may change throughout the day.",
        "Choose a room using the information available, then continue to the partner platform for its stream, account controls, community rules and optional paid features.",
        "Trans rooms include trans women, trans men and non-binary performers as categorised by each platform. Labels come from the platforms rather than NightCamFinds, and broadcasters choose how they describe themselves in their room subject. Be respectful in chat and follow the partner platform’s community rules."
      ]
    },
    couples: {
      name: "Couples live webcam rooms",
      title: "Couples Live Cams Online | NightCamFinds",
      description: "Browse couples live cam rooms from Chaturbate and BongaCams. Compare viewer activity, country details and current listings.",
      paragraphs: [
        "Browse couples cams from public Chaturbate and BongaCams room listings. Compare viewer activity, room descriptions and available country information to find a live room that matches your interests. Listings can change as broadcasters go online and offline.",
        "Room availability can change at any time. NightCamFinds does not host video or operate partner accounts; the linked platform provides the stream, moderation and any paid features.",
        "Couples rooms include male-female and same-sex pairs as categorised by each platform. BongaCams labels many couple shows separately, so this page often has a stronger BongaCams mix than the main directory. Compare viewer counts and room subjects, then open the room on its own platform to watch."
      ]
    }
  };
  const category = Object.hasOwn(pageCopy, routeKey) ? routeKey : "all";
  let list = feed.rooms.slice();
  if(["female","male","trans","couples"].includes(category)) {
    list=list.filter(room=>room.gender===category);
    list=list.filter(room=>room.platform==="chaturbate"||room.platform==="stripchat");
  }
  if(category==="hd") list=list.filter(room=>room.isHd);
  if(category==="new") list=list.filter(room=>room.isNew);
  if(forced) list=list.filter(room=>room.country===forced[1]);
  if(category==="popular") list.sort((a,b)=>Number(b.viewerCount||0)-Number(a.viewerCount||0));
  list=rankRoomsByPreferredPlatform(list,null,category==="popular"?"viewers":"recommended");
  list=interleavePlatforms(list);
  list=list.slice(0,200);
  const home = (category==="all"||category==="live") && !forced;
  const roomMarkup = renderRoomCards(list,{category,pagePath:pathname,home});
  const hasRooms = list.length > 0;
  const copy = forced
    ? ["Country directory",`Live cams in ${forced[2]}`,`Browse public rooms associated with ${forced[2]}. Compare categories and current activity before opening a room on its partner platform.`,`Live cams in ${forced[2]} — NightCamFinds`]
    : pageCopy[category];
  html=html.replace('<meta name="robots" content="index,follow">',`<meta name="robots" content="${hasRooms?"index,follow":"noindex,follow"}">`);
  // Unknown trailing-slash paths fall back to the directory shell; keep them out of the index.
  if(!forced&&!Object.hasOwn(pageCopy, routeKey)) html=html.replace('<meta name="robots" content="index,follow">','<meta name="robots" content="noindex,follow">');
  html=html.replaceAll("__CANONICAL__", `${pageOrigin(req)}${pathname}`).replaceAll("__OG_URL__", `${pageOrigin(req)}${pathname}`);
  html=html.replace('<div id="grid" class="grid" aria-live="polite"></div>',`<div id="grid" class="grid" aria-live="polite">${roomMarkup}</div>`);
  html=html.replace('<p id="result-count" class="result-count" aria-live="polite"></p>',`<p id="result-count" class="result-count" aria-live="polite">${hasRooms?list.length+" live rooms":"No live rooms are available right now."}</p>`);
  // Homepage "Top countries": list only countries that are currently eligible for
  // indexing (sitemap-eligible, never the noindexed thin/high-risk markets).
  if (pathname === "/" && html.includes("<!-- TOP_COUNTRIES_START -->")) {
    const topOrder = ["us", "gb", "ca", "au", "de", "nl", "fr", "ie", "nz", "se", "no", "dk", "fi", "ch", "at", "be", "es", "it", "pl", "br", "mx", "co"];
    const eligibleTop = new Set(getEligibleCountrySitemapSlugs({ marketMeta: MARKET_META, countryContent: COUNTRY_PAGE_CONTENT, rooms: feed.rooms }));
    const topItems = topOrder.filter((slug) => eligibleTop.has(slug) && COUNTRY_PAGE_CONTENT[slug]).slice(0, 18)
      .map((slug) => `<li><a href="/country/${slug}/">${String(COUNTRY_PAGE_CONTENT[slug].name).replace(/[&<>"]/g, "")}</a></li>`).join("");
    html = html.replace(/<!-- TOP_COUNTRIES_START -->[\s\S]*?<!-- TOP_COUNTRIES_END -->/, topItems ? `<!-- TOP_COUNTRIES_START --><ul class="top-countries-list">${topItems}</ul><!-- TOP_COUNTRIES_END -->` : "");
  }
  html = renderHeroCopy(html, copy);
  const categorySeo = !forced ? categorySeoContent[category] : null;
  if (categorySeo) {
    const categoryUrl = `${pageOrigin(req)}${pathname}`;
    const eligibleCountrySlugs = getEligibleCountrySitemapSlugs({
      marketMeta: MARKET_META,
      countryContent: COUNTRY_PAGE_CONTENT,
      rooms: feed.rooms
    });
    const countryLinks = eligibleCountrySlugs
      .map((slug) => {
        const country = COUNTRY_PAGE_CONTENT[slug];
        return country ? { name: country.name, href: `/country/${slug}/` } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name));
    html = renderCategorySeoHtml(html, { ...categorySeo, currentPath: pathname, fallbackTitle: copy[3] }, categoryUrl, countryLinks);
  }
  // Pages without dedicated category SEO (HD, New, Popular) still get their own server-rendered title and description.
  if (!categorySeo && !forced && category !== "all" && Object.hasOwn(pageCopy, routeKey)) {
    const esc = (value) => String(value || "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
    html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(copy[3])}</title>`)
      .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(copy[2])}">`)
      .replace(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${esc(copy[3])}">`)
      .replace(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${esc(copy[2])}">`);
  }
  return send(res,200,html,"text/html; charset=utf-8",visitCookieHeaders(req, pathname));
}
  if(!full.startsWith(PUBLIC)||!fs.existsSync(full)||fs.statSync(full).isDirectory())return send(res,404,"Not found","text/plain");const types={".html":"text/html",".css":"text/css",".js":"text/javascript",".svg":"image/svg+xml"};send(res,200,fs.readFileSync(full),types[path.extname(full)]||"application/octet-stream");
});
server.listen(PORT,()=>console.log(`NightCamFinds listening on ${PORT}`));
