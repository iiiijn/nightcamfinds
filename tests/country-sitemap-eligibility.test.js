"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  countCountryContentWords,
  getEligibleCountrySitemapSlugs,
  getCountrySitemapDiagnostics,
  MINIMUM_INDEXABLE_COUNTRY_ROOMS
} = require("../src/services/country-sitemap-eligibility.cjs");
const { summarizeCountryRouteHealth } = require("../src/services/country-route-health.cjs");

function content(wordCount) {
  return { name: "Sample", intro: Array(wordCount).fill("useful").join(" ") };
}

function rooms(count, country, platform = "chaturbate") {
  return Array.from({ length: count }, (_, index) => ({
    id: platform + ":" + country.toLowerCase() + ":" + index,
    platform,
    country
  }));
}

test("country sitemap includes only Tier 1 and Tier 2 markets with adequate content and ten distinct valid rooms", () => {
  const marketMeta = {
    us: { priority: "Tier 1" },
    de: { priority: "Tier 1" },
    pl: { priority: "Tier 2" },
    cz: { priority: "Tier 2" },
    ru: { priority: "Tier 3" }
  };
  const countryContent = {
    us: content(120), de: content(120), pl: content(120), cz: content(80), ru: content(220)
  };
  const feedRooms = [
    ...rooms(10, "US"),
    ...rooms(10, "PL"),
    ...rooms(10, "CZ"),
    ...rooms(10, "RU")
  ];
  assert.deepEqual(
    getEligibleCountrySitemapSlugs({ marketMeta, countryContent, rooms: feedRooms }),
    ["pl", "ru", "us"]
  );
});

test("Tier 3 countries require stronger content and the same ten-room inventory threshold", () => {
  const marketMeta = { br: { priority: "Tier 3" }, in: { priority: "Tier 3" } };
  const countryContent = { br: content(220), in: content(220) };
  const feedRooms = [...rooms(9, "BR"), ...rooms(10, "IN")];
  assert.deepEqual(
    getEligibleCountrySitemapSlugs({ marketMeta, countryContent, rooms: feedRooms }),
    ["in"]
  );
});

test("countries with zero through nine valid distinct rooms stay out of the sitemap", () => {
  for (let count = 0; count < MINIMUM_INDEXABLE_COUNTRY_ROOMS; count += 1) {
    const result = getEligibleCountrySitemapSlugs({
      marketMeta: { us: { priority: "Tier 1" } },
      countryContent: { us: content(150) },
      rooms: rooms(count, "US")
    });
    assert.deepEqual(result, [], "room count " + count + " must not qualify");
  }
});

test("duplicate IDs and invalid room records do not inflate sitemap eligibility", () => {
  const nine = rooms(9, "US");
  const invalid = [
    { id: "other-platform", platform: "unknown", country: "US" },
    { id: "", platform: "chaturbate", country: "US" },
    { id: "bad-country", platform: "chaturbate", country: "ZZ" }
  ];
  assert.deepEqual(
    getEligibleCountrySitemapSlugs({
      marketMeta: { us: { priority: "Tier 1" } },
      countryContent: { us: content(150) },
      rooms: [...nine, nine[0], ...invalid]
    }),
    []
  );
});

test("two providers can contribute distinct valid rooms to the ten-room threshold", () => {
  const feedRooms = [...rooms(5, "US", "chaturbate"), ...rooms(5, "US", "bongacams")];
  assert.deepEqual(
    getEligibleCountrySitemapSlugs({
      marketMeta: { us: { priority: "Tier 1" } },
      countryContent: { us: content(150) },
      rooms: feedRooms
    }),
    ["us"]
  );
});

test("country route indexability and sitemap eligibility share the same ten-room threshold", () => {
  const marketMeta = { us: { priority: "Tier 1" } };
  const countryContent = { us: content(150) };
  const nine = rooms(9, "US");
  const ten = rooms(MINIMUM_INDEXABLE_COUNTRY_ROOMS, "US");

  assert.equal(summarizeCountryRouteHealth({ rooms: nine }).indexable, false);
  assert.deepEqual(getEligibleCountrySitemapSlugs({ marketMeta, countryContent, rooms: nine }), []);

  assert.equal(summarizeCountryRouteHealth({ rooms: ten }).indexable, true);
  assert.deepEqual(getEligibleCountrySitemapSlugs({ marketMeta, countryContent, rooms: ten }), ["us"]);
});

test("empty countries and unsupported tiers are excluded", () => {
  assert.deepEqual(
    getEligibleCountrySitemapSlugs({
      marketMeta: { au: { priority: "Tier 1" }, xx: { priority: "Tier 4" } },
      countryContent: { au: content(150), xx: content(500) },
      rooms: []
    }),
    []
  );
});

test("word count includes paragraph and FAQ content", () => {
  assert.equal(countCountryContentWords({
    name: "Sample",
    intro: "one two",
    paragraphs: ["three four"],
    faqs: [["five six", "seven eight"]]
  }), 9);
});

