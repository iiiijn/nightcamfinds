"use strict";
// Gender fix v2 - force female default for equal category display

const STRIPCHAT_USER_ID = "b1c1840c31389972a7e99d13ae71c1ec54e374f247fccab3864affe0a95eaeae";
const STRIPCHAT_API_KEY = "4d81f829e5d2b5b75582";
const STRIPCHAT_AGG_API = "https://go.whitetrafsa.com/app/models-ext/models";

async function fetchStripchatCategory(tag, gender, limit) {
  try {
    const url = `${STRIPCHAT_AGG_API}?userId=${STRIPCHAT_USER_ID}&tag=${tag}&limit=${limit}`;
    const res = await fetch(url, {
      headers: { "Authorization": `Bearer ${STRIPCHAT_API_KEY}`, "Accept": "application/json" }
    });
    if (!res.ok) return [];
    const data = await res.json();
    const models = Array.isArray(data.models) ? data.models : [];
    return models
      .filter(m => m.status === "public" || m.status === "groupShow")
      .map(m => ({
        id: "stripchat:" + m.username,
        username: m.username,
        displayName: m.username,
        platform: "stripchat",
        gender: gender,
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
  } catch { return []; }
}

async function fetchStripchatRooms(limit = 150) {
  try {
    const perCat = Math.ceil(limit / 4);
    const [girls, men, couples, trans] = await Promise.all([
      fetchStripchatCategory("girls", "female", perCat),
      fetchStripchatCategory("men", "male", perCat),
      fetchStripchatCategory("couples", "couples", perCat),
      fetchStripchatCategory("trans", "trans", perCat)
    ]);
    return [...girls, ...men, ...couples, ...trans];
  } catch (err) {
    console.warn("Stripchat multi-category error:", err.message);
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
      gender: "female",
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
  if (tagStr.includes("trans") || v.includes("trans") || v.includes("shemale")) return "trans";
  if (tagStr.includes("couple") || (v.includes("male") && v.includes("female"))) return "couples";
  if (tagStr.includes("/men") || tagStr.includes("guys") || v === "male" || v === "men") return "male";
  // Default to female for girls tag and most rooms
  return "female";
}

module.exports = { fetchStripchatRooms };
