"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { summarizeFeedIngestion, summarizeMetadataFieldPresence, summarizeChaturbateLocationShapes, classifyChaturbateLocation } = require("../src/services/feed-ingestion-diagnostics.cjs");
const { resolveChaturbateCountry } = require("../src/services/country-directory.cjs");


test("server wires feed ingestion diagnostics to the full ingestion diagnostics service", () => {
  const serverSource = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.ok(serverSource.includes('const { summarizeFeedIngestion } = require("./src/services/feed-ingestion-diagnostics.cjs");'));
  assert.doesNotMatch(serverSource, /summarizeFeedIngestion.*feed-quality-diagnostics/);
});

const room = (username, overrides = {}) => ({
  normalized: {
    id: "chaturbate:" + username,
    platform: "chaturbate",
    username,
    displayName: "Model " + username,
    gender: "female",
    viewerCount: 10,
    isLive: true,
    href: "https://chaturbate.com/" + username + "/",
    country: "GB",
    ...overrides
  },
  rawText: "Friendly chat"
});

test("feed diagnostics separate raw, normalized, accepted, rejected and duplicate counts", () => {
  const result = summarizeFeedIngestion({
    provider: "chaturbate",
    rawRows: [
      { username: "one", country: "GB" },
      { username: "two", country: "GB" },
      { username: "three", country: "" },
      { username: "four" },
      { username: "five", country: "Atlantis" }
    ],
    entries: [
      room("one"),
      room("two", { href: "http://chaturbate.com/two/" }),
      room("three"),
      room("one")
    ],
    pagination: { pagesFetched: 2, receivedCount: 5, uniqueCount: 5, duplicateCount: 0, truncated: false, stopReason: "short_page" }
  });

  assert.equal(result.provider, "chaturbate");
  assert.equal(result.rawRoomCount, 5);
  assert.equal(result.normalizedRoomCount, 4);
  assert.equal(result.acceptedUniqueRoomCount, 2);
  assert.equal(result.rejectedRoomCount, 1);
  assert.equal(result.duplicateRoomCount, 1);
  assert.equal(result.missingCountryCount, 2);
  assert.equal(result.unrecognizedCountryCount, 1);
  assert.deepEqual(result.countryCounts, [{ country: "GB", roomCount: 2 }]);
  assert.deepEqual(result.rejectionReasons, { invalid_destination: 1 });
  assert.deepEqual(result.pagination, {
    pagesFetched: 2, receivedCount: 5, uniqueCount: 5, duplicateCount: 0,
    pageSize: null, maxPages: null, truncated: false, stopReason: "short_page", pageMetrics: []
  });
  assert.equal(JSON.stringify(result).includes('"one"'), false);
});

test("Bonga diagnostics classify country using the same fallback rules as room normalization", () => {
  const result = summarizeFeedIngestion({
    provider: "bongacams",
    rawRows: [
      { username: "a", homecountry: "not-a-country", country: "Germany" },
      { username: "b", homecountry: "unknown", country_code: "GB" },
      { username: "c", homecountry: "mysteryland" },
      { username: "d", hometown: "Nairobi, Kenya" },
      { username: "e", hometown: "Nairobi" },
      { username: "f", homecountry: "", country: null, country_code: 0, hometown: "" },
      { username: "g" }
    ],
    entries: [room("a"), room("b")],
    pagination: { pagesFetched: 5, receivedCount: 500, uniqueCount: 490, duplicateCount: 10, truncated: true, stopReason: "max_pages" }
  });
  assert.deepEqual(result.countryCounts, [
    { country: "DE", roomCount: 1 },
    { country: "GB", roomCount: 1 },
    { country: "KE", roomCount: 1 }
  ]);
  assert.equal(result.missingCountryCount, 1);
  assert.equal(result.unrecognizedCountryCount, 3);
  assert.equal(result.pagination.truncated, true);
  assert.equal(result.pagination.stopReason, "max_pages");
});

