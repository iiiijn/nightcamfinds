"use strict";

const { blockedContentReason } = require("../config/room-content-filter.cjs");

const UNSAFE_ROOM_TEXT = /\b(?:underage|preteen|teen(?:age)?|child(?:ren)?|kids?|lolita|barely\s*legal|18\s*yo|19\s*yo)\b/i;
const VALID_GENDERS = new Set(["female", "male", "trans", "couples"]);
const URL_OR_LINK = /(?:https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|me|io|tv)\b)/i;
const PROMO_SPAM = /\b(?:telegram|whatsapp|snapchat|kik|cashapp|venmo|click\s+here|join\s+my\s+(?:group|channel)|free\s+(?:tokens|shows)|promo\s+code)\b/i;

function normalizeRoomGender(value) {
  const key = String(value == null ? "" : value).normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
  const categories = { f:"female",female:"female",woman:"female",women:"female",weiblich:"female",m:"male",male:"male",man:"male",men:"male",t:"trans",s:"trans",trans:"trans",transgender:"trans",c:"couples",couple:"couples",couples:"couples","paar weiblich + männlich":"couples","paar weiblich + weiblich":"couples" };
  if (categories[key]) return categories[key];
  // BongaCams reports couples as e.g. "Couple Female + Male".
  if (/^couples?\b/.test(key)) return "couples";
  return "";
}
function cleanRoomTitle(value) {
  return String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
}
function hasSpamTitle(value) {
  const title = cleanRoomTitle(value);
  if (!title) return false;
  if (URL_OR_LINK.test(title) || PROMO_SPAM.test(title)) return true;
  const words = title.toLowerCase().match(/[a-z0-9]{3,}/g) || [];
  if (words.length >= 8) {
    const counts = new Map();
    for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
    if ([...counts.values()].some((count) => count >= 5)) return true;
  }
  return false;
}
function getRoomRejectionReason(room, rawText = "") {
  if (!room || typeof room !== "object") return "invalid_room";
  const platform = String(room.platform || "").toLowerCase();
  if (!["chaturbate", "bongacams", "stripchat"].includes(platform)) return "unsupported_provider";
  if (room.isLive !== true) return "not_live";
  const username = String(room.username || "").trim();
  const id = String(room.id || "");
  if (!username) return "invalid_identity";
  if (platform !== "stripchat" && id !== platform + ":" + username) return "invalid_identity";
  if (!cleanRoomTitle(room.displayName)) return "missing_display_name";
  const gender = String(room.gender || "").trim().toLowerCase();
  if (gender && !VALID_GENDERS.has(gender)) return "invalid_category";
  const viewerCount = Number(room.viewerCount);
  if (!Number.isFinite(viewerCount) || viewerCount < 0) return "invalid_viewer_count";
  let destination;
  try { destination = new URL(String(room.href || "")); } catch { return "invalid_destination"; }
  if (destination.protocol !== "https:") return "invalid_destination";
  const host = destination.hostname.toLowerCase();
  const validHost = platform === "chaturbate" ? /(^|\.)chaturbate\.com$/.test(host)
    : platform === "stripchat" ? /(^|\.)whitetrafsa\.com$/.test(host) || /(^|\.)stripchat\.com$/.test(host) || /(^|\.)septaent\.com$/.test(host)
    : /(^|\.)bongacams4?\.com$/.test(host);
  if (!validHost) return "invalid_destination";
  const title = cleanRoomTitle(room.roomSubject);
  if (hasSpamTitle(title) || hasSpamTitle(room.displayName)) return "promotional_spam";
  const sourceText = cleanRoomTitle(rawText);
  if (UNSAFE_ROOM_TEXT.test([sourceText, room.displayName, title].join(" "))) return "unsafe_age_related_text";
  if (hasSpamTitle(sourceText)) return "promotional_spam";
  const tags = Array.isArray(room.tags) ? room.tags.join(" ") : "";
  const blocked = blockedContentReason([sourceText, room.displayName, title, tags].join(" | "));
  if (blocked) return blocked;
  return "";
}
function isDisplayableRoom(room, rawText = "") { return !getRoomRejectionReason(room, rawText); }
function filterDisplayableRooms(entries) {
  const seen = new Set();
  const accepted = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    const wrapped = entry && Object.prototype.hasOwnProperty.call(entry, "normalized");
    const room = wrapped ? entry.normalized : entry;
    const rawText = wrapped ? entry.rawText || "" : "";
    if (!isDisplayableRoom(room, rawText) || seen.has(room.id)) continue;
    seen.add(room.id);
    accepted.push(room);
  }
  return accepted;
}
module.exports = { cleanRoomTitle, normalizeRoomGender, hasSpamTitle, getRoomRejectionReason, isDisplayableRoom, filterDisplayableRooms };
