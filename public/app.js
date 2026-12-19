const notice = document.querySelector("#notice");
const gate = document.querySelector("#gate");
const countEl = document.querySelector("#result-count");
const countrySelect = document.querySelector("#country");
const languageSelect = document.querySelector("#language");
const regionSelect = document.querySelector("#region");
const enterBtn = document.querySelector("#enter");
const ageConfirm = document.querySelector("#age-confirm");

const TIER1 = new Set(["US", "GB", "CA", "AU", "DE", "NL", "FR", "IE", "NZ", "CH", "SE", "NO"]);
const TIER1_ORDER = ["US", "GB", "CA", "AU", "DE", "NL", "FR", "IE", "NZ", "CH", "SE", "NO"];

let ageAccepted = false;
try { ageAccepted = localStorage.getItem("ncf18") === "1"; } catch (_) {}
if (ageAccepted && gate) gate.hidden = true;

if (ageConfirm && enterBtn) {
  ageConfirm.addEventListener("change", () => {
    enterBtn.disabled = !ageConfirm.checked;
  });
}

enterBtn?.addEventListener("click", () => {
  if (ageConfirm && !ageConfirm.checked) return;
  try { localStorage.setItem("ncf18", "1"); } catch (_) {}
  document.documentElement.classList.add("ok");
  document.documentElement.classList.remove("age-pending");
  if (gate) gate.hidden = true;
});

