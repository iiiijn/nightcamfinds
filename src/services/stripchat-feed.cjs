"use strict";

const STRIPCHAT_USER_ID = "b1c1840c31389972a7e99d13ae71c1ec54e374f247fccab3864affe0a95eaeae";
const STRIPCHAT_API_KEY = "4d81f829e5d2b5b75582";
const STRIPCHAT_AGG_API = "https://go.whitetrafsa.com/app/models-ext/models";

async function fetchStripchatRooms(limit = 80) {
  try {
    const url = `${STRIPCHAT_AGG_API}?userId=${STRIPCHAT_USER_ID}&tag=girls&limit=${Math.min(limit, 150)}`;
    const res = await fetch(url, {
      headers: {
        "Authorization": `Bearer ${STRIPCHAT_API_KEY}`,
        "Accept": "application/json"
      }
    });
    if (!res.ok) {
      // Fallback to basic API if Aggregators API fails
      return fetchStripchatBasic(limit);
    }
    const data = await res.json();
    const models = Array.isArray(data.models) ? data.models : [];
    return models
      .filter(m => m.status === "public" || m.status === "groupShow")
      .map(m => ({
        id: "stripchat:" + m.username,
        username: m.username,
        displayName: m.username,
        platform: "stripchat",
        gender: normalizeGender(m.broadcastGender || m.gender, m.tags),
        viewerCount: Number(m.viewersCount) || 0,
        image: m.snapshotUrl || m.popularSnapshotUrl || m.previewUrlThumbSmall || m.avatarUrl || "",
        isLive: true,
        isHd: !!m.broadcastHD,
        country: (m.modelsCountry || "").toLowerCase(),
        href: m.clickUrl || `https://go.whitetrafsa.com?userId=${STRIPCHAT_USER_ID}&path=/${m.username}`,
        roomSubject: m.goalMessage || "",
        isNew: !!m.isNew,
        tags: Array.isArray(m.tags) ? m.tags.slice(0, 5) : []
      }))
      .filter(r => r.image);
  } catch (err) {
    console.warn("Stripchat Aggregators API error:", err.message);
    return fetchStripchatBasic(limit);
  }
}

async function fetchStripchatBasic(limit) {
  try {
    const url = `https://go.whitetrafsa.com/api/models?userId=${STRIPCHAT_USER_ID}&limit=${Math.min(limit, 50)}&tag=girls`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data.models)) return [];
    return data.models.map(m => ({
      id: "stripchat:" + m.username,
        username: m.username,
        displayName: m.username,
      platform: "stripchat",
      gender: normalizeGender(m.broadcastGender || m.gender, m.tags),
      viewerCount: Number(m.viewersCount) || 0,
      image: m.snapshotUrl || m.previewUrlThumbBig || m.avatarUrl || "",
      isLive: m.status === "public",
      isHd: !!m.broadcastHD,
      country: (m.modelsCountry || "").toLowerCase(),
      href: `https://go.whitetrafsa.com?userId=${STRIPCHAT_USER_ID}&path=/${m.username}`,
      roomSubject: "",
      isNew: !!m.isNew
    })).filter(r => r.isLive && r.image);
  } catch {
    return [];
  }
}

function normalizeGender(g, tags = []) {
  const v = String(g || "").toLowerCase();
  const tagStr = (Array.isArray(tags) ? tags : []).join(" ").toLowerCase();
  if (v.includes("trans") || v.includes("shemale") || tagStr.includes("trans")) return "trans";
  if (v.includes("male") && v.includes("female")) return "couples";
  if (v === "male" || v === "men" || tagStr.includes("/men") || tagStr.includes("guys")) return "male";
  if (v === "female" || v === "girls" || tagStr.includes("girls")) return "female";
  if (v.includes("couple") || tagStr.includes("couple")) return "couples";
  return "female";
}

module.exports = { fetchStripchatRooms };