test("server records each Chaturbate region and exposes provider diagnostics only on request", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const server = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8");
  assert.ok(server.includes("diagnosticsCollector.chaturbateRegions.push"));
  assert.ok(server.includes('summarizeFeedIngestion({provider:"chaturbate",rawRows:pages.items,entries,pagination:{...pages,pageSize:CHATURBATE_PAGE_SIZE,maxPages}})'));
  assert.ok(server.includes("pageSize:CHATURBATE_PAGE_SIZE,maxPages"));
  assert.ok(server.includes("diagnosticsCollector.bongacams=diagnostics"));
  assert.ok(server.includes("createProviderDiagnosticsSnapshot"));
  assert.ok(server.includes("latestProviderDiagnosticsSnapshot?.providerIngestion"));
  assert.ok(server.includes('console.info("[provider-feed-diagnostics]"'));
});
test("feed diagnostics reject unsupported providers and sanitize pagination fields", () => {
  assert.throws(() => summarizeFeedIngestion({ provider: "other" }), /Unsupported feed provider/);
  const result = summarizeFeedIngestion({
    provider: "chaturbate",
    rawRows: [],
    entries: [],
    pagination: { pagesFetched: -1, receivedCount: "many", stopReason: "secret" }
  });
  assert.deepEqual(result.pagination, {
    pagesFetched: null, receivedCount: null, uniqueCount: null,
    duplicateCount: null, pageSize: null, maxPages: null, truncated: false, stopReason: "unknown", pageMetrics: []
  });
});

test("age-related and promotional rejections are counted without exposing raw profile text", () => {
  const unsafe = room("unsafe");
  unsafe.rawText = "teen room";
  const spam = room("spam");
  spam.normalized.roomSubject = "Join my Telegram channel";
  const result = summarizeFeedIngestion({
    provider: "chaturbate",
    rawRows: [],
    entries: [unsafe, spam]
  });
  assert.deepEqual(result.rejectionReasons, {
    unsafe_age_related_text: 1,
    promotional_spam: 1
  });
  assert.equal(JSON.stringify(result).includes("Telegram"), false);
});


test("Chaturbate diagnostics count metadata presence without exposing values or identities", () => {
  const rows = [
    { username: "private-one", country: "GB", location: "London", region: "Europe", region_name: "", state: null, province: "" },
    { username: "private-two", country: "", location: "Paris", region: { code: "EU" }, region_name: "West", state: 0, province: [] },
    { username: "private-three", country: null, location: "", region: "", region_name: undefined, state: "", province: null }
  ];
  const presence = summarizeMetadataFieldPresence(rows);
  assert.deepEqual(presence, {
    inspectedRoomCount: 3,
    fieldPresenceCounts: { country: 1, location: 2, region: 2, region_name: 1, state: 1, province: 0 }
  });
  const result = summarizeFeedIngestion({ provider: "chaturbate", rawRows: rows });
  assert.deepEqual(result.metadata, {
    ...presence,
    locationShapes: {
      inspectedRoomCount: 3,
      locationShapeCounts: {
        missing: 1,
        exact_country: 0,
        city_country: 0,
        location_country: 0,
        comma_unrecognized: 0,
        semicolon_country: 0,
        pipe_country: 0,
        slash_country: 0,
        semicolon_unrecognized: 0,
        pipe_unrecognized: 0,
        slash_unrecognized: 0,
        mixed_delimiter: 0,
        delimited_empty_component: 0,
        other_nonempty: 2
      }
    },
    safeValueShapes: {
      inspectedRoomCount: 3,
      fieldValueShapeCounts: {
        country: { two_letter_code: 1, missing: 2 },
        location: { single_word_text: 2, missing: 1 }
      }
    },
    countryCandidates: {
      inspectedRoomCount: 3,
      rowsWithVerifiedCandidateCount: 1,
      candidateCountryCounts: [{ country: "GB", roomCount: 1 }],
      verifiedCandidateFieldCounts: { country: 1, location: 0 }
    },
    countryConflicts: {
      provider: "chaturbate",
      inspectedRoomCount: 3,
      explicitRecognizedCount: 1,
      locationRecognizedCount: 0,
      matchingCountryCount: 0,
      conflictingCountryCount: 0,
      locationOnlyRecoverableCount: 0,
      neitherRecognizedCount: 2,
      multipleExplicitFieldConflictCount: 0,
      conflictCountryPairCounts: []
    },
    countryRecovery: {
      inspectedRoomCount: 3,
      explicitRecognizedCount: 1,
      locationOnlyPotentialCount: 0,
      explicitLocationConflictCount: 0,
      rowsWithNonFinalCandidateCount: 0,
      rowsWithMultipleCandidateCountriesCount: 0,
      locationShapeCounts: [
        { shape: "undelimited_text", count: 2 },
        { shape: "missing", count: 1 }
      ],
      candidatePositionCounts: [],
      candidateCountryCounts: [],
      explicitLocationConflictPairs: []
    }
  });
  assert.equal(JSON.stringify(result).includes("private-one"), false);
  assert.equal(JSON.stringify(result).includes("London"), false);
  assert.equal(JSON.stringify(result).includes("Paris"), false);
  assert.equal(result.missingCountryCount, 1);
  assert.equal(result.unrecognizedCountryCount, 1);
});

