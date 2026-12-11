"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { interleavePlatforms } = require("../src/services/platform-ranking.cjs");
const { normalizeRoomGender } = require("../src/services/room-quality.cjs");

test("interleavePlatforms keeps BongaCams rooms on the first page of a Chaturbate-heavy feed", () => {
  const rooms = [];
  for (let i = 0; i < 500; i++) rooms.push({ id: "chaturbate:c" + i, platform: "chaturbate" });
  for (let i = 0; i < 5; i++) rooms.push({ id: "bongacams:b" + i, platform: "bongacams" });
  const mixed = interleavePlatforms(rooms);
  assert.equal(mixed.length, rooms.length);
  const firstPage = mixed.slice(0, 60);
  assert.equal(firstPage.filter((room) => room.platform === "bongacams").length, 5);
  assert.deepEqual(mixed.filter((room) => room.platform === "chaturbate").map((room) => room.id), rooms.slice(0, 500).map((room) => room.id));
});

test("BongaCams couple genders normalise to couples", () => {
  assert.equal(normalizeRoomGender("Couple Female + Male"), "couples");
  assert.equal(normalizeRoomGender("Couple Female + Female"), "couples");
});
