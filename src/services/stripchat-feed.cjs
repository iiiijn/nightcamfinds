"use strict";

const STRIPCHAT_USER_ID = "b1c1840c31389972a7e99d13ae71c1ec54e374f247fccab3864affe0a95eaeae";
const STRIPCHAT_API_KEY = "4d81f829e5d2b5b75582";
const STRIPCHAT_AGG_API = "https://go.whitetrafsa.com/app/models-ext/models";

async function fetchOne(tag, gender, limit) {
  try {
    const url = `${STRIPCHAT_AGG_API}?userId=${STRIPCHAT_USER_ID}&tag=${encodeURIComponent(tag)}&limit=${limit}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${STRIPCHAT_API_KEY}`, Accept: "application/json" }
    });
    if (!res.ok) return [];
    const data = await res.json();
    const models = Array.isArray(data.models) ? data.models : [];
    return models
      .filter(m => m && (m.status === "public" || m.status === "groupShow") && m.username)
      .map(m => ({
        id: "stripchat:" + m.username,
        username: m.username,
        displayName: m.username,
        platform: "stripchat",
        gender,
        viewerCount: Number(m.viewersCount) || 0,
        image: m.snapshotUrl || m.popularSnapshotUrl || m.previewUrlThumbSmall || m.avatarUrl || "",
        isLive: true,
        isHd: !!m.broadcastHD,
        country: String(m.modelsCountry || "").toLowerCase(),
        href: m.clickUrl || `https://go.whitetrafsa.com?userId=${STRIPCHAT_USER_ID}&path=/${m.username}`,
        roomSubject: m.goalMessage || "",
        isNew: !!m.isNew
      }))
      .filter(r => r.image);
  } catch {
    return [];
  }
}

async function fetchStripchatRooms() {
  const [female, male, couples, trans] = await Promise.all([
    fetchOne("girls", "female", 35),
    fetchOne("men", "male", 40),
    fetchOne("couples", "couples", 35),
    fetchOne("trans", "trans", 30)
  ]);
  return [...female, ...male, ...couples, ...trans];
}

module.exports = { fetchStripchatRooms };
