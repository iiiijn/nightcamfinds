const grid = document.querySelector("#grid");
const loadMoreButton = document.querySelector("#load-more");
let currentOffset = 0;
const notice = document.querySelector("#notice");
const gate = document.querySelector("#gate");
const countEl = document.querySelector("#result-count");
const sort = document.querySelector("#sort");
const q = document.querySelector("#q");
const countrySelect = document.querySelector("#country");
const regionSelect = document.querySelector("#region");
const languageSelect = document.querySelector("#language");
let selectedTag = "";

let ageAccepted = false;
try { ageAccepted = localStorage.getItem("ncf18") === "1"; } catch (_) {}
if (ageAccepted && gate) gate.hidden = true;
document.querySelector("#enter")?.addEventListener("click", () => {
  try { localStorage.setItem("ncf18", "1"); } catch (_) {}
  document.documentElement.classList.add("ok");
  document.documentElement.classList.remove("age-pending");
  if (gate) gate.hidden = true;
});

const PAGES = {
  all: ["Independent discovery", "Who's live in your country, tonight.", "Explore live rooms, compare viewer counts, and open a room on Chaturbate or BongaCams. NightCamFinds does not stream video itself.", "NightCamFinds — Live cam directory"],
  live: ["Live now", "Rooms that are live now", "Currently online rooms from partner platforms. Counts and subjects come from the feed and can change every minute.", "Live cams now — NightCamFinds"],
  female: ["Women", "Live Female Cams & Webcam Models", "Discover live female cams from Chaturbate and BongaCams. Browse free public rooms by country, language, or viewer count. Open a room on the partner platform to chat or tip. NightCamFinds is an independent directory.", "Live Female Cams | Free Webcam Girls | NightCamFinds"],
  male: ["Men", "Live Male Cams & Male Webcam Models", "Browse live male cams and gay cams from partner platforms. Filter by country or popularity, then continue to the room on Chaturbate or BongaCams. Independent 18+ directory.", "Live Male Cams | Gay Cams | NightCamFinds"],
  trans: ["Trans", "Live Trans Cams & Transgender Models", "Find live trans cams and transgender webcam models. Browse public rooms by country or tags, then open the room on its partner platform. NightCamFinds does not host video.", "Live Trans Cams | Transgender Webcam | NightCamFinds"],
  couples: ["Couples", "Live Couples Cams & Couple Webcam Shows", "Watch live couples cams and couple shows from Chaturbate and BongaCams. Filter rooms by country or viewer activity and open on the partner site. Independent directory for 18+.", "Live Couples Cams | Couple Webcam | NightCamFinds"],
  hd: ["HD", "Find HD live cams", "Browse rooms the feed marks as HD. Quality can change with the broadcaster's connection.", "HD live cams — NightCamFinds"],
  new: ["New", "Find new live broadcasters", "Browse rooms marked new in the live feed. Availability changes as broadcasters come online and offline.", "New live cams — NightCamFinds"],
  popular: ["Popular", "Find the most watched live rooms", "Browse rooms sorted by current viewer count and continue to the broadcaster's room on its partner platform.", "Popular live cams — NightCamFinds"],
  countries: ["Countries", "Live cams by country", "Pick a country to filter rooms that publish a country code. Not every room includes one.", "Live cams by country — NightCamFinds"]
};

const path = location.pathname.replaceAll("/", "") || "all";
const category = PAGES[path] ? path : "all";
const page = PAGES[category];
const queryParams = new URLSearchParams(location.search);
const kicker = document.querySelector("#kicker");
if (kicker) kicker.textContent = page[0];
const pageTitle = document.querySelector("#page-title");
if (pageTitle && page[1]) pageTitle.textContent = page[1];
const pageIntro = document.querySelector("#page-intro");
if (pageIntro) pageIntro.textContent = page[2];
document.title = page[3];
document.querySelector('meta[name="description"]').setAttribute("content", page[2]);
document.querySelector('link[rel="canonical"]').href = location.origin + location.pathname;
if (category === "popular" || queryParams.get("sort") === "viewers") sort.value = "viewers";
document.querySelectorAll("nav a").forEach((a) => {
  if (a.getAttribute("href") === location.pathname) a.setAttribute("aria-current", "page");
});

