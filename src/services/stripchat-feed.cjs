"use strict";
const USER = "b1c1840c31389972a7e99d13ae71c1ec54e374f247fccab3864affe0a95eaeae";
const KEY = "4d81f829e5d2b5b75582";
const API = "https://go.whitetrafsa.com/app/models-ext/models";

async function pull(tag, gender, limit) {
  const url = `${API}?userId=${USER}&tag=${tag}&limit=${limit}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${KEY}` } });
  if (!res.ok) return [];
  const data = await res.json();
  const models = Array.isArray(data.models) ? data.models : [];
  return models
    .filter(m => m.username && (m.status === "public" || m.status === "groupShow"))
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
      country: (m.modelsCountry || "").toLowerCase(),
      href: m.clickUrl || `https://go.whitetrafsa.com?userId=${USER}&path=/${m.username}`,
      roomSubject: m.goalMessage || ""
    }))
    .filter(r => r.image);
}

async function fetchStripchatRooms() {
  const results = await Promise.all([
    pull("girls", "female", 50),
    pull("men", "male", 30),
    pull("couples", "couples", 30),
    pull("trans", "trans", 30)
  ]);
  return results.flat();
}

module.exports = { fetchStripchatRooms };
