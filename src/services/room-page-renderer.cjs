"use strict";

function plainText(value, depth = 0) {
  if (depth > 4 || value == null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map((item) => plainText(item, depth + 1)).filter(Boolean).join(", ");
  if (typeof value === "object") {
    for (const key of ["text", "title", "description", "subject", "topic", "value", "label", "name"]) {
      if (value[key] != null) { const result = plainText(value[key], depth + 1); if (result) return result; }
    }
  }
  return "";
}

const escapeHtml = (value) => plainText(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));

function renderHeroCopy(html, copy) {
  const values = Array.isArray(copy) ? copy : [];
  return String(html)
    .replace('id="kicker">Independent discovery', `id="kicker">${escapeHtml(values[0] || "")}`)
    .replace(/id="page-title">[^<]*/, () => `id="page-title">${escapeHtml(values[1] || "")}`)
    .replace(/<p class="lead">[^<]*<\/p>/, (match) => (values[2] ? `<p class="lead" id="page-intro">${escapeHtml(values[2])}</p>` : match))
    .replace('id="page-intro">Explore live rooms, compare viewer counts, and open a room on Chaturbate or BongaCams. NightCamFinds does not stream video itself.', `id="page-intro">${escapeHtml(values[2] || "")}`)
    .replace("<title>NightCamFinds — Live cam directory</title>", `<title>${escapeHtml(values[3] || "")}</title>`)
    .replace('content="Browse live rooms by country from Chaturbate and BongaCams. NightCamFinds does not stream video."', `content="${escapeHtml(values[2] || "")}"`);
}

function safeImage(value) {
  try {
    const parsed = new URL(String(value || ""));
    return ["https:", "http:"].includes(parsed.protocol) ? parsed.toString() : "";
  } catch {
    return "";
  }
}

function card(room, category = "all", pagePath = "/") {
  const isBonga = room.platform === "bongacams";
  const isStrip = room.platform === "stripchat";
  const redirect = isBonga ? "/bgo/" : "/go/";
  const placement = pagePath === "/" ? "home" : category === "all" ? "live" : category;
  const params = new URLSearchParams({
    src: placement,
    cat: room.gender || category,
    source: "unknown",
    evidence: "unknown",
    medium: "unknown",
    campaign: "unknown",
    content: "",
    placement,
    lp: pagePath
  });
  const href = redirect + encodeURIComponent(room.id) + "?" + params.toString();
  const image = safeImage(room.image);
  const badges = [
    [isStrip ? "Stripchat" : isBonga ? "BongaCams" : "Chaturbate", isStrip ? "platform stripchat" : isBonga ? "platform bongacams" : "platform chaturbate"],
    ["Live", "live"],
    room.isHd ? ["HD", ""] : null,
    room.isNew ? ["New", ""] : null,
    [Number(room.viewerCount || 0).toLocaleString() + " watching", ""],
    room.country ? [room.countryName || room.country, ""] : null
  ].filter(Boolean).map(([label, extra]) => `<span class="badge${extra ? " " + extra : ""}">${escapeHtml(label)}</span>`).join("");
  const tag = "a";
  const linkAttrs = ` href="${escapeHtml(href)}" aria-label="${escapeHtml(`Open ${room.displayName || room.username} live room on ${isBonga ? "BongaCams" : "Chaturbate"}`)}" rel="sponsored nofollow noopener"`;
  const cardClass = "card";
  const platformLabel = isStrip ? "Stripchat" : isBonga ? "BongaCams" : "Chaturbate";
  const action = `Open live room on ${platformLabel}`;
  return `<${tag} class="${cardClass}"${linkAttrs}>${image ? `<img class="thumb" src="${escapeHtml(image)}" alt="${escapeHtml(room.displayName || room.username)} live room preview" loading="lazy" decoding="async">` : '<div class="thumb" aria-hidden="true"></div>'}<div class="meta"><div class="badges">${badges}</div><strong>${escapeHtml(room.displayName || room.username)}</strong><p class="muted subject">${escapeHtml(room.roomSubject || "Live room")}</p><span class="btn">${action}</span></div></${tag}>`;
}

// Homepage category rows strictly alternate platforms, starting with Chaturbate
// (CB, BC, CB, BC, ...). Order within each platform is preserved (already ranked).
// When one platform runs out, the other fills the remaining slots. Rooms from
// other/unknown platforms are appended last. Nothing after this reorders a row.
const HOME_ROW_SIZE = 8;
function alternatePlatforms(rooms, first = "chaturbate") {
  const list = Array.isArray(rooms) ? rooms : [];
  const second = first === "chaturbate" ? "bongacams" : "chaturbate";
  const a = list.filter((room) => room && room.platform === first);
  const b = list.filter((room) => room && room.platform === second);
  const rest = list.filter((room) => room && room.platform !== first && room.platform !== second);
  const out = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i]) out.push(a[i]);
    if (b[i]) out.push(b[i]);
  }
  return out.concat(rest);
}

function renderRoomCards(rooms, options = {}) {
  const list = Array.isArray(rooms) ? rooms : [];
  const category = options.category || "all";
  const pagePath = options.pagePath || "/";
  if (!list.length) return '<p class="empty-state">No live rooms are available in this directory right now. Please check again soon.</p>';
  if (options.home) {
    const groups = [["female", "Top female"], ["male", "Top male"], ["trans", "Top trans"], ["couples", "Top couples"]];
    return groups.map(([gender, label]) => {
      const matches = list.filter((room) => room.gender === gender);
      const selected = alternatePlatforms(matches, "chaturbate").slice(0, HOME_ROW_SIZE);
      return selected.length ? `<section class="home-group"><h2>${label}</h2><div class="grid">${selected.slice(0, HOME_ROW_SIZE).map((room) => card(room, gender, pagePath)).join("")}</div></section>` : "";
    }).join("") || '<p class="empty-state">No live rooms are available in this directory right now. Please check again soon.</p>';
  }
  const bonga = list.filter((room) => room.platform === "bongacams");
  const chaturbate = list.filter((room) => room.platform === "chaturbate");
  const balanced = [];
  for (let i = 0; i < Math.max(bonga.length, chaturbate.length); i++) {
    if (bonga[i]) balanced.push(bonga[i]);
    if (chaturbate[i]) balanced.push(chaturbate[i]);
  }
  return balanced.map((room) => card(room, category, pagePath)).join("");
}

module.exports = { escapeHtml, plainText, renderHeroCopy, renderRoomCards, alternatePlatforms, HOME_ROW_SIZE };