// Make filter chips functional
document.querySelectorAll(".filter-chip").forEach(chip => {
  chip.style.cursor = "pointer";
  chip.addEventListener("click", () => {
    const label = chip.textContent.trim().toLowerCase();
    if (label === "hd") location.href = "/hd/";
    else if (label === "new") location.href = "/new/";
    else if (label === "couples") location.href = "/couples/";
    else if (label === "most viewers") {
      const url = new URL(location.href);
      url.searchParams.set("sort", "viewers");
      location.href = url.toString();
    } else if (label === "english") {
      const url = new URL(location.href);
      url.searchParams.set("language", "en");
      location.href = url.toString();
    } else if (label === "mobile") {
      chip.style.opacity = "0.6";
    }
  });
});

const NAMES = {"US":"United States","CA":"Canada","GB":"United Kingdom","IE":"Ireland","AU":"Australia","NZ":"New Zealand","DE":"Germany","AT":"Austria","CH":"Switzerland","FR":"France","BE":"Belgium","NL":"Netherlands","LU":"Luxembourg","SE":"Sweden","NO":"Norway","DK":"Denmark","FI":"Finland","IS":"Iceland","JP":"Japan","SG":"Singapore","CZ":"Czechia","EE":"Estonia","IL":"Israel","IT":"Italy","SK":"Slovakia","RU":"Russia","SI":"Slovenia","PL":"Poland","LV":"Latvia","GR":"Greece","ES":"Spain","LT":"Lithuania","AE":"United Arab Emirates","RO":"Romania","HU":"Hungary","TR":"Turkey","CY":"Cyprus","BG":"Bulgaria","HR":"Croatia","PT":"Portugal","MK":"North Macedonia","ZA":"South Africa","BH":"Bahrain","JO":"Jordan","RS":"Serbia","AR":"Argentina","KZ":"Kazakhstan","UA":"Ukraine","BY":"Belarus","CN":"China","MX":"Mexico","MD":"Republic of Moldova","BA":"Bosnia and Herzegovina","BR":"Brazil","EG":"Egypt","IN":"India","CO":"Colombia","CL":"Chile","PE":"Peru","VE":"Venezuela","PH":"Philippines","TH":"Thailand","KE":"Kenya"};
const QUICK = ["US","GB","CA","IE","AU","NZ","DE","FR","NL","SE","NO","DK","FI","CH","AT","BE","LU","IS"];

