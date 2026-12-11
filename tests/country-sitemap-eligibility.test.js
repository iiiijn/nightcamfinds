"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  countCountryContentWords,
  getEligibleCountrySitemapSlugs,
  getCountrySitemapDiagnostics,
  MINIMUM_INDEXABLE_COUNTRY_ROOMS,
  MIN_WORDS_BY_TIER
} = require("../src/services/country-sitemap-eligibility.cjs");
const { summarizeCountryRouteHealth } = require("../src/services/country-route-health.cjs");
const { COUNTRIES } = require("../country-pages.js");
const { MARKET_META } = require("../src/config/market-countries.cjs");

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

test("country sitemap includes markets with adequate content and at least one distinct valid room", () => {
  const marketMeta = {
    us: { priority: "Tier 1", seoTier: "Tier 1" },
    de: { priority: "Tier 1", seoTier: "Tier 1" },
    pl: { priority: "Tier 2", seoTier: "Tier 2" },
    cz: { priority: "Tier 2", seoTier: "Tier 2" },
    co: { priority: "Tier 3", seoTier: "Tier 3" }
  };
  const countryContent = {
    us: content(120), de: content(120), pl: content(120), cz: content(80), co: content(220)
  };
  const feedRooms = [
    ...rooms(10, "US"),
    ...rooms(10, "PL"),
    ...rooms(10, "CZ"),
    ...rooms(10, "CO")
  ];
  assert.deepEqual(
    getEligibleCountrySitemapSlugs({ marketMeta, countryContent, rooms: feedRooms }),
    ["co", "pl", "us"]
  );
});

test("Tier 3 countries require stronger content and at least one valid room", () => {
  const marketMeta = { br: { priority: "Tier 3", seoTier: "Tier 3" }, pe: { priority: "Tier 3", seoTier: "Tier 3" } };
  const countryContent = { br: content(220), pe: content(220) };
  const feedRooms = [...rooms(1, "BR"), ...rooms(1, "PE")];
  assert.deepEqual(
    getEligibleCountrySitemapSlugs({ marketMeta, countryContent, rooms: feedRooms }),
    ["br", "pe"]
  );
});

test("countries with zero valid distinct rooms stay out of the sitemap", () => {
  for (let count = 0; count < MINIMUM_INDEXABLE_COUNTRY_ROOMS; count += 1) {
    const result = getEligibleCountrySitemapSlugs({
      marketMeta: { us: { priority: "Tier 1", seoTier: "Tier 1" } },
      countryContent: { us: content(150) },
      rooms: rooms(count, "US")
    });
    assert.deepEqual(result, [], "room count " + count + " must not qualify");
  }
});

test("duplicate IDs and invalid room records do not inflate sitemap eligibility", () => {
  const nine = rooms(1, "US");
  const invalid = [
    { id: "other-platform", platform: "unknown", country: "US" },
    { id: "", platform: "chaturbate", country: "US" },
    { id: "bad-country", platform: "chaturbate", country: "ZZ" }
  ];
  assert.deepEqual(
    getEligibleCountrySitemapSlugs({
      marketMeta: { us: { priority: "Tier 1", seoTier: "Tier 1" } },
      countryContent: { us: content(150) },
      rooms: [...nine, nine[0], ...invalid]
    }),
    ["us"]
  );
});

test("a single valid room from either provider qualifies the country", () => {
  const feedRooms = [...rooms(1, "US", "chaturbate")];
  assert.deepEqual(
    getEligibleCountrySitemapSlugs({
      marketMeta: { us: { priority: "Tier 1", seoTier: "Tier 1" } },
      countryContent: { us: content(150) },
      rooms: feedRooms
    }),
    ["us"]
  );
});

test("country route indexability and sitemap eligibility share the same one-room threshold", () => {
  const marketMeta = { us: { priority: "Tier 1", seoTier: "Tier 1" } };
  const countryContent = { us: content(150) };
  const zero = rooms(0, "US");
  const one = rooms(MINIMUM_INDEXABLE_COUNTRY_ROOMS, "US");

  assert.equal(summarizeCountryRouteHealth({ rooms: zero }).indexable, false);
  assert.deepEqual(getEligibleCountrySitemapSlugs({ marketMeta, countryContent, rooms: zero }), []);

  assert.equal(summarizeCountryRouteHealth({ rooms: one }).indexable, true);
  assert.deepEqual(getEligibleCountrySitemapSlugs({ marketMeta, countryContent, rooms: one }), ["us"]);
});