test("Chaturbate pagination diagnostics preserve bounded config without raising defaults", () => {
  const result = summarizeFeedIngestion({
    provider: "chaturbate", rawRows: [],
    pagination: { pagesFetched: 6, receivedCount: 3000, uniqueCount: 3000, duplicateCount: 0, pageSize: 500, maxPages: 6, truncated: true, stopReason: "max_pages" }
  });
  assert.equal(result.pagination.pageSize, 500);
  assert.equal(result.pagination.maxPages, 6);
  assert.equal(result.pagination.truncated, true);
  assert.equal(result.pagination.stopReason, "max_pages");
});

test("Chaturbate location diagnostics classify shapes without exposing location values or identities", () => {
  const rows = [
    { username: "private-a", location: "GB" },
    { username: "private-b", location: "United States" },
    { username: "private-c", location: "London, United Kingdom" },
    { username: "private-d", location: "Paris, France" },
    { username: "private-e", location: "Springfield, Unknownland" },
    { username: "private-f", location: "Some freeform profile text" },
    { username: "private-g", location: "" },
    { username: "private-h" },
    { username: "private-i", location: null },
    { username: "private-j", location: ["Paris", "France"] }
  ];
  const result = summarizeChaturbateLocationShapes(rows);
  assert.deepEqual(result, {
    inspectedRoomCount: 10,
    locationShapeCounts: {
      missing: 3,
      exact_country: 2,
      city_country: 2,
      location_country: 0,
      comma_unrecognized: 1,
      semicolon_country: 0,
      pipe_country: 0,
      slash_country: 0,
      semicolon_unrecognized: 0,
      pipe_unrecognized: 0,
      slash_unrecognized: 0,
      mixed_delimiter: 0,
      delimited_empty_component: 0,
      other_nonempty: 2
    }
  });
  assert.equal(JSON.stringify(result).includes("London"), false);
  assert.equal(JSON.stringify(result).includes("private-a"), false);
  assert.equal(classifyChaturbateLocation("Nairobi, Kenya"), "city_country");
  assert.equal(classifyChaturbateLocation("Nairobi"), "other_nonempty");
  assert.equal(classifyChaturbateLocation(""), "missing");
});

test("Chaturbate feed metadata includes location shape counts but never raw location text", () => {
  const result = summarizeFeedIngestion({
    provider: "chaturbate",
    rawRows: [
      { username: "secret-user", country: "", location: "Berlin, Germany" },
      { username: "secret-user-two", country: "US", location: "Los Angeles, California" }
    ]
  });
  assert.deepEqual(result.metadata.locationShapes.locationShapeCounts, {
    missing: 0,
    exact_country: 0,
    city_country: 1,
    location_country: 0,
    comma_unrecognized: 1,
    semicolon_country: 0,
    pipe_country: 0,
    slash_country: 0,
    semicolon_unrecognized: 0,
    pipe_unrecognized: 0,
    slash_unrecognized: 0,
    mixed_delimiter: 0,
    delimited_empty_component: 0,
    other_nonempty: 0
  });
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes("Berlin"), false);
  assert.equal(serialized.includes("secret-user"), false);
  assert.equal(serialized.includes("Los Angeles"), false);
});

