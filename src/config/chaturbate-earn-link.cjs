"use strict";

// The /earn/ page links to Chaturbate with the existing affiliate tracking
// (tour=LQps, campaign=C6yxN, track=default) plus a room= parameter that opens a
// specific broadcaster's room after the referral. The owner has not yet confirmed
// whether that room parameter should stay, so it is configurable:
//   CHATURBATE_EARN_ROOM unset      -> "masterteja" (current behaviour, unchanged)
//   CHATURBATE_EARN_ROOM=otherroom  -> room=otherroom
//   CHATURBATE_EARN_ROOM=none       -> room parameter removed
// Only the room parameter changes; tour/campaign/track are never touched.
const DEFAULT_EARN_ROOM = "masterteja";
const EARN_ROOM_PATTERN = /([?&]|&amp;)room=masterteja(?=["&#]|$)/g;

function chaturbateEarnRoom(env = process.env) {
  const raw = env.CHATURBATE_EARN_ROOM;
  if (raw === undefined || String(raw).trim() === "") return DEFAULT_EARN_ROOM;
  const value = String(raw).trim();
  if (/^(none|off|false|-)$/i.test(value)) return "";
  return /^[a-z0-9_]{1,64}$/i.test(value) ? value.toLowerCase() : DEFAULT_EARN_ROOM;
}

function applyChaturbateEarnRoom(html, env = process.env) {
  const room = chaturbateEarnRoom(env);
  if (room === DEFAULT_EARN_ROOM) return String(html);
  return String(html).replace(EARN_ROOM_PATTERN, (match, separator) => (room ? separator + "room=" + room : ""));
}

module.exports = { DEFAULT_EARN_ROOM, chaturbateEarnRoom, applyChaturbateEarnRoom };
