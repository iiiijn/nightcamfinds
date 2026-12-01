"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { summarizeCountryFeedHealth } = require("../src/services/country-feed-health.cjs");
const { patchServerSource } = require("../scripts/patch-country-directory.js");

function rooms(count, country = "US", platform = "chaturbate") {
  return Array.from({ length: count }, (_, index) => ({
    id: platform + ":" + index,
    platform,
    country
  }));
}

test("country feed health separates partner availability from country room supply", () => {
  const result = summarizeCountryFeedHealth({
    countries: [{ slug: "us", code: "US", name: "United States" }],
    providerHealth: { chaturbate: "available", bongacams: "unavailable" },
    rooms: rooms(10),
    refreshedAt: 1794500000000
  });
  assert.equal(result.feedHealth, "partial");
  assert.equal(result.countries[0].feedHealth, "partial");
  assert.equal(result.countries[0].supplyStatus, "adequate");
  assert.equal(result.countries[0].qualifyingRoomCount, 10);
  assert.equal(result.countries[0].indexable, true);
  assert.equal(result.indexableCountries, 1);
  assert.equal(result.refreshedAt, new Date(1794500000000).toISOString());
});

test("country supply counts unique valid rooms and applies the ten-room threshold", () => {
  const nine = rooms(9);
  const result = summarizeCountryFeedHealth({
    countries: [{ code: "US", name: "United States" }, { code: "GB", name: "United Kingdom" }],
    providerHealth: { chaturbate: "available", bongacams: "disabled" },
    rooms: [...nine, nine[0], { id: "invalid", platform: "other", country: "US" }]
  });
  assert.equal(result.feedHealth, "healthy");
  assert.equal(result.countries.find((x) => x.code === "US").roomCount, 11);
  assert.equal(result.countries.find((x) => x.code === "US").qualifyingRoomCount, 9);
  assert.equal(result.countries.find((x) => x.code === "US").supplyStatus, "thin");
  assert.equal(result.countries.find((x) => x.code === "US").indexable, false);
  assert.equal(result.countries.find((x) => x.code === "GB").supplyStatus, "empty");
  assert.equal(result.thinCountries, 1);
  assert.equal(result.emptyCountries, 1);
});

test("country feed health handles unavailable and unknown provider states safely", () => {
  const unavailable = summarizeCountryFeedHealth({
    countries: [{ code: "US", name: "United States" }],
    providerHealth: { chaturbate: "unavailable", bongacams: "unavailable" },
    rooms: []
  });
  assert.equal(unavailable.feedHealth, "unavailable");
  const unknown = summarizeCountryFeedHealth({
    countries: [{ code: "US", name: "United States" }],
    providerHealth: {},
    rooms: []
  });
  assert.equal(unknown.feedHealth, "unknown");
  assert.equal(unknown.refreshedAt, null);
});

test("server exposes provider ingestion diagnostics only through the requested summary", () => {
  const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(server, /providerIngestion: latestProviderDiagnosticsSnapshot\?\.providerIngestion/);
  assert.match(server, /url\.searchParams\.get\("summary"\) === "1"/);
  assert.match(server, /url\.searchParams\.get\("diagnostics"\) === "1"/);
  assert.match(server, /diagnosticsCollector\.chaturbateRegions\.push/);
  assert.match(server, /diagnosticsCollector\.bongacams=diagnostics/);
});


test('simplified dashboard wires Advanced Reports and preserves tab/date refresh behavior', () => {
  const dashboard = fs.readFileSync(path.join(__dirname, '../public/dashboard.html'), 'utf8');
  assert.match(dashboard, /advancedButton\.addEventListener\('click',\(\)=>\{clearDashboardApiCache\(\);setDashboardTab\('advanced'\)\}\)/);
  assert.match(dashboard, /loadDashboardTab\s*=\s*async function\(tab,\s*force=false\)/);
  assert.match(dashboard, /tab === 'clicks'\s*\?/);
  assert.match(dashboard, /tab === 'advanced'\s*\?/);
  assert.match(dashboard, /\$\('range'\)\.addEventListener\('change',[\s\S]*?loadDashboardTab\(activeDashboardTab,true\)/);
  assert.match(dashboard, /\$\('apply'\)\.addEventListener\('click',[\s\S]*?loadDashboardTab\(activeDashboardTab,true\)/);
  for (const tab of ['clicks', 'advanced']) {
    assert.match(dashboard, new RegExp("dashboardTabDescriptions\\." + tab + "\\s*="));
  }
});
