"use strict";
const fs = require("node:fs");
const path = require("node:path");

const TARGET = path.join(__dirname, "..", "server.js");
let source = fs.readFileSync(TARGET, "utf8");

const oldHandlerStart = `if (pathname.startsWith("/bgo/") || pathname.startsWith("/go/")) {
    const isBonga = pathname.startsWith("/bgo/");
    const id = decodeURIComponent(pathname.slice(isBonga ? 5 : 4));
    const username = id.split(":").pop();
    const platform = isBonga ? "bongacams" : "chaturbate";`;

const newHandlerStart = `if (pathname.startsWith("/bgo/") || pathname.startsWith("/go/")) {
    const isBonga = pathname.startsWith("/bgo/");
    const id = decodeURIComponent(pathname.slice(isBonga ? 5 : 4));
    const username = id.split(":").pop();
    const isStrip = id.startsWith("stripchat:") || url.searchParams.get("platform") === "stripchat";
    const platform = isBonga ? "bongacams" : isStrip ? "stripchat" : "chaturbate";`;

if (source.includes(oldHandlerStart)) {
  source = source.replace(oldHandlerStart, newHandlerStart);

  const oldTargetBlock = `if (isBonga) {
      // Use the track link for room clicks (member traffic).
      // Model recruitment continues to use the separate model-ref link.
      const destination = new URL("https://bongacams4.com/track");
      destination.searchParams.set("c", BONGA_CAMPAIGN);
      // Optional: append username if the track endpoint supports it
      if (username) destination.searchParams.set("u", username);
      target = destination.toString();
    } else {`;

  const newTargetBlock = `if (isBonga) {
      const destination = new URL("https://bongacams4.com/track");
      destination.searchParams.set("c", BONGA_CAMPAIGN);
      if (username) destination.searchParams.set("u", username);
      target = destination.toString();
    } else if (isStrip) {
      const STRIP_USER = "b1c1840c31389972a7e99d13ae71c1ec54e374f247fccab3864affe0a95eaeae";
      const destination = new URL("https://go.whitetrafsa.com");
      destination.searchParams.set("userId", STRIP_USER);
      destination.searchParams.set("path", "/" + username);
      destination.searchParams.set("click_id", clickId);
      target = destination.toString();
    } else {`;

  if (source.includes(oldTargetBlock)) {
    source = source.replace(oldTargetBlock, newTargetBlock);
    fs.writeFileSync(TARGET, source);
    console.log("Stripchat tracking patch applied");
  } else {
    console.log("Target block not found — patch skipped");
  }
} else {
  console.log("Handler start not found — patch skipped");
}
