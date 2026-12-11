"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { renderRoomCards, alternatePlatforms } = require("../src/services/room-page-renderer.cjs");
const { interleavePlatforms, rankRoomsByPreferredPlatform } = require("../src/services/platform-ranking.cjs");

const room = (platform, gender, n) => ({
  id: platform + ":" + platform[0] + gender + n, platform, username: platform[0] + gender + n,
  displayName: platform[0].toUpperCase() + gender + n, gender, isLive: true, viewerCount: 1000 - n,
  image: "https://img.example/" + n + ".jpg", roomSubject: "hello",
  href: platform === "bongacams" ? "https://bongacams.com/" + n : "https://chaturbate.com/" + n + "/"
});

function rowsFrom(html) {
  return html.split('<section class="home-group">').slice(1).map((chunk) => {
    const label = (chunk.match(/<h2>([^<]*)<\/h2>/) || [])[1];
    const pattern = [...chunk.matchAll(/href="\/(bgo|go)\//g)].map((m) => (m[1] === "go" ? "CB" : "BC"));
    return { label, pattern };
  });
}

function assertAlternates(pattern) {
  for (let i = 1; i < pattern.length; i++) {
    if (pattern[i] === pattern[i - 1]) {
      // allowed only once one platform has run out: every later card is the same platform
      const remaining = pattern.slice(i);
      assert.ok(remaining.every((p) => p === pattern[i]), "repeat before a platform ran out: " + pattern.join(","));
    }
  }
  if (pattern.length) assert.equal(pattern[0], pattern.includes("CB") ? "CB" : "BC");
}

test("alternatePlatforms starts with Chaturbate and alternates, filling from the other platform", () => {
  const rooms = [room("bongacams", "female", 1), room("chaturbate", "female", 1), room("bongacams", "female", 2), room("chaturbate", "female", 2), room("chaturbate", "female", 3)];
  assert.deepEqual(alternatePlatforms(rooms).map((r) => r.platform), ["chaturbate", "bongacams", "chaturbate", "bongacams", "chaturbate"]);
});

test("homepage category rows strictly alternate CB/BC after ranking and platform interleave", () => {
  const feed = [];
  for (const gender of ["female", "male", "trans", "couples"]) {
    for (let i = 0; i < 30; i++) feed.push(room("chaturbate", gender, i));
  }
  for (let i = 0; i < 3; i++) feed.push(room("bongacams", "female", i));
  for (let i = 0; i < 6; i++) feed.push(room("bongacams", "couples", i));
  feed.push(room("bongacams", "trans", 1));
  let list = rankRoomsByPreferredPlatform(feed, null, "recommended");
  list = interleavePlatforms(list).slice(0, 60);
  const rows = rowsFrom(renderRoomCards(list, { category: "all", pagePath: "/", home: true }));
  assert.equal(rows.length, 4);
  for (const row of rows) assertAlternates(row.pattern);
  const female = rows.find((r) => r.label === "Top female").pattern;
  assert.deepEqual(female.slice(0, 6), ["CB", "BC", "CB", "BC", "CB", "BC"]);
  const male = rows.find((r) => r.label === "Top male").pattern;
  assert.ok(male.every((p) => p === "CB"));
  const couples = rows.find((r) => r.label === "Top couples").pattern;
  assert.deepEqual(couples.slice(0, 4), ["CB", "BC", "CB", "BC"]);
});