test("Chaturbate feed diagnostics use a recognized location country without exposing raw location",()=>{
 const result=summarizeFeedIngestion({
  provider:"chaturbate",
  rawRows:[
   {username:"private-1",country:"",location:"London, United Kingdom"},
   {username:"private-2",country:"Atlantis",location:"Paris, France"},
   {username:"private-3",country:"",location:"Nairobi"},
   {username:"private-4",country:"",location:"Springfield, Unknownland"},
   {username:"private-5",country:"US",location:"Paris, France"},
   {username:"private-6",country:"",location:["Paris","France"]}
  ]
 });
 assert.deepEqual(result.countryCounts,[
  {country:"FR",roomCount:1},
  {country:"GB",roomCount:1},
  {country:"US",roomCount:1}
 ]);
 assert.equal(result.missingCountryCount,0);
 assert.equal(result.unrecognizedCountryCount,3);
 const serialized=JSON.stringify(result);
 for(const privateValue of ["private-1","London","United Kingdom","Paris","Atlantis","Springfield","Nairobi"]) {
  assert.equal(serialized.includes(privateValue),false);
 }
});

test("pagination diagnostics preserve repeated-page truncation and sanitize page metrics", () => {
  const result = summarizeFeedIngestion({
    provider: "chaturbate", rawRows: [],
    pagination: {
      pagesFetched: 2, receivedCount: 4, uniqueCount: 2, duplicateCount: 2,
      pageSize: 2, maxPages: 5, truncated: true, stopReason: "repeated_page",
      pageMetrics: [
        { offset: 0, responseTimeMs: 18, receivedCount: 2, uniqueCount: 2, duplicateCount: 0 },
        { offset: 2, responseTimeMs: 23, receivedCount: 2, uniqueCount: 0, duplicateCount: 2, username: "must-not-appear" },
        { offset: -1, responseTimeMs: "fast", receivedCount: 1, uniqueCount: 1, duplicateCount: 0 }
      ]
    }
  });
  assert.equal(result.pagination.truncated, true);
  assert.equal(result.pagination.stopReason, "repeated_page");
  assert.deepEqual(result.pagination.pageMetrics, [
    { offset: 0, responseTimeMs: 18, receivedCount: 2, uniqueCount: 2, duplicateCount: 0 },
    { offset: 2, responseTimeMs: 23, receivedCount: 2, uniqueCount: 0, duplicateCount: 2 },
    { offset: null, responseTimeMs: null, receivedCount: 1, uniqueCount: 1, duplicateCount: 0 }
  ]);
  assert.equal(JSON.stringify(result).includes("must-not-appear"), false);
});

test("Chaturbate location diagnostics recognize a valid country suffix after multiple location components", () => {
  const rows = [
    { username: "private-a", location: "New York, NY, United States" },
    { username: "private-b", location: "Berlin, State, Germany" },
    { username: "private-c", location: "Springfield, Unknownland, Region" },
    { username: "private-d", location: "Nairobi, Kenya" }
  ];
  const result = summarizeChaturbateLocationShapes(rows);
  assert.deepEqual(result.locationShapeCounts, {
    missing: 0,
    exact_country: 0,
    city_country: 1,
    location_country: 2,
    comma_unrecognized: 1,
    semicolon_country: 0,
    pipe_country: 0,
    slash_country: 0,
    semicolon_unrecognized: 0,
    pipe_unrecognized: 0,
    slash_unrecognized: 0,
    mixed_delimiter: 0,
    delimited_empty_component: 0,
    other_nonempty: 0
  });
  assert.equal(classifyChaturbateLocation("New York, NY, United States"), "location_country");
  assert.equal(classifyChaturbateLocation("Springfield, Unknownland, Region"), "comma_unrecognized");
  const serialized = JSON.stringify(result);
  for (const privateValue of ["New York", "Berlin", "Nairobi", "private-a"]) {
    assert.equal(serialized.includes(privateValue), false);
  }
});