test("production sitemap route uses the shared eligibility helper and live feed", () => {
  const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.match(server, /getCountrySitemapDiagnostics\(\s*\{\s*marketMeta:\s*MARKET_META,\s*countryContent:\s*COUNTRY_PAGE_CONTENT,\s*rooms:\s*feed\.rooms/);
  assert.ok(server.includes('if (pathname === "/sitemap.xml") {'));
  assert.ok(server.includes("diagnostics.eligibleCountrySlugs"));
  assert.ok(server.includes("sitemap(pageOrigin(req), diagnostics.eligibleCountrySlugs)"));
});


test("country route diagnostics log the actual response status after content resolution", () => {
  const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  const routeStart = server.indexOf('const countryRoute = pathname.match');
  const routeEnd = server.indexOf('const file=pathname===', routeStart);
  const route = server.slice(routeStart, routeEnd);
  const contentResolution = route.indexOf("const countryHtml = getCountryPage(");
  const missingContentBranch = route.indexOf('status: 404, contentAvailable: false');
  const successLog = route.indexOf('status: 200, contentAvailable: true');
  assert.ok(contentResolution >= 0);
  assert.ok(missingContentBranch > contentResolution);
  assert.ok(successLog > missingContentBranch);
  assert.ok(route.indexOf("return send(res, 404", missingContentBranch) > missingContentBranch);
  assert.ok(route.indexOf("return send(res, 200", successLog) > successLog);
});

test("production XML sitemap emits an eligibility diagnostic for its generated country set", () => {
  const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  const sitemapStart = server.indexOf('if (pathname === "/sitemap.xml") {');
  const sitemapEnd = server.indexOf('if (pathname === "/sitemap/"', sitemapStart);
  const route = server.slice(sitemapStart, sitemapEnd);
  assert.ok(route.includes('console.info("[country-sitemap]"'));
  assert.ok(route.includes("...diagnostics"));
  assert.ok(route.includes("diagnostics.eligibleCountrySlugs"));
});

test("Search Console discovered country slugs resolve to country content", () => {
  const { COUNTRIES } = require("../country-pages.js");
  const discoveredSlugs = ["ar", "bg", "br", "cn", "ee", "fi", "in", "lv", "mx", "pl", "ro", "rs", "ru", "ua", "za"];
  for (const slug of discoveredSlugs) {
    assert.ok(COUNTRIES[slug], "expected country content for " + slug);
  }
});


test("sitemap diagnostics report feed health, provider states, and valid distinct inventory", () => {
  const diagnostics = getCountrySitemapDiagnostics({
    marketMeta: { us: { priority: "Tier 1" } },
    countryContent: { us: content(120) },
    rooms: [...rooms(5, "US"), ...rooms(5, "US", "bongacams")],
    feedHealth: "partial",
    providerHealth: { chaturbate: "available", bongacams: "unavailable" }
  });
  assert.equal(diagnostics.feedHealth, "partial");
  assert.deepEqual(diagnostics.providerHealth, { chaturbate: "available", bongacams: "unavailable" });
  assert.equal(diagnostics.totalFeedRoomCount, 10);
  assert.equal(diagnostics.validDistinctRoomCount, 10);
  assert.equal(diagnostics.eligibleCountryCount, 1);
  assert.deepEqual(diagnostics.eligibleCountrySlugs, ["us"]);
  assert.equal(diagnostics.excludedCountryCount, 0);
});

test("sitemap diagnostics explain exclusions without weakening the ten-room or content thresholds", () => {
  const nine = rooms(9, "US");
  const duplicatesAndInvalid = [
    nine[0],
    { id: "bad-platform", platform: "unknown", country: "US" },
    { id: "bad-country", platform: "chaturbate", country: "ZZ" }
  ];
  const diagnostics = getCountrySitemapDiagnostics({
    marketMeta: {
      us: { priority: "Tier 1" },
      br: { priority: "Tier 3" },
      xx: { priority: "Tier 4" }
    },
    countryContent: {
      us: content(150),
      br: content(220),
      xx: content(500)
    },
    rooms: [...nine, ...duplicatesAndInvalid],
    feedHealth: "unavailable",
    providerHealth: { chaturbate: "unavailable", bongacams: "unavailable" }
  });
  assert.deepEqual(diagnostics.eligibleCountrySlugs, []);
  assert.equal(diagnostics.validDistinctRoomCount, 9);
  assert.deepEqual(
    diagnostics.excludedCountries.map(country => [country.slug, country.reason, country.qualifyingRoomCount]),
    [
      ["br", "insufficient_valid_rooms", 0],
      ["us", "insufficient_valid_rooms", 9],
      ["xx", "unsupported_market_tier", 0]
    ]
  );
});

test("sitemap diagnostics distinguish insufficient content from insufficient room inventory", () => {
  const diagnostics = getCountrySitemapDiagnostics({
    marketMeta: { us: { priority: "Tier 1" }, ru: { priority: "Tier 3" } },
    countryContent: { us: content(98), ru: content(180) },
    rooms: [...rooms(10, "US"), ...rooms(10, "RU")],
    feedHealth: "healthy",
    providerHealth: { chaturbate: "available", bongacams: "available" }
  });
  assert.deepEqual(diagnostics.eligibleCountrySlugs, ["ru"]);
  assert.deepEqual(
    diagnostics.excludedCountries.map(country => [country.slug, country.reason, country.contentWordCount, country.requiredContentWords]),
    [["us", "insufficient_country_content", 99, 100]]
  );
});

test("empty or missing feed data produces explicit insufficient-room diagnostics", () => {
  const diagnostics = getCountrySitemapDiagnostics({
    marketMeta: { us: { priority: "Tier 1" } },
    countryContent: { us: content(120) },
    rooms: null,
    feedHealth: "unknown"
  });
  assert.equal(diagnostics.totalFeedRoomCount, 0);
  assert.equal(diagnostics.validDistinctRoomCount, 0);
  assert.equal(diagnostics.excludedCountries[0].reason, "insufficient_valid_rooms");
});
