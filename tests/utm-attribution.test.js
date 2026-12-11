"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const helper = fs.readFileSync(path.join(__dirname, "../public/visit-tracking.js"), "utf8");
const { renderRoomCards } = require("../src/services/room-page-renderer.cjs");

function loadHelper(search, saved) {
  const store = new Map();
  if (saved) store.set("ncf_attribution", JSON.stringify(saved));
  const storage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const documentStub = {
    cookie: "",
    head: { appendChild() {} },
    body: { appendChild() {} },
    documentElement: {},
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
    createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} }),
    addEventListener() {},
  };
  const window = {
    location: { href: "https://nightcamfinds.com/female/" + search, origin: "https://nightcamfinds.com", pathname: "/female/", search, protocol: "https:" },
    localStorage: storage,
    sessionStorage: { getItem: () => null, setItem() {} },
    document: documentStub,
    crypto: { getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = i + 1; return a; } },
  };
  vm.runInNewContext(helper, { window, URL, URLSearchParams, Date, JSON, Uint8Array, String, Number, Object, Boolean });
  return window.NCFVisitTracking;
}

function cardHref() {
  const html = renderRoomCards([{ id: "chaturbate:lily", platform: "chaturbate", username: "lily", displayName: "Lily", gender: "female", isLive: true, viewerCount: 10, image: "https://img/x.jpg" }], { category: "female", pagePath: "/female/" });
  return html.match(/href="(\/go\/[^"]+)"/)[1].replace(/&amp;/g, "&");
}

test("UTM-tagged landing replaces server-rendered unknown placeholders on affiliate links", () => {
  const tracking = loadHelper("?utm_source=x&utm_medium=social&utm_campaign=x_female_models", null);
  const anchor = { href: cardHref(), getAttribute() { return this.href; } };
  assert.match(anchor.href, /source=unknown/);
  assert.equal(tracking.decorateAffiliateLink(anchor), true);
  const params = new URL(anchor.href, "https://nightcamfinds.com").searchParams;
  assert.equal(params.get("source"), "x");
  assert.equal(params.get("medium"), "social");
  assert.equal(params.get("campaign"), "x_female_models");
  assert.equal(params.get("evidence"), "url_parameter");
});

test("stored attribution fills placeholders on later pages", () => {
  const tracking = loadHelper("", { source: "x", medium: "social", campaign: "x_female_models", savedAt: Date.now() });
  const anchor = { href: cardHref(), getAttribute() { return this.href; } };
  tracking.decorateAffiliateLink(anchor);
  const params = new URL(anchor.href, "https://nightcamfinds.com").searchParams;
  assert.equal(params.get("source"), "x");
  assert.equal(params.get("campaign"), "x_female_models");
  assert.equal(params.get("evidence"), "stored_attribution");
});

test("explicit non-placeholder link tags are not overwritten", () => {
  const tracking = loadHelper("?utm_source=x", null);
  const anchor = { href: "/go/chaturbate%3Alily?source=newsletter&medium=email", getAttribute() { return this.href; } };
  tracking.decorateAffiliateLink(anchor);
  const params = new URL(anchor.href, "https://nightcamfinds.com").searchParams;
  assert.equal(params.get("source"), "newsletter");
});