test("Chaturbate location diagnostics classify semicolon and pipe country suffixes without inferring ambiguous formats", () => {
  const rows = [
    { username: "private-a", location: "Toronto; Canada" },
    { username: "private-b", location: "Sydney | Australia" },
    { username: "private-c", location: "Springfield; Unknownland" },
    { username: "private-d", location: "Berlin | Unknownland" },
    { username: "private-e", location: "Paris, France | Europe" },
    { username: "private-f", location: "London,, United Kingdom" },
    { username: "private-g", location: "Somewhere / Germany" },
    { username: "private-h", location: "Somewhere / Unknownland" },
    { username: "private-i", location: "Paris, France / Germany" },
    { username: "private-j", location: "Paris / France, Germany" },
    { username: "private-k", location: "Nairobi, Kenya" }
  ];
  const result = summarizeChaturbateLocationShapes(rows);
  assert.deepEqual(result.locationShapeCounts, {
    missing: 0,
    exact_country: 0,
    city_country: 1,
    location_country: 0,
    comma_unrecognized: 0,
    semicolon_country: 1,
    pipe_country: 1,
    slash_country: 1,
    semicolon_unrecognized: 1,
    pipe_unrecognized: 1,
    slash_unrecognized: 1,
    mixed_delimiter: 3,
    delimited_empty_component: 1,
    other_nonempty: 0
  });
  assert.equal(classifyChaturbateLocation("Toronto; Canada"), "semicolon_country");
  assert.equal(classifyChaturbateLocation("Sydney | Australia"), "pipe_country");
  assert.equal(classifyChaturbateLocation("Springfield; Unknownland"), "semicolon_unrecognized");
  assert.equal(classifyChaturbateLocation("Berlin | Unknownland"), "pipe_unrecognized");
  assert.equal(classifyChaturbateLocation("Paris, France | Europe"), "mixed_delimiter");
  assert.equal(classifyChaturbateLocation("London,, United Kingdom"), "delimited_empty_component");
  assert.equal(classifyChaturbateLocation("Somewhere / Germany"), "slash_country");
  assert.equal(classifyChaturbateLocation("Somewhere / Unknownland"), "slash_unrecognized");
  assert.equal(classifyChaturbateLocation("Paris, France / Germany"), "mixed_delimiter");
  assert.equal(classifyChaturbateLocation("Paris / France, Germany"), "mixed_delimiter");
  assert.equal(resolveChaturbateCountry("", "Somewhere / Germany"), "DE");
  assert.equal(resolveChaturbateCountry("", "Somewhere / Unknownland"), "");
  assert.equal(resolveChaturbateCountry("", "Paris, France / Germany"), "");
  assert.equal(resolveChaturbateCountry("", "Paris / France, Germany"), "");
  const serialized = JSON.stringify(result);
  for (const privateValue of ["Toronto", "Sydney", "Springfield", "Unknownland", "private-a"]) {
    assert.equal(serialized.includes(privateValue), false);
  }
});

test("Chaturbate safe diagnostics distinguish scripts without exposing source text", () => {
  const rows = [
    { location: "россия" },
    { location: "日本" },
    { location: "مصر" },
    { location: "ישראל" },
    { location: "Ελλάδα" },
    { location: "भारत" },
    { location: "未知の場所" },
    { location: "Nairobi" }
  ];
  const result = summarizeFeedIngestion({ provider: "chaturbate", rawRows: rows });
  assert.deepEqual(result.metadata.safeValueShapes.fieldValueShapeCounts.location, {
    cyrillic_text: 1,
    cjk_text: 2,
    arabic_text: 1,
    hebrew_text: 1,
    greek_text: 1,
    devanagari_text: 1,
    single_word_text: 1
  });
  const serialized = JSON.stringify(result);
  for (const value of ["россия", "日本", "مصر", "ישראל", "Ελλάδα", "भारत", "未知の場所", "Nairobi"]) {
    assert.equal(serialized.includes(value), false);
  }
});


