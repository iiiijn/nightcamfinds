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
if (sort && (category === "popular" || queryParams.get("sort") === "viewers")) sort.value = "viewers";
document.querySelectorAll("nav a").forEach((a) => {
  if (a.getAttribute("href") === location.pathname) a.setAttribute("aria-current", "page");
});

const NAMES = {"US":"United States","CA":"Canada","GB":"United Kingdom","IE":"Ireland","AU":"Australia","NZ":"New Zealand","DE":"Germany","AT":"Austria","CH":"Switzerland","FR":"France","BE":"Belgium","NL":"Netherlands","LU":"Luxembourg","SE":"Sweden","NO":"Norway","DK":"Denmark","FI":"Finland","IS":"Iceland","JP":"Japan","SG":"Singapore","CZ":"Czechia","EE":"Estonia","IL":"Israel","IT":"Italy","SK":"Slovakia","RU":"Russia","SI":"Slovenia","PL":"Poland","LV":"Latvia","GR":"Greece","ES":"Spain","LT":"Lithuania","AE":"United Arab Emirates","RO":"Romania","HU":"Hungary","TR":"Turkey","CY":"Cyprus","BG":"Bulgaria","HR":"Croatia","PT":"Portugal","MK":"North Macedonia","ZA":"South Africa","BH":"Bahrain","JO":"Jordan","RS":"Serbia","AR":"Argentina","KZ":"Kazakhstan","UA":"Ukraine","BY":"Belarus","CN":"China","MX":"Mexico","MD":"Republic of Moldova","BA":"Bosnia and Herzegovina","BR":"Brazil","EG":"Egypt","IN":"India","CO":"Colombia","CL":"Chile","PE":"Peru","VE":"Venezuela","PH":"Philippines","TH":"Thailand","KE":"Kenya"};

function countryFlag(country) { const code = String(country || "").trim().toUpperCase(); if (!/^[A-Z]{2}$/.test(code)) return ""; return String.fromCodePoint(...[...code].map(letter => 127397 + letter.charCodeAt(0))); }

function placement() {
  const country = countrySelect.value ? "country-" + countrySelect.value.toLowerCase() : "";
  const base = category === "all" ? "home" : category;
  return country || base + "-card";
}

function trackingQuery(extra = {}) {
  const src = extra.src || placement();
  const params = new URLSearchParams({
    src,
    cat: extra.cat || (category === "all" ? "all" : category)
  });
  return params.toString();
}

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
  const bits = [[isBonga ? "BongaCams" : "Chaturbate", "platform"]];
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
  identity.append(strong);
  meta.append(badges, identity);
  a.append(img, meta);
  return a;
}

function pickHomeRooms(rooms, gender) {
  const matches = rooms.filter((room) => String(room.gender || "").toLowerCase() === gender);
  const bonga = matches.filter((room) => room.platform === "bongacams").slice(0, 12);
  const chaturbate = matches.filter((room) => room.platform === "chaturbate").slice(0, 12);
  const selected = [];
  const maxLen = Math.max(bonga.length, chaturbate.length);
  for (let i = 0; i < maxLen; i++) {
    if (chaturbate[i]) selected.push(chaturbate[i]);
    if (bonga[i]) selected.push(bonga[i]);
  }
  return selected;
}

async function loadHomeCategories() {
  const rows = document.querySelector("#category-rows");
  if (!rows) return;
  rows.innerHTML = "";
  try {
    const res = await fetch("/api/rooms?limit=300&sort=recommended");
    const data = await res.json();
    const rooms = Array.isArray(data.rooms) ? data.rooms : [];
    const categories = [
      { key: "female", title: "Top female" },
      { key: "male", title: "Top male" },
      { key: "couples", title: "Top couples" },
      { key: "trans", title: "Top trans" }
    ];
    for (const cat of categories) {
      const selected = pickHomeRooms(rooms, cat.key);
      if (!selected.length) continue;
      const section = document.createElement("div");
      section.className = "home-group";
      const h2 = document.createElement("h2");
      h2.textContent = cat.title;
      const gridEl = document.createElement("div");
      gridEl.className = "grid";
      for (const room of selected) {
        gridEl.append(card(room));
      }
      section.append(h2, gridEl);
      rows.append(section);
    }
    if (countEl) countEl.textContent = rooms.length + " live rooms";
  } catch (err) {
    if (notice) {
      notice.hidden = false;
      notice.textContent = "Live rooms are temporarily unavailable. Please check again shortly.";
    }
  }
}

if (category === "all" || location.pathname === "/") {
  loadHomeCategories();
}
