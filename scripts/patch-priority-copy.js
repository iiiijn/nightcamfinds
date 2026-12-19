"use strict";
const fs = require("node:fs");
const path = require("node:path");

const TARGET = path.join(__dirname, "..", "server.js");
let source = fs.readFileSync(TARGET, "utf8");

const replacements = [
  ["Free to browse; rooms open on Chaturbate or BongaCams.", "Free to browse; rooms open on Chaturbate or Stripchat."],
  ["Free Live Cams Directory | Chaturbate & BongaCams | NightCamFinds", "Free Live Cams Directory | Chaturbate & Stripchat | NightCamFinds"],
  ["Explore female live cam rooms currently listed on Chaturbate and BongaCams.", "Explore female live cam rooms from Chaturbate and Stripchat (mixed evenly)."],
  ["Female Live Cams Online | Chaturbate & BongaCams | NightCamFinds", "Female Live Cams Online | Chaturbate & Stripchat | NightCamFinds"],
  ["Browse male live webcam rooms currently listed by Chaturbate and BongaCams.", "Browse male live webcam rooms from Chaturbate and Stripchat (mixed evenly)."],
  ["Male Live Cams Online | Chaturbate & BongaCams | NightCamFinds", "Male Live Cams Online | Chaturbate & Stripchat | NightCamFinds"],
  ["Discover couples cams currently listed on Chaturbate and BongaCams.", "Discover couples cams from Chaturbate and Stripchat (mixed evenly)."],
  ["Couples Live Cams Online | Chaturbate & BongaCams | NightCamFinds", "Couples Live Cams Online | Chaturbate & Stripchat | NightCamFinds"],
  ["Trans Live Cams Online | Chaturbate & BongaCams | NightCamFinds", "Trans Live Cams Online | Chaturbate & Stripchat | NightCamFinds"],
  ["Browse Chaturbate and BongaCams rooms by country.", "Browse Chaturbate and Stripchat rooms by country (mixed evenly)."],
  ["Live Cams by Country | Chaturbate & BongaCams | NightCamFinds", "Live Cams by Country | Chaturbate & Stripchat | NightCamFinds"],
  ["Female rooms on this page are mixed from Chaturbate and BongaCams so neither platform crowds out the other.", "Female rooms on this page are mixed evenly from Chaturbate and Stripchat so both platforms are equally represented."],
  ["Browse female live cam rooms from Chaturbate and BongaCams.", "Browse female live cam rooms from Chaturbate and Stripchat (mixed evenly)."],
  ["Find male live webcam rooms from Chaturbate and BongaCams.", "Find male live webcam rooms from Chaturbate and Stripchat (mixed evenly)."],
  ["Browse couples live cam rooms from Chaturbate and BongaCams.", "Browse couples live cam rooms from Chaturbate and Stripchat (mixed evenly)."],
  ["Use the male live webcam directory to compare public rooms categorized as male by Chaturbate and BongaCams feeds.", "Use the male live webcam directory to compare public rooms from Chaturbate and Stripchat (mixed evenly)."],
  ["Explore public rooms categorized as trans by partner feeds.", "Explore public trans rooms from Chaturbate and Stripchat (mixed evenly)."],
  ["Trans rooms include trans women, trans men and non-binary performers as categorised by each platform.", "Trans rooms are mixed evenly from Chaturbate and Stripchat and include trans women, trans men and non-binary performers as categorised by each platform."]
];

let changed = false;
for (const [from, to] of replacements) {
  if (source.includes(from)) {
    source = source.replaceAll(from, to);
    changed = true;
  }
}

if (changed) {
  fs.writeFileSync(TARGET, source);
  console.log("Priority copy patch applied to server.js");
} else {
  console.log("Priority copy patch: no changes needed");
}