test("accepted country recovery diagnostics count only accepted unique rooms by safe country provenance", () => {
  const result = summarizeFeedIngestion({
    provider: "chaturbate",
    rawRows: [
      { country: "GB", location: "London, United Kingdom" },
      { country: "", location: "Paris, France" },
      { country: "US", location: "Paris, France" },
      { country: "", location: "Nairobi" },
      { country: "DE", location: "Berlin, Germany" }
    ],
    entries: [
      room("explicit", { country: "GB" }),
      room("recovered", { country: "FR" }),
      room("conflict", { country: "US" }),
      room("unrecognized", { country: "" }),
      room("rejected", { country: "DE", href: "http://chaturbate.com/rejected/" }),
      room("explicit")
    ]
  });

  assert.deepEqual(result.acceptedCountryRecovery, {
    acceptedUniqueRoomCount: 4,
    acceptedWithRecognizedCountryCount: 3,
    acceptedWithoutRecognizedCountryCount: 1,
    acceptedExplicitCount: 1,
    acceptedLocationOnlyCount: 1,
    acceptedConflictingCount: 1,
    acceptedUnclassifiedCount: 1,
    countries: [
      { country: "FR", acceptedUniqueRoomCount: 1, explicitCountryCount: 0, locationOnlyRecoveryCount: 1, conflictingCountryCount: 0, unrecognizedCountryCount: 0 },
      { country: "GB", acceptedUniqueRoomCount: 1, explicitCountryCount: 1, locationOnlyRecoveryCount: 0, conflictingCountryCount: 0, unrecognizedCountryCount: 0 },
      { country: "US", acceptedUniqueRoomCount: 1, explicitCountryCount: 0, locationOnlyRecoveryCount: 0, conflictingCountryCount: 1, unrecognizedCountryCount: 0 }
    ]
  });
  const serializedRecovery = JSON.stringify(result.acceptedCountryRecovery);
  for (const privateValue of ['"explicit"', '"recovered"', '"conflict"', '"unrecognized"', "London"]) {
    assert.equal(serializedRecovery.includes(privateValue), false);
  }
});

test("accepted country recovery diagnostics use Bonga explicit fields before hometown fallback", () => {
  const result = summarizeFeedIngestion({
    provider: "bongacams",
    rawRows: [
      { homecountry: "Germany", hometown: "Berlin, Germany" },
      { homecountry: "", country: "", country_code: "", hometown: "Nairobi, Kenya" },
      { homecountry: "United States", hometown: "Paris, France" }
    ],
    entries: [
      { normalized: { ...room("bonga-explicit").normalized, id: "bongacams:bonga-explicit", platform: "bongacams", href: "https://bongacams.com/bonga-explicit/", country: "DE" }, rawText: "" },
      { normalized: { ...room("bonga-location").normalized, id: "bongacams:bonga-location", platform: "bongacams", href: "https://bongacams.com/bonga-location/", country: "KE" }, rawText: "" },
      { normalized: { ...room("bonga-conflict").normalized, id: "bongacams:bonga-conflict", platform: "bongacams", href: "https://bongacams.com/bonga-conflict/", country: "US" }, rawText: "" }
    ]
  });
  assert.deepEqual(result.acceptedCountryRecovery.countries, [
    { country: "DE", acceptedUniqueRoomCount: 1, explicitCountryCount: 1, locationOnlyRecoveryCount: 0, conflictingCountryCount: 0, unrecognizedCountryCount: 0 },
    { country: "KE", acceptedUniqueRoomCount: 1, explicitCountryCount: 0, locationOnlyRecoveryCount: 1, conflictingCountryCount: 0, unrecognizedCountryCount: 0 },
    { country: "US", acceptedUniqueRoomCount: 1, explicitCountryCount: 0, locationOnlyRecoveryCount: 0, conflictingCountryCount: 1, unrecognizedCountryCount: 0 }
  ]);
});


test("accepted Bonga recovery marks conflicting explicit country fields even when hometown is absent", () => {
  const result = summarizeFeedIngestion({
    provider: "bongacams",
    rawRows: [
      { homecountry: "Germany", country: "France", country_code: "DE" },
      { homecountry: "Germany", country: "Germany", hometown: "Berlin, Germany" },
      { homecountry: "", country: "", country_code: "", hometown: "Nairobi, Kenya" }
    ],
    entries: [
      { normalized: { ...room("bonga-field-conflict").normalized, id: "bongacams:bonga-field-conflict", platform: "bongacams", country: "DE", href: "https://bongacams.com/field-conflict/" }, rawText: "" },
      { normalized: { ...room("bonga-match").normalized, id: "bongacams:bonga-match", platform: "bongacams", country: "DE", href: "https://bongacams.com/match/" }, rawText: "" },
      { normalized: { ...room("bonga-location-only").normalized, id: "bongacams:bonga-location-only", platform: "bongacams", country: "KE", href: "https://bongacams.com/location-only/" }, rawText: "" }
    ]
  });

  assert.equal(result.acceptedCountryRecovery.acceptedExplicitCount, 1);
  assert.equal(result.acceptedCountryRecovery.acceptedLocationOnlyCount, 1);
  assert.equal(result.acceptedCountryRecovery.acceptedConflictingCount, 1);
  assert.equal(result.acceptedCountryRecovery.acceptedUnclassifiedCount, 0);
  assert.deepEqual(result.acceptedCountryRecovery.countries, [
    { country: "DE", acceptedUniqueRoomCount: 2, explicitCountryCount: 1, locationOnlyRecoveryCount: 0, conflictingCountryCount: 1, unrecognizedCountryCount: 0 },
    { country: "KE", acceptedUniqueRoomCount: 1, explicitCountryCount: 0, locationOnlyRecoveryCount: 1, conflictingCountryCount: 0, unrecognizedCountryCount: 0 }
  ]);
  const serialized = JSON.stringify(result.acceptedCountryRecovery);
  for (const privateValue of ["bonga-field-conflict", "Germany", "France", "Berlin", "Nairobi"]) {
    assert.equal(serialized.includes(privateValue), false);
  }
});

