"use strict";

const STRIPCHAT_USER_ID = "b1c1840c31389972a7e99d13ae71c1ec54e374f247fccab3864affe0a95eaeae";
const STRIPCHAT_API = "https://go.whitetrafsa.com/api/models";

async function fetchStripchatRooms(limit = 50) {
  try {
    const url = `${STRIPCHAT_API}?userId=${STRIPCHAT_USER_ID}&limit=${Math.min(limit, 100)}&tag=girls`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Stripchat API ${res.status}`);
    const data = await res.json();
    if (!data || !Array.isArray(data.models)) return [];

    return data.models.map(m => ({
      username: m.username,
      platform: "stripchat",
      gender: normalizeGender(m.broadcastGender || m.gender),
      viewerCount: Number(m.viewersCount) || 0,
      image: m.snapshotUrl || m.previewUrlThumbBig || m.avatarUrl || "",
      isLive: m.status === "public" || m.status === "groupShow",
      isHd: !!m.broadcastHD,
      country: (m.modelsCountry || "").toLowerCase(),
      href: `https://go.whitetrafsa.com?userId=${STRIPCHAT_USER_ID}&path=/ ${m.username}`,
      roomSubject: "",
      isNew: !!m.isNew
    })).filter(r => r.isLive && r.image);
  } catch (err) {
    console.warn("Stripchat feed error:", err.message);
    return [];
  }
}

function normalizeGender(g) {
  const v = String(g || "").toLowerCase();
  if (v.includes("male") && v.includes("female")) return "couples";
  if (v.includes("trans") || v.includes("shemale")) return "trans";
  if (v === "male" || v === "men") return "male";
  return "female";
}

module.exports = { fetchStripchatRooms };
