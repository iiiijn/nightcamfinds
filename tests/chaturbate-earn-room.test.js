"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { applyChaturbateEarnRoom, chaturbateEarnRoom } = require("../src/config/chaturbate-earn-link.cjs");

const earn = fs.readFileSync(path.join(__dirname, "../public/earn.html"), "utf8");
const link = "tour=LQps&amp;campaign=C6yxN&amp;track=default&amp;room=masterteja";

test("earn page keeps room=masterteja by default", () => {
  assert.equal(chaturbateEarnRoom({}), "masterteja");
  assert.equal(applyChaturbateEarnRoom(earn, {}), earn);
  assert.ok(earn.includes(link));
});

test("CHATURBATE_EARN_ROOM changes only the room parameter", () => {
  const html = applyChaturbateEarnRoom(earn, { CHATURBATE_EARN_ROOM: "otherroom" });
  assert.ok(html.includes("tour=LQps&amp;campaign=C6yxN&amp;track=default&amp;room=otherroom"));
  assert.ok(!html.includes("room=masterteja"));
});

test("CHATURBATE_EARN_ROOM=none removes the room parameter and keeps tracking", () => {
  const html = applyChaturbateEarnRoom(earn, { CHATURBATE_EARN_ROOM: "none" });
  assert.ok(html.includes('tour=LQps&amp;campaign=C6yxN&amp;track=default"'));
  assert.ok(!html.includes("room="));
});

test("invalid values fall back to the current room", () => {
  assert.equal(chaturbateEarnRoom({ CHATURBATE_EARN_ROOM: "bad value!" }), "masterteja");
});