const hinted = document.querySelector('meta[name="ncf-country"]')?.content || "";
const forced = document.querySelector('meta[name="ncf-force"]')?.content || "";
const campaignCountry = /^[a-z]{2}$/i.test(queryParams.get("ncf_country") || "") ? queryParams.get("ncf_country").toUpperCase() : "";
const campaignPlatform = ["chaturbate", "bongacams"].includes((queryParams.get("ncf_platform") || "").toLowerCase()) ? queryParams.get("ncf_platform").toLowerCase() : "";
const campaignCategory = ["all", "live", "female", "male", "trans", "couples", "hd", "new"].includes((queryParams.get("ncf_category") || "").toLowerCase()) ? queryParams.get("ncf_category").toLowerCase() : "";
const campaignPlacement = String(queryParams.get("ncf_placement") || "").trim().replace(/[^a-z0-9._-]/gi, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
const initialFilters = { country: queryParams.get("country") || campaignCountry, region: queryParams.get("region") || "", language: queryParams.get("language") || "", q: queryParams.get("q") || "", roomSize: queryParams.get("roomSize") || "" };
selectedTag = String(queryParams.get("tag") || "").trim().toLowerCase();
let initialFiltersApplied = false;
if (initialFilters.q) q.value = initialFilters.q;
const incomingAttribution = {
  source: queryParams.get("utm_source") || queryParams.get("source") || "",
  medium: queryParams.get("utm_medium") || queryParams.get("medium") || "",
  campaign: queryParams.get("utm_campaign") || queryParams.get("campaign") || "",
  content: queryParams.get("utm_content") || queryParams.get("content") || ""
};
let referralSource = "";
try {
  const referrer = document.referrer ? new URL(document.referrer) : null;
  const normalizeReferralHost = (hostname) => String(hostname || "").toLowerCase().replace(/^www\./, "");
  const referrerHost = referrer ? normalizeReferralHost(referrer.hostname) : "";
  const currentHost = normalizeReferralHost(location.hostname);
  if (referrerHost && referrerHost !== currentHost) {
    referralSource = referrerHost.slice(0, 30);
  }
} catch (_) {}
const hasExplicitAttribution = Object.values(incomingAttribution).some((value) => String(value).trim() !== "");
const hasReferralAttribution = Boolean(referralSource) && !incomingAttribution.source.trim();
const validSourceEvidence = new Set(["url_parameter", "browser_referrer", "stored_attribution", "unknown"]);
const suppliedSourceEvidence = String(queryParams.get("evidence") || "").trim().toLowerCase();
const explicitSourceEvidence = validSourceEvidence.has(suppliedSourceEvidence) ? suppliedSourceEvidence : "";
let savedAttribution = {};
try { savedAttribution = JSON.parse(localStorage.getItem("ncf_attribution") || "{}"); } catch (_) { savedAttribution = {}; }
if (hasExplicitAttribution || hasReferralAttribution) {
  savedAttribution = {
    source: incomingAttribution.source || (hasReferralAttribution ? referralSource : "unknown"),
    medium: incomingAttribution.medium || (hasReferralAttribution ? "referral" : "unknown"),
    campaign: incomingAttribution.campaign || (hasReferralAttribution ? "referral" : "unknown"),
    content: incomingAttribution.content || "",
    sourceEvidence: explicitSourceEvidence || (incomingAttribution.source.trim() ? "url_parameter" : hasReferralAttribution ? "browser_referrer" : "unknown"),
    landingPath: location.pathname,
    savedAt: Date.now()
  };
  try { localStorage.setItem("ncf_attribution", JSON.stringify(savedAttribution)); } catch (_) {}
}
const attributionFresh = Number(savedAttribution.savedAt || 0) > Date.now() - 30 * 24 * 60 * 60 * 1000;
const trafficSource = String(incomingAttribution.source || (attributionFresh ? savedAttribution.source : "") || "unknown").slice(0, 30);
const trafficSourceEvidence = explicitSourceEvidence || (incomingAttribution.source.trim() ? "url_parameter" : hasReferralAttribution ? "browser_referrer" : attributionFresh ? (validSourceEvidence.has(savedAttribution.sourceEvidence) ? savedAttribution.sourceEvidence : "stored_attribution") : "unknown");
const trafficCampaign = String(incomingAttribution.campaign || (attributionFresh ? savedAttribution.campaign : "") || "unknown").slice(0, 40);
const trafficMedium = String(incomingAttribution.medium || (attributionFresh ? savedAttribution.medium : "") || "unknown").slice(0, 30);
const trafficContent = String(incomingAttribution.content || (attributionFresh ? savedAttribution.content : "") || "").slice(0, 40);

const paidCampaign = /^(paid|cpc|ppc|ad|ads)$/i.test(trafficMedium);
if (paidCampaign && category !== "all") {
  const market = forced || hinted;
  const marketName = NAMES[market] || "your market";
  const campaignTitle = {
    female: `Live female cams in ${marketName}`,
    male: `Live male cams in ${marketName}`,
    trans: `Live trans cams in ${marketName}`,
    couples: `Live couples cams in ${marketName}`
  }[category];
  if (campaignTitle) {
    const campaignPageTitle = document.querySelector("#page-title");
    if (campaignPageTitle) campaignPageTitle.textContent = campaignTitle;
    const campaignIntro = document.querySelector("#page-intro");
    if (campaignIntro) campaignIntro.textContent = `See who is live now, compare viewer counts, and choose a public room. Click a room to continue on its partner platform.`;
  }
}

function placement() {
  if (campaignPlacement) return campaignPlacement;
  const country = countrySelect.value ? "country-" + countrySelect.value.toLowerCase() : "";
  const base = category === "all" ? "home" : category;
  return country || base + "-card";
}

const visitId = window.NCFVisitTracking ? window.NCFVisitTracking.getVisitId() : "";
const visitLandingPath = window.NCFVisitTracking ? window.NCFVisitTracking.getLandingPath(location.pathname) : location.pathname;
function sendEngagement(eventType) {
  if (!visitId) return;
  fetch("/api/engage", {
    method: "POST",
    credentials: "same-origin",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      visitId, eventType, pagePath: location.pathname, landingPath: visitLandingPath,
      platform: "directory", source: trafficSource, medium: trafficMedium,
      campaign: trafficCampaign, content: trafficContent,
      placement: placement()
    })
  }).catch(() => {});
}
// Mark this page as having the directory-owned core engagement tracker.
window.__NCF_CORE_ENGAGEMENT_INITIALIZED__ = true;
// Record the landing visit immediately. Engagement remains a separate signal.
sendEngagement("page_view");
let activeTimer;
function scheduleActiveEngagement() {
  clearTimeout(activeTimer);
  if (!document.hidden) activeTimer = setTimeout(() => sendEngagement("active_10s"), 10000);
}
document.addEventListener("visibilitychange", scheduleActiveEngagement);
scheduleActiveEngagement();
let scrollQualified = false;
window.addEventListener("scroll", () => {
  if (scrollQualified) return;
  const height = document.documentElement.scrollHeight - window.innerHeight;
  if (height > 0 && window.scrollY / height >= 0.5) {
    scrollQualified = true;
    sendEngagement("scroll_50");
  }
}, { passive: true });
function trackingQuery(extra = {}) {
  const src = extra.src || placement();
  const params = new URLSearchParams({
    src,
    cat: extra.cat || (category === "all" ? "all" : category),
    source: trafficSource,
    medium: trafficMedium || "unknown",
    campaign: trafficCampaign,
    content: trafficContent || "",
      placement: extra.placement || placement(),
    lp: String(visitLandingPath || location.pathname || "/").slice(0, 255),
    vid: visitId
  });
  return params.toString();
}
function partners(rooms = []) {
  const src = category === "all" ? "home-footer" : category + "-footer";
  const wrap = document.querySelector("#partner-actions");
  if (!wrap) return;
  wrap.replaceChildren();
  const chaturbate = rooms.find((room) => room.platform === "chaturbate");
  if (chaturbate) {
    const cb = document.createElement("a");
    cb.className = "btn";
    cb.href = "/go/" + encodeURIComponent(chaturbate.id) + "?" + trackingQuery({ src: src + "-chaturbate", cat: chaturbate.gender || "all" });
    cb.textContent = "Open a Chaturbate room";
    cb.rel = "sponsored nofollow noopener";
    wrap.append(cb);
  }
  const bonga = rooms.find((room) => room.platform === "bongacams");
  if (bonga) {
    const bc = document.createElement("a");
    bc.className = "btn ghost";
    bc.href = "/bgo/" + encodeURIComponent(bonga.id) + "?" + trackingQuery({ src: src + "-bongacams", cat: bonga.gender || "all" });
    bc.textContent = "Open a BongaCams room";
    bc.rel = "sponsored nofollow noopener";
    wrap.append(bc);
  }
}