const BLOCKED = /\b(teen|teens|teenage|underage|preteen|lolita|child|children|kid|kids|young|barely\s*legal|18\s*yo|19\s*yo|#18\b|#19\b|schoolgirl|school\s*girl|jailbait|meet\s*me|fuck\s*me|onlyfans|only\s*fans|bio\s*link|link\s*in\s*bio|snapchat|snap|telegram|whatsapp|whats\s*app|discord|skype|add\s*me|pm\s*me|private\s*message)\b/i;

function isSafe(room) {
  const text = [room.displayName, room.subject, room.tags, room.username].filter(Boolean).join(" ");
  return !BLOCKED.test(text);
}

function placement() {
  const country = countrySelect && countrySelect.value ? "country-" + countrySelect.value.toLowerCase() : "";
  return country || "home-card";
}

function trackingQuery(extra = {}) {
  const params = new URLSearchParams({
    src: extra.src || placement(),
    cat: extra.cat || "all",
    source: extra.source || "directory",
    medium: extra.medium || "card",
    campaign: extra.campaign || "homepage"
  });
  return params.toString();
}

function card(room) {
  const isBonga = room.platform === "bongacams";
  const isStrip = room.platform === "stripchat";
  const a = document.createElement("a");
  a.className = "card";
  // Always route through /go/ so both platforms are tracked internally.
  // Stripchat rooms use the stripchat: prefix so the server redirects to WhiteTraff.
  const roomId = isStrip ? ("stripchat:" + (room.username || room.id || "")) : (room.id || room.username);
  a.href = (isBonga ? "/bgo/" : "/go/") + encodeURIComponent(roomId) + "?" + trackingQuery({ cat: room.gender || "all", campaign: "homepage-" + (room.gender || "all") });
  a.rel = "sponsored nofollow noopener";
  const img = document.createElement(room.image ? "img" : "div");
  img.className = "thumb";
  if (room.image) {
    img.alt = (room.displayName || "Model") + " live";
    img.src = room.image;
    img.loading = "lazy";
    img.onerror = () => { img.src = "/og.svg"; };
  }
  const meta = document.createElement("div");
  meta.className = "meta";
  const badges = document.createElement("div");
  badges.className = "badges";
  const span = document.createElement("span");
  span.className = "badge platform " + (isStrip ? "stripchat" : "chaturbate");
  span.textContent = isStrip ? "Stripchat" : "Chaturbate";
  badges.append(span);
  const strong = document.createElement("strong");
  strong.textContent = room.displayName || "Live";
  const identity = document.createElement("div");
  identity.className = "model-identity";
  identity.append(strong);
  meta.append(badges, identity);
  a.append(img, meta);
  return a;
}

function isLive(room) {
  if (room.live === true || room.is_online === true || room.status === "live" || room.status === "online") return true;
  if (room.live === undefined && room.is_online === undefined && !room.status) return true;
  return false;
}

function matchesGender(room, gender) {
  const g = String(room.gender || "").toLowerCase();
  if (gender === "female") return g === "female" || g === "f" || g === "woman" || g === "women";
  if (gender === "male") return g === "male" || g === "m" || g === "man" || g === "men";
  if (gender === "couples") return g === "couples" || g === "couple" || g === "c";
  if (gender === "trans") return g === "trans" || g === "transgender" || g === "t" || g === "shemale";
  return g === gender;
}

function roomCountry(room) {
  return String(room.country || "").toUpperCase();
}

function roomRegion(room) {
  return String(room.region || "").trim();
}

function pickHomeRooms(rooms, gender) {
  const matches = rooms.filter(r => isLive(r) && isSafe(r) && matchesGender(r, gender));
  const tier1 = matches.filter(r => TIER1.has(roomCountry(r)));
  const rest = matches.filter(r => !TIER1.has(roomCountry(r)));
  const prioritized = [...tier1, ...rest];
  const cb = prioritized.filter(r => r.platform === "chaturbate");
  const strip = prioritized.filter(r => r.platform === "stripchat");
  const out = [];
  const pairs = Math.min(cb.length, strip.length, 18);
  for (let i = 0; i < pairs; i++) {
    if (cb[i]) out.push(cb[i]);
    if (strip[i]) out.push(strip[i]);
  }
  if (out.length < 8) {
    for (const r of prioritized) {
      if (!out.includes(r)) out.push(r);
      if (out.length >= 16) break;
    }
  }
  return out.slice(0, 24);
}

function getPlatformFilter() {
  const params = new URLSearchParams(location.search);
  const p = (params.get("platform") || "all").toLowerCase();
  return ["all", "chaturbate", "stripchat"].includes(p) ? p : "all";
}

function addPlatformFilters(container) {
  const current = getPlatformFilter();
  const wrap = document.createElement("div");
  wrap.className = "platform-filters";
  wrap.style.cssText = "display:flex;gap:8px;margin:8px 0 12px;flex-wrap:wrap;justify-content:center;";
  const filters = [
    { id: "all", label: "All" },
    { id: "chaturbate", label: "Chaturbate" },
    { id: "stripchat", label: "Stripchat" }
  ];
  for (const f of filters) {
    const a = document.createElement("a");
    a.href = location.pathname + (f.id === "all" ? "" : "?platform=" + f.id);
    a.textContent = f.label;
    a.style.cssText = "padding:6px 12px;border-radius:999px;text-decoration:none;font-weight:700;font-size:14px;border:1px solid #e5e7eb;" +
      (current === f.id ? "background:#ff5c8a;color:#fff;border-color:#ff5c8a;" : "background:#fff;color:#374151;");
    wrap.append(a);
  }
  container.parentNode.insertBefore(wrap, container);
}

function applyPlatformMix(rooms, platform) {
  if (platform !== "all") return rooms.filter(r => r.platform === platform);
  const cb = rooms.filter(r => r.platform === "chaturbate");
  const strip = rooms.filter(r => r.platform === "stripchat");
  const out = [];
  const max = Math.max(cb.length, strip.length);
  for (let i = 0; i < max && out.length < 60; i++) {
    if (cb[i]) out.push(cb[i]);
    if (strip[i]) out.push(strip[i]);
  }
  if (out.length < 12) {
    for (const r of rooms) {
      if (!out.includes(r)) out.push(r);
      if (out.length >= 24) break;
    }
  }
  return out;
}

function populateSelect(select, items, emptyLabel, prioritizeTier1 = false) {
  if (!select || !Array.isArray(items)) return;
  const current = select.value;
  select.innerHTML = `<option value="">${emptyLabel}</option>`;
  let list = items.filter(Boolean);
  if (prioritizeTier1) {
    const codes = list.map(i => String(typeof i === "string" ? i : (i.code || i)).toUpperCase());
    const tier1 = TIER1_ORDER.filter(c => codes.includes(c));
    const rest = list.filter(i => !TIER1.has(String(typeof i === "string" ? i : (i.code || i)).toUpperCase()));
    list = [...tier1, ...rest];
  }
  for (const item of list) {
    const opt = document.createElement("option");
    const value = typeof item === "string" ? item : (item.code || item);
    const label = typeof item === "string" ? item : (item.name || item.code || item);
    opt.value = value;
    opt.textContent = label;
    select.append(opt);
  }
  if (current) select.value = current;
}

function applyQueryFilter() {
  const params = new URLSearchParams(location.search);
  const country = params.get("country");
  const language = params.get("language");
  const region = params.get("region");
  if (countrySelect && country) countrySelect.value = country;
  if (languageSelect && language) languageSelect.value = language;
  if (regionSelect && region) regionSelect.value = region;
}

function matchesFilters(room, country, language, region) {
  if (country && roomCountry(room) !== country.toUpperCase()) return false;
  if (language) {
    const langs = Array.isArray(room.languages) ? room.languages.map(l => String(l).toLowerCase()) : [];
    if (!langs.includes(String(language).toLowerCase())) return false;
  }
  if (region && roomRegion(room) && roomRegion(room) !== region) return false;
  return true;
}

async function loadHome() {
  const rows = document.querySelector("#category-rows");
  const grid = document.querySelector("#grid");
  if (rows) rows.innerHTML = "";
  if (grid) grid.innerHTML = "";
  try {
    const res = await fetch("/api/rooms?limit=500&sort=recommended&live=1");
    const data = await res.json();
    if (data.regions) populateSelect(regionSelect, data.regions, "All regions");
    if (data.countries) populateSelect(countrySelect, data.countries, "All countries", true);
    if (data.languages) populateSelect(languageSelect, data.languages, "All languages");
    applyQueryFilter();
    let rooms = Array.isArray(data.rooms) ? data.rooms : [];
    const hasMale = rooms.some(r => matchesGender(r, "male"));
    const hasTrans = rooms.some(r => matchesGender(r, "trans"));
    if (!hasMale || !hasTrans) {
      try {
        const res2 = await fetch("/api/rooms?limit=500&sort=viewers&live=1");
        const data2 = await res2.json();
        if (data2.regions) populateSelect(regionSelect, data2.regions, "All regions");
        if (data2.countries) populateSelect(countrySelect, data2.countries, "All countries", true);
        if (data2.languages) populateSelect(languageSelect, data2.languages, "All languages");
        const more = Array.isArray(data2.rooms) ? data2.rooms : [];
        const seen = new Set(rooms.map(r => r.id));
        for (const r of more) if (!seen.has(r.id)) rooms.push(r);
      } catch (_) {}
    }
    const params = new URLSearchParams(location.search);
    const country = params.get("country");
    const language = params.get("language");
    const region = params.get("region");
    let liveRooms = rooms.filter(r => isLive(r) && isSafe(r) && matchesFilters(r, country, language, region));
    const cats = [
      { key: "female", title: "Top female" },
      { key: "male", title: "Top male" },
      { key: "couples", title: "Top couples" },
      { key: "trans", title: "Top trans" }
    ];
    let shown = 0;
    for (const c of cats) {
      const selected = pickHomeRooms(liveRooms, c.key);
      if (!selected.length) continue;
      shown += selected.length;
      const section = document.createElement("div");
      section.className = "home-group";
      const h2 = document.createElement("h2");
      h2.textContent = c.title;
      const g = document.createElement("div");
      g.className = "grid";
      for (const r of selected) g.append(card(r));
      section.append(h2, g);
      if (rows) rows.append(section);
    }
    if (countEl) countEl.textContent = (shown || liveRooms.length) + " live rooms";
    if (!shown && liveRooms.length) {
      const g = document.createElement("div");
      g.className = "grid";
      liveRooms.slice(0, 24).forEach(r => g.append(card(r)));
      if (grid) grid.append(g);
    }
  } catch (e) {
    if (notice) { notice.hidden = false; notice.textContent = "Live rooms are temporarily unavailable."; }
  }
}

function setFilter(key, value) {
  const url = new URL(location.href);
  if (value) url.searchParams.set(key, value);
  else url.searchParams.delete(key);
  location.href = url.toString();
}

if (countrySelect) countrySelect.addEventListener("change", () => setFilter("country", countrySelect.value));
if (languageSelect) languageSelect.addEventListener("change", () => setFilter("language", languageSelect.value));
if (regionSelect) regionSelect.addEventListener("change", () => setFilter("region", regionSelect.value));

if (location.pathname === "/" || location.pathname === "") loadHome();

const catMatch = location.pathname.match(/^\/(female|male|couples|trans)\/?$/);
const countryMatch = location.pathname.match(/^\/country\/[a-z]{2}\/?$/);
if (catMatch || countryMatch) {
  const grid = document.querySelector("#grid");
  if (grid) {
    addPlatformFilters(grid);
    const platform = getPlatformFilter();
    const url = catMatch
      ? "/api/rooms?limit=200&live=1&category=" + catMatch[1]
      : "/api/rooms?limit=200&live=1";
    fetch(url)
      .then(r => r.json())
      .then(data => {
        if (data.regions) populateSelect(regionSelect, data.regions, "All regions");
        if (data.countries) populateSelect(countrySelect, data.countries, "All countries", true);
        if (data.languages) populateSelect(languageSelect, data.languages, "All languages");
        applyQueryFilter();
        let rooms = (data.rooms || []).filter(r => r.platform === "chaturbate" || r.platform === "stripchat");
        if (countryMatch) {
          const iso = location.pathname.split("/")[2].toUpperCase();
          rooms = rooms.filter(r => roomCountry(r) === iso);
        }
        const params = new URLSearchParams(location.search);
        const country = params.get("country");
        const language = params.get("language");
        const region = params.get("region");
        rooms = rooms.filter(r => matchesFilters(r, country, language, region));
        const out = applyPlatformMix(rooms, platform);
        grid.innerHTML = "";
        out.forEach(r => grid.append(card(r)));
        if (countEl) countEl.textContent = out.length + " live rooms";
      })
      .catch(() => {});
  }
}
