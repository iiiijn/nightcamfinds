"use strict";

const USER = "b1c1840c31389972a7e99d13ae71c1ec54e374f247fccab3864affe0a95eaeae";
const KEY = "4d81f829e5d2b5b75582";
const API = "https://go.whitetrafsa.com/app/models-ext/models";

async function get(tag, gender, n) {
  try {
    const r = await fetch(`${API}?userId=${USER}&tag=${tag}&limit=${n}`, {
      headers: { Authorization: `Bearer ${KEY}` }
    });
    if (!r.ok) return [];
    const d = await r.json();
    return (Array.isArray(d.models) ? d.models : [])
      .filter(m => m && m.username && (m.status === "public" || m.status === "groupShow"))
      .map(m => ({
        id: "stripchat:" + m.username,
        username: m.username,
        displayName: m.username,
        platform: "stripchat",
        gender: gender,
        viewerCount: Number(m.viewersCount) || 0,
        image: m.snapshotUrl || m.popularSnapshotUrl || m.avatarUrl || "",
        isLive: true,
        isHd: !!m.broadcastHD,
        country: String(m.modelsCountry || "").toLowerCase(),
        href: m.clickUrl || `https://go.whitetrafsa.com?userId=${USER}&path=/${m.username}`,
        roomSubject: m.goalMessage || ""
      }))
      .filter(x => x.image);
  } catch {
    return [];
  }
}

async function fetchStripchatRooms() {
  const [female, male, couples, trans] = await Promise.all([
    get("girls", "female", 60),
    get("men", "male", 40),
    get("couples", "couples", 40),
    get("trans", "trans", 40)
  ]);
  return [...female, ...male, ...couples, ...trans];
}

module.exports = { fetchStripchatRooms };
