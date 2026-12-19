"use strict";

const PRIORITY_PLATFORMS = new Set(["chaturbate", "stripchat"]);
const CATEGORIES = new Set(["female", "male", "trans", "couples"]);

function roomQualityScore(room) {
  if (!room || typeof room !== "object") return 0;
  const viewers = Math.max(0, Number(room.viewerCount) || 0);
  let score = Math.log1p(viewers) * 5;
  if (room.isLive === true) score += 20;
  if (typeof room.image === "string" && /^https:\/\//i.test(room.image)) score += 12;
  if (typeof room.roomSubject === "string" && room.roomSubject.trim()) score += 8;
  if (CATEGORIES.has(String(room.gender || "").toLowerCase())) score += 6;
  if (room.isHd === true) score += 3;
  if (room.freshness === "FRESH") score += 6;
  if (room.isNew === true) score += 2;
  // Small boost so priority platforms stay ahead of any residual third-party rooms
  if (PRIORITY_PLATFORMS.has(String(room.platform || "").toLowerCase())) score += 10;
  return score;
}

function rankRoomsByPreferredPlatform(rooms, preferredPlatform, sort = "recommended") {
  const list = Array.isArray(rooms) ? rooms.map((room, index) => ({ room, index })) : [];
  const preferred = PRIORITY_PLATFORMS.has(String(preferredPlatform || "").toLowerCase())
    ? String(preferredPlatform).toLowerCase()
    : null;
  list.sort((left, right) => {
    const a = left.room || {};
    const b = right.room || {};
    if (sort === "newest") {
      return Number(b.isNew) - Number(a.isNew)
        || Number(b.viewerCount || 0) - Number(a.viewerCount || 0)
        || left.index - right.index;
    }
    if (sort === "viewers" || sort === "popular") {
      return Number(b.viewerCount || 0) - Number(a.viewerCount || 0)
        || left.index - right.index;
    }
    const scoreA = roomQualityScore(a) + (preferred && a.platform === preferred ? 15 : 0);
    const scoreB = roomQualityScore(b) + (preferred && b.platform === preferred ? 15 : 0);
    return scoreB - scoreA || left.index - right.index;
  });
  return list.map(({ room }) => room);
}

// Strict 50/50 round-robin between Chaturbate and Stripchat (the two priority platforms).
// Other platforms (if any remain) are appended after the priority mix so they cannot crowd the top.
function interleavePlatforms(rooms) {
  const list = Array.isArray(rooms) ? rooms : [];
  const priority = ["chaturbate", "stripchat"];
  const queues = new Map();
  const other = [];

  for (const room of list) {
    const key = String(room && room.platform || "").toLowerCase();
    if (priority.includes(key)) {
      if (!queues.has(key)) queues.set(key, []);
      queues.get(key).push(room);
    } else {
      other.push(room);
    }
  }

  if (queues.size === 0) return list.slice();

  const out = [];
  const cursors = new Map(priority.map(k => [k, 0]));
  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const key of priority) {
      const queue = queues.get(key);
      if (!queue) continue;
      const index = cursors.get(key);
      if (index < queue.length) {
        out.push(queue[index]);
        cursors.set(key, index + 1);
        progressed = true;
      }
    }
  }
  return out.concat(other);
}

module.exports = { roomQualityScore, rankRoomsByPreferredPlatform, interleavePlatforms };