test("regional feed labels are not treated as country provenance", () => {
  const result = summarizeFeedIngestion({
    provider: "chaturbate",
    rawRows: [{ country: "", location: "", region: "Europe" }],
    entries: [room("region-only", { country: "" })]
  });
  assert.equal(result.acceptedCountryRecovery.acceptedUnclassifiedCount, 1);
  assert.equal(result.acceptedCountryRecovery.acceptedWithRecognizedCountryCount, 0);
  assert.deepEqual(result.acceptedCountryRecovery.countries, []);
});


test("Bonga feed diagnostics use the production normalizer for verified Cyrillic Ukraine aliases", () => {
  const result = summarizeFeedIngestion({
    provider: "bongacams",
    rawRows: [
      { username: "private-one", homecountry: "україна" },
      { username: "private-two", homecountry: "украина" },
      { username: "private-three", homecountry: " Atlantis " }
    ],
    entries: [
      room("private-one", { country: "UA" }),
      room("private-two", { country: "UA" }),
      room("private-three", { country: "" })
    ]
  });

  assert.deepEqual(result.countryCounts, [{ country: "UA", roomCount: 2 }]);
  assert.equal(result.missingCountryCount, 0);
  assert.equal(result.unrecognizedCountryCount, 1);
  assert.equal(result.acceptedCountryRecovery.acceptedUniqueRoomCount, 3);
  assert.equal(result.acceptedCountryRecovery.acceptedExplicitCount, 2);
  assert.equal(result.acceptedCountryRecovery.acceptedUnclassifiedCount, 1);
  assert.deepEqual(result.acceptedCountryRecovery.countries, [{
    country: "UA",
    acceptedUniqueRoomCount: 2,
    explicitCountryCount: 2,
    locationOnlyRecoveryCount: 0,
    conflictingCountryCount: 0,
    unrecognizedCountryCount: 0
  }]);

  const serialized = JSON.stringify(result);
  for (const privateValue of ["private-one", "private-two", "private-three", "Atlantis"]) {
    assert.equal(serialized.includes(privateValue), false);
  }
});

test("Bonga feed diagnostics use the production normalizer for hometown aliases without city inference", () => {
  const result = summarizeFeedIngestion({
    provider: "bongacams",
    rawRows: [
      { username: "private-one", hometown: "Київ, Україна" },
      { username: "private-two", hometown: "Украина" },
      { username: "private-three", hometown: "Киев" }
    ],
    entries: [
      room("private-one", { country: "UA" }),
      room("private-two", { country: "UA" }),
      room("private-three", { country: "" })
    ]
  });

  assert.deepEqual(result.countryCounts, [{ country: "UA", roomCount: 2 }]);
  assert.equal(result.missingCountryCount, 0);
  assert.equal(result.unrecognizedCountryCount, 1);
  assert.equal(result.acceptedCountryRecovery.acceptedExplicitCount, 0);
  assert.equal(result.acceptedCountryRecovery.acceptedLocationOnlyCount, 2);
  assert.equal(result.acceptedCountryRecovery.acceptedUnclassifiedCount, 1);
  assert.equal(JSON.stringify(result).includes("Київ"), false);
  assert.equal(JSON.stringify(result).includes("Киев"), false);
});
