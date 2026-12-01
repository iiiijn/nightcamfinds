"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeBongaCountry } = require("../src/services/bonga-country-normalizer.cjs");

test("Bonga country normalization prefers explicit provider country fields", () => {
  assert.equal(normalizeBongaCountry({ homecountry: "россия", country: "DE" }), "RU");
  assert.equal(normalizeBongaCountry({ homecountry: "not-a-country", country: "Germany" }), "DE");
  assert.equal(normalizeBongaCountry({ country_code: "gb" }), "GB");
});

test("Bonga country normalization recognizes the two verified Cyrillic Ukraine homecountry aliases", () => {
  assert.equal(normalizeBongaCountry({ homecountry: "україна" }), "UA");
  assert.equal(normalizeBongaCountry({ homecountry: "украина" }), "UA");
  assert.equal(normalizeBongaCountry({ homecountry: "  УКРАЇНА  " }), "UA");
  assert.equal(normalizeBongaCountry({ homecountry: "  УКРАИНА  " }), "UA");
  assert.equal(normalizeBongaCountry({ homecountry: "unknown", hometown: "україна" }), "UA");
  assert.equal(normalizeBongaCountry({ homecountry: "unknown", hometown: "украина" }), "UA");
});

test("Bonga country normalization recognizes the verified Cyrillic Kazakhstan alias", () => {
  assert.equal(normalizeBongaCountry({ homecountry: "казахстан" }), "KZ");
  assert.equal(normalizeBongaCountry({ homecountry: "КАЗАХСТАН" }), "KZ");
  assert.equal(normalizeBongaCountry({ homecountry: "  КазахСТАН  " }), "KZ");
  assert.equal(normalizeBongaCountry({ country: "unknown", hometown: "казахстан" }), "KZ");
});

test("Bonga country normalization accepts only explicit country values in hometown", () => {
  assert.equal(normalizeBongaCountry({ hometown: "Nairobi, Kenya" }), "KE");
  assert.equal(normalizeBongaCountry({ hometown: "Moscow, Russia" }), "RU");
  assert.equal(normalizeBongaCountry({ hometown: "Germany" }), "DE");
  assert.equal(normalizeBongaCountry({ hometown: "Nairobi, Kenya", country: "unknown" }), "KE");
});

test("Bonga country normalization does not guess from cities, languages, or arbitrary text", () => {
  assert.equal(normalizeBongaCountry({ hometown: "Nairobi" }), "");
  assert.equal(normalizeBongaCountry({ hometown: "Berlin" }), "");
  assert.equal(normalizeBongaCountry({ hometown: "English, German" }), "");
  assert.equal(normalizeBongaCountry({ hometown: "Somewhere, Unknownland" }), "");
  assert.equal(normalizeBongaCountry({ hometown: "Paris, France / Berlin, Germany" }), "");
  assert.equal(normalizeBongaCountry({ homecountry: "Українаx" }), "");
  assert.equal(normalizeBongaCountry({ homecountry: "украинa" }), "");
  assert.equal(normalizeBongaCountry({ homecountry: "казахстанx" }), "");
  assert.equal(normalizeBongaCountry({ homecountry: "bongacams" }), "");
  assert.equal(normalizeBongaCountry(null), "");
  assert.equal(normalizeBongaCountry([]), "");
});
