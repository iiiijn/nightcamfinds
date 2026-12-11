"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { getCountryPage } = require("../country-pages.js");
const { NOINDEX_COUNTRY_SLUGS } = require("../src/config/market-countries.cjs");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("homepage has viewer and model CTAs with tracking attributes and a Top countries block", () => {
  const home = read("public/index.html");
  assert.match(home, /class="btn viewer-entry-cta" href="#category-rows" data-ncf-path="viewer" data-ncf-placement="home-top-viewer">Browse Live Rooms/);
  assert.match(home, /href="\/earn\/" data-ncf-path="model" data-ncf-placement="home-top-cta">Are you a model\? Start broadcasting/);
  assert.match(home, /<h2 id="top-countries-heading">Top countries<\/h2>/);
  const block = home.slice(home.indexOf("<!-- TOP_COUNTRIES_START -->"), home.indexOf("<!-- TOP_COUNTRIES_END -->"));
  for (const slug of ["gb", "us", "ca", "au", "de", "ie", "nz"]) assert.ok(block.includes('href="/country/' + slug + '/"'), slug);
  for (const slug of NOINDEX_COUNTRY_SLUGS) assert.ok(!block.includes('href="/country/' + slug + '/"'), slug);
  assert.match(read("server.js"), /eligibleTop\.has\(slug\)/);
});

test("country pages have viewer/model CTAs, related countries and keep the sticky mobile button", () => {
  for (const slug of ["gb", "us"]) {
    const html = getCountryPage(slug, "https://nightcamfinds.com", "", true, ["gb", "us", "ca"]);
    assert.match(html, /href="#country-live-heading" data-ncf-path="viewer" data-ncf-placement="country-top-viewer">Watch live rooms/);
    assert.match(html, /href="\/earn\/" data-ncf-path="model" data-ncf-placement="country-top-model">Are you a model\? Start broadcasting/);
    assert.match(html, /data-ncf-placement="country-page">Become a Model/);
    assert.match(html, /Related countries/);
    assert.equal((html.match(/class="sticky-watch"/g) || []).length, 1);
    assert.doesNotMatch(html, /guarantee[sd]? earnings|earn (?:up to|\$)/i);
  }
});