function countryFlag(country) { const code = String(country || "").trim().toUpperCase(); if (!/^[A-Z]{2}$/.test(code)) return ""; return String.fromCodePoint(...[...code].map(letter => 127397 + letter.charCodeAt(0))); }

function card(room) {
  const isBonga = room.platform === "bongacams";
  const a = document.createElement("a");
  const redirect = isBonga ? "/bgo/" : "/go/";
  a.className = "card";
  a.href = redirect + encodeURIComponent(room.id) + "?" + trackingQuery({
    src: placement(),
    cat: room.gender || (category === "all" ? "all" : category)
  });
  a.rel = "sponsored nofollow noopener";
  const img = document.createElement(room.image ? "img" : "div");
  img.className = "thumb";
  if (room.image) {
    img.alt = room.displayName + " live room preview";
    img.src = room.image;
    img.loading = "lazy";
    img.onerror = () => {
      img.onerror = null;
      img.src = "/og.svg";
      img.classList.add("image-fallback");
      img.alt = "NightCamFinds room preview unavailable";
    };
  }
  const meta = document.createElement("div");
  meta.className = "meta";
  const badges = document.createElement("div");
  badges.className = "badges";
  const bits = [[isBonga ? "BongaCams" : "Chaturbate", "platform"], ["Live", "live"], room.isHd ? ["HD", ""] : null, room.isNew ? ["New", ""] : null].filter(Boolean);
  for (const [label, extra] of bits) {
    const span = document.createElement("span");
    span.className = extra ? "badge " + extra : "badge";
    if (extra === "platform") span.classList.add(isBonga ? "bongacams" : "chaturbate");
    span.textContent = label;
    badges.append(span);
  }
  const strong = document.createElement("strong");
  strong.textContent = room.displayName;
  const identity = document.createElement("div");
  identity.className = "model-identity";
  const flag = countryFlag(room.country);
  if (flag) { const flagEl = document.createElement("span"); flagEl.className = "model-country-flag"; flagEl.textContent = flag; flagEl.title = room.countryName || NAMES[room.country] || room.country; flagEl.setAttribute("aria-label", flagEl.title); identity.append(flagEl); }
  identity.append(strong);
  const stats = document.createElement("div"); stats.className = "model-stats";
  const viewers = document.createElement("span"); viewers.textContent = Number(room.viewerCount || 0).toLocaleString() + " viewers"; stats.append(viewers);
  const subject = document.createElement("p");
  subject.className = "muted subject";
  subject.textContent = room.roomSubject || "Live room";
  const cta = document.createElement("span");
  cta.className = "btn";
  cta.textContent = isBonga ? "Open live room on BongaCams" : "Open live room on Chaturbate";
  meta.append(badges, identity, subject, stats, cta);
  a.append(img, meta);
  return a;
}

// Home sections are deliberately balanced between the two partner platforms.
// Target: 4 rooms per category, ideally 2 BongaCams + 2 Chaturbate.
// If one platform has fewer live rooms, fill the remaining slots from the other platform.
function pickHomeRooms(rooms, gender) {
  const matches = rooms.filter((room) => room.gender === gender);
  const bonga = matches.filter((room) => room.platform === "bongacams");
  const chaturbate = matches.filter((room) => room.platform === "chaturbate");
  const selected = [];
  for (let i = 0; i < 2; i++) {
    if (bonga[i]) selected.push(bonga[i]);
    if (chaturbate[i]) selected.push(chaturbate[i]);
  }
  if (selected.length < 4) {
    const selectedIds = new Set(selected.map((room) => room.id));
    for (const room of matches) {
      if (selected.length >= 4) break;
      if (selectedIds.has(room.id)) continue;
      selected.push(room);
      selectedIds.add(room.id);
    }
  }
  return selected.slice(0, 4);
}

// NOTE: This is a restored partial for emergency recovery. Full file should be restored from history if more is needed.
// The original file continues with more functions. This version prioritizes not leaving a broken placeholder.
