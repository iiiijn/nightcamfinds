"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { blockedContentReason } = require("../src/config/room-content-filter.cjs");
const { getRoomRejectionReason } = require("../src/services/room-quality.cjs");

test("youth-themed wording is blocked", () => {
  for (const text of ["Hot teen show", "#teen", "schoolgirl roleplay", "school girl outfit", "young-looking cutie", "barely legal", "just turned 18", "17yo"]) {
    assert.equal(blockedContentReason(text), "unsafe_age_related_text", text);
  }
});

test("solicitation wording is blocked", () => {
  for (const text of ["meet me irl", "real meetings", "escort service", "private 50$", "100 eur for video", "price list in bio"]) {
    assert.equal(blockedContentReason(text), "solicitation", text);
  }
});

test("off-platform contact is blocked", () => {
  for (const text of ["add my snap", "snap: lily22", "telegram @lily", "whatsapp me", "kik lily", "onlyfans link in bio", "call +44 7700 900123", "mail me lily@gmail.com"]) {
    assert.equal(blockedContentReason(text), "off_platform_contact", text);
  }
});

test("ordinary room text passes", () => {
  for (const text of ["goal: 500 tokens #lovense", "Privates For 90+ Tokens", "Snapshot of fun", "meeting goal reached", "welcome to my room 18+", "Couple Female + Male", "young and wild"]) {
    assert.equal(blockedContentReason(text), "", text);
  }
});

test("rooms with blocked titles or tags are rejected", () => {
  const base = { id: "chaturbate:lily", platform: "chaturbate", username: "lily", displayName: "Lily", isLive: true, viewerCount: 10, href: "https://chaturbate.com/lily/", gender: "female" };
  assert.equal(getRoomRejectionReason({ ...base, roomSubject: "dance show" }), "");
  assert.equal(getRoomRejectionReason({ ...base, roomSubject: "add my snap" }), "off_platform_contact");
  assert.equal(getRoomRejectionReason({ ...base, roomSubject: "dance", tags: ["schoolgirl"] }), "unsafe_age_related_text");
});
