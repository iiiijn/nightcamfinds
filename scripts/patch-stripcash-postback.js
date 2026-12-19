"use strict";
const fs = require("node:fs");
const path = require("node:path");

const TARGET = path.join(__dirname, "..", "server.js");
let source = fs.readFileSync(TARGET, "utf8");

const marker = "const server=http.createServer(async(req,res)=>{";
if (!source.includes(marker)) {
  console.log("Server marker not found — patch skipped");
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
    // Always return 200 so the partner test passes and real conversions are acknowledged
    res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
    return res.end("ok");
  }
`;

if (!source.includes("/postback/stripcash")) {
  source = source.replace(marker, marker + postbackHandler);
  fs.writeFileSync(TARGET, source);
  console.log("Stripcash postback endpoint added");
} else {
  console.log("Stripcash postback already present");
}