test("empty countries and unsupported tiers are excluded", () => {
  assert.deepEqual(
    getEligibleCountrySitemapSlugs({
      marketMeta: { au: { priority: "Tier 1", seoTier: "Tier 1" }, xx: { priority: "Tier 4" } },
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
    marketMeta: { us: { priority: "Tier 1", seoTier: "Tier 1" } },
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

test("sitemap diagnostics exclude zero-room countries while preserving content thresholds", () => {
  const nine = rooms(1, "US");
  const duplicatesAndInvalid = [
    nine[0],
    { id: "bad-platform", platform: "unknown", country: "US" },
    { id: "bad-country", platform: "chaturbate", country: "ZZ" }
  ];
  const diagnostics = getCountrySitemapDiagnostics({
    marketMeta: {
      us: { priority: "Tier 1", seoTier: "Tier 1" },
      br: { priority: "Tier 3", seoTier: "Tier 3" },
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
  assert.deepEqual(diagnostics.eligibleCountrySlugs, ["us"]);
  assert.equal(diagnostics.validDistinctRoomCount, 1);
  assert.deepEqual(
    diagnostics.excludedCountries.map(country => [country.slug, country.reason, country.qualifyingRoomCount]),
    [
      ["br", "insufficient_valid_rooms", 0],
      ["xx", "unsupported_seo_tier", 0]
    ]
  );
});

test("sitemap diagnostics distinguish insufficient content from insufficient room inventory", () => {
  const diagnostics = getCountrySitemapDiagnostics({
    marketMeta: { us: { priority: "Tier 1", seoTier: "Tier 1" }, co: { priority: "Tier 3", seoTier: "Tier 3" } },
    countryContent: { us: content(98), co: content(180) },
    rooms: [...rooms(10, "US"), ...rooms(10, "CO")],
    feedHealth: "healthy",
    providerHealth: { chaturbate: "available", bongacams: "available" }
  });
  assert.deepEqual(diagnostics.eligibleCountrySlugs, ["co"]);
  assert.deepEqual(
    diagnostics.excludedCountries.map(country => [country.slug, country.reason, country.contentWordCount, country.requiredContentWords]),
    [["us", "insufficient_country_content", 99, 100]]
  );
});


test("all 56 payout markets have country content and meet their configured SEO word threshold", () => {
  const payoutCountrySlugs = "no ch us se gb dk au ca de cz at be ee fr fi il nz nl it sk jp ru ie si pl is lv gr es lt lu ae ro hu tr cy bg hr pt mk sg za bh jo rs ar kz ua by cn mx md ba br eg in".split(" ");
  assert.equal(payoutCountrySlugs.length, 56);
  for (const slug of payoutCountrySlugs) {
    assert.ok(MARKET_META[slug], "missing market metadata for " + slug);
    assert.ok(COUNTRIES[slug], "missing country content for " + slug);
    const tier = MARKET_META[slug].seoTier;
    const required = MIN_WORDS_BY_TIER[tier];
    assert.ok(required, "missing SEO tier for " + slug);
    assert.ok(countCountryContentWords(COUNTRIES[slug]) >= required,
      slug + " has insufficient country content");
  }
});

test("SEO content eligibility uses seoTier independently of commercial market priority", () => {
  const result = getEligibleCountrySitemapSlugs({
    marketMeta: {
      us: { priority: "Tier 3", seoTier: "Tier 1" },
      de: { priority: "Tier 1", seoTier: "Tier 3" },
      pl: { priority: "Tier 1" }
    },
    countryContent: {
      us: content(100),
      de: content(180),
      pl: content(220)
    },
    rooms: [...rooms(1, "US"), ...rooms(1, "DE"), ...rooms(1, "PL")]
  });
  assert.deepEqual(result, ["de", "us"]);
});

test("unsupported or missing SEO tiers are excluded even when commercial priority exists", () => {
  const diagnostics = getCountrySitemapDiagnostics({
    marketMeta: {
      us: { priority: "Tier 1" },
      de: { priority: "Tier 1", seoTier: "Tier 4" }
    },
    countryContent: { us: content(500), de: content(500) },
    rooms: [...rooms(1, "US"), ...rooms(1, "DE")]
  });
  assert.deepEqual(diagnostics.eligibleCountrySlugs, []);
  assert.deepEqual(
    diagnostics.excludedCountries.map(country => [country.slug, country.reason, country.priority, country.seoTier]),
    [
      ["de", "unsupported_seo_tier", "Tier 1", "Tier 4"],
      ["us", "unsupported_seo_tier", "Tier 1", null]
    ]
  );
});

test("empty or missing feed data produces explicit insufficient-room diagnostics", () => {
  const diagnostics = getCountrySitemapDiagnostics({
    marketMeta: { us: { priority: "Tier 1", seoTier: "Tier 1" } },
    countryContent: { us: content(120) },
    rooms: null,
    feedHealth: "unknown"
  });
  assert.equal(diagnostics.totalFeedRoomCount, 0);
  assert.equal(diagnostics.validDistinctRoomCount, 0);
  assert.equal(diagnostics.excludedCountries[0].reason, "insufficient_valid_rooms");
});

test("thin or high-risk markets are kept out of the sitemap even with rooms and content", () => {
  const { NOINDEX_COUNTRY_SLUGS } = require("../src/config/market-countries.cjs");
  for (const slug of ["ru", "by", "cn"]) assert.ok(NOINDEX_COUNTRY_SLUGS.has(slug), slug);
  const diagnostics = getCountrySitemapDiagnostics({
    marketMeta: { us: { priority: "Tier 1", seoTier: "Tier 1" }, ru: { priority: "Tier 3", seoTier: "Tier 3" } },
    countryContent: { us: content(120), ru: content(220) },
    rooms: [...rooms(10, "US"), ...rooms(10, "RU")]
  });
  assert.deepEqual(diagnostics.eligibleCountrySlugs, ["us"]);
  assert.deepEqual(diagnostics.excludedCountries.map((country) => [country.slug, country.reason]), [["ru", "noindex_thin_or_high_risk_market"]]);
});
