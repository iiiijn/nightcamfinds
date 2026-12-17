"use strict";
const USER = "b1c1840c31389972a7e99d13ae71c1ec54e374f247fccab3864affe0a95eaeae";
const KEY = "4d81f829e5d2b5b75582";
const API = "https://go.whitetrafsa.com/app/models-ext/models";

async function pull(tag, gender, limit) {
  try {
    const url = `${API}?userId=${USER}&tag=${tag}&limit=${limit}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${KEY}` } });
    if (!res.ok) return [];
    const data = await res.json();
    const models = Array.isArray(data.models) ? data.models : [];
    return models
      .filter(m => m && m.username && (m.status === "public" || m.status === "groupShow"))
      .slice(0, limit)
      .map(m => ({
        id: "stripchat:" + m.username,
        username: m.username,
        displayName: m.username,
        platform: "stripchat",
        gender,
        viewerCount: Number(m.viewersCount) || 0,
        image: m.snapshotUrl || m.popularSnapshotUrl || m.avatarUrl || "",
        isLive: true,
        isHd: !!m.broadcastHD,
        country: String(m.modelsCountry || "").toLowerCase(),
        href: m.clickUrl || `https://go.whitetrafsa.com?userId=${USER}&path=/${m.username}`,
        roomSubject: m.goalMessage || ""
      }))
      .filter(r => r.image);
  } catch {
    return [];
  }
}

async function fetchStripchatRooms() {
  const [female, male, couples, trans] = await Promise.all([
    pull("girls", "female", 35),
    pull("men", "male", 40),
    pull("couples", "couples", 25),
    pull("trans", "trans", 40)
  ]);
  const all = [...female, ...male, ...couples, ...trans];
  return all;
}

module.exports = { fetchStripchatRooms };
// deploy check 1797480431
