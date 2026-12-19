"use strict";
const fs = require("node:fs");
const path = require("node:path");

const TARGET = path.join(__dirname, "..", "server.js");
if (!fs.existsSync(TARGET)) {
  console.log("server.js not found — skipping");
  process.exit(0);
}
let source = fs.readFileSync(TARGET, "utf8");

if (source.includes("/postback/stripcash")) {
  console.log("Stripcash postback already present — skipping");
  process.exit(0);
}

const postbackHandler = `
  // Stripcash / WhiteTraff postback
  if (pathname === "/postback/stripcash" || pathname === "/postback/stripchat") {
    const clickId = url.searchParams.get("click_id") || url.searchParams.get("clickid") || url.searchParams.get("subid") || url.searchParams.get("sid") || "";
    const payout = url.searchParams.get("payout") || url.searchParams.get("amount") || "";
    const type = url.searchParams.get("type") || url.searchParams.get("event") || "conversion";
    const country = url.searchParams.get("country") || "";
    console.info(JSON.stringify({
      event: "stripcash_postback",
      clickId,
      payout,
      type,
      country,
      query: Object.fromEntries(url.searchParams.entries())
    }));
    res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
    return res.end("ok");
  }
`;

// Try several possible insertion points
const markers = [
  "const server=http.createServer(async(req,res)=>{",
  "const server = http.createServer(async (req, res) => {",
  "http.createServer(async(req,res)=>{",
  "http.createServer(async (req, res) => {"
];

let inserted = false;
for (const marker of markers) {
  if (source.includes(marker)) {
    source = source.replace(marker, marker + postbackHandler);
    inserted = true;
    break;
  }
}

if (!inserted) {
  // Fallback: append a note and exit cleanly so deploy does not fail
  console.log("Could not find server creation marker — postback not inserted, but continuing");
  process.exit(0);
}

fs.writeFileSync(TARGET, source);
console.log("Stripcash postback endpoint added");
