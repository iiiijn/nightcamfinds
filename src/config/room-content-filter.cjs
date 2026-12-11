"use strict";

// Central, editable list of room text that must never be listed on NightCamFinds.
// A room is hidden when its display name, room subject/title, tags or raw feed text
// match any pattern below. Edit the arrays here; tests/room-content-filter.test.js
// covers each group. Keep patterns case-insensitive and word-bounded to limit
// false positives.

// Youth-themed or underage-implying wording.
const YOUTH_TERMS = [
  "underage", "under\\s*age", "preteen", "pre-teen", "teen(?:s|age|ager|y)?", "schoolgirls?", "school\\s*girls?",
  "school\\s*uniform", "young[-\\s]*looking", "looks?\\s+young", "child(?:ren|like)?", "kids?", "lolita", "loli",
  "jailbait", "barely\\s*legal", "just\\s*turned\\s*18", "1[0-7]\\s*(?:yo|y\\.?o\\.?|years?\\s*old)",
  "18\\s*yo", "19\\s*yo", "little\\s*girl", "innocent\\s*girl",
];

// Solicitation for in-person meetings, escorting or paid off-platform services.
const SOLICITATION_TERMS = [
  "meet\\s*(?:ups?|me|irl|in\\s*person|real)", "meetups?", "real\\s*meetings?", "escorts?", "escorting", "incall", "outcall",
  "hook\\s*ups?", "sugar\\s*daddy", "price\\s*list", "prices?", "rates?\\s*:", "\\$\\s*\\d+", "\\d+\\s*(?:\\$|usd|eur|euros?|gbp|£|€)",
];

// Off-platform contact handles or channels.
const OFF_PLATFORM_TERMS = [
  "snap(?:chat)?", "sc\\s*:", "telegram", "tg\\s*:", "whats\\s*app", "wa\\s*:", "kik", "onlyfans", "only\\s*fans", "fansly",
  "of\\s*link", "insta(?:gram)?\\s*:", "signal\\s*:", "wickr", "skype", "discord\\s*:", "cash\\s*app", "venmo", "paypal",
];

// Phone numbers (7+ digits, allowing spaces/dashes/dots/brackets) and e-mail addresses.
const PHONE_PATTERN = /(?:\+?\d[\s().-]?){7,}\d/;
const EMAIL_PATTERN = /[a-z0-9._%+-]+\s*(?:@|\[at\]|\(at\))\s*[a-z0-9.-]+\s*(?:\.|\[dot\]|\(dot\))\s*[a-z]{2,}/i;

function wordRegex(terms) {
  return new RegExp("(?:^|[^a-z0-9])(?:" + terms.join("|") + ")(?=$|[^a-z0-9])", "i");
}

const YOUTH_REGEX = wordRegex(YOUTH_TERMS);
const SOLICITATION_REGEX = wordRegex(SOLICITATION_TERMS);
const OFF_PLATFORM_REGEX = wordRegex(OFF_PLATFORM_TERMS);

// Returns "" when the text is acceptable, otherwise the rejection reason.
function blockedContentReason(text) {
  const value = String(text == null ? "" : text).normalize("NFKC").replace(/#/g, " ");
  if (!value.trim()) return "";
  if (YOUTH_REGEX.test(value)) return "unsafe_age_related_text";
  if (SOLICITATION_REGEX.test(value)) return "solicitation";
  if (OFF_PLATFORM_REGEX.test(value) || PHONE_PATTERN.test(value) || EMAIL_PATTERN.test(value)) return "off_platform_contact";
  return "";
}

module.exports = { YOUTH_TERMS, SOLICITATION_TERMS, OFF_PLATFORM_TERMS, PHONE_PATTERN, EMAIL_PATTERN, blockedContentReason };
