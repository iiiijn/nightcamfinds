const notice = document.querySelector("#notice");
const gate = document.querySelector("#gate");
const countEl = document.querySelector("#result-count");
const countrySelect = document.querySelector("#country");

let ageAccepted = false;
try { ageAccepted = localStorage.getItem("ncf18") === "1"; } catch (_) {}
if (ageAccepted && gate) gate.hidden = true;
document.querySelector("#enter")?.addEventListener("click", () => {
  try { localStorage.setItem("ncf18", "1"); } catch (_) {}
  document.documentElement.classList.add("ok");
  document.documentElement.classList.remove("age-pending");
  if (gate) gate.hidden = true;
});

const path = location.pathname.replaceAll("/", "") || "all";
const category = path === "" ? "all" : path;

function placement() {
  const country = countrySelect && countrySelect.value ? "country-" + countrySelect.value.toLowerCase() : "";
  const base = category === "all" ? "home" : category;
  return country || base + "-card";
}

function trackingQuery(extra = {}) {
  const params = new URLSearchParams({
    src: extra.src || placement(),
    cat: extra.cat || "all"
  });
  return params.toString();
}

function card(room) {
  const isBonga = room.platform === "bongacams";
  const a = document.createElement("a");
  const redirect = isBonga ? "/bgo/" : "/go/";
  a.className = "card";
  a.href = redirect + encodeURIComponent(room.id) + "?" + trackingQuery({ cat: room.gender || "all" });
  a.rel = "sponsored nofollow noopener";
  const img = document.createElement(room.image ? "img" : "div");
  img.className = "thumb";
  if (room.image) {
    img.alt = (room.displayName || "Model") + " live room preview";
    img.src = room.image;
    img.loading = "lazy";
    img.onerror = () => { img.src = "/og.svg"; img.alt = "Preview unavailable"; };
  }
  const meta = document.createElement("div");
  meta.className = "meta";
  const badges = document.createElement("div");
  badges.className = "badges";
  const span = document.createElement("span");
  span.className = "badge platform " + (isBonga ? "bongacams" : "chaturbate");
  span.textContent = isBonga ? "BongaCams" : "Chaturbate";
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

function pickHomeRooms(rooms, gender) {
  const matches = rooms.filter(room => String(room.gender || "").toLowerCase() === gender);
  const bonga = matches.filter(room => room.platform === "bongacams").slice(0, 18);
  const chaturbate = matches.filter(room => room.platform === "chaturbate").slice(0, 18);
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
  rows.innerHTML = ""; // clear any server-rendered duplicates
  try {
    const res = await fetch("/api/rooms?limit=400&sort=recommended");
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
      for (const room of selected) gridEl.append(card(room));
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

if (location.pathname === "/" || category === "all") {
  loadHomeCategories();
}
