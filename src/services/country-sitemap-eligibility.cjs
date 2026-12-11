"use strict";

const { isValidCountryRoom, normalizeCountryCode } = require("./country-directory.cjs");
const { NOINDEX_COUNTRY_SLUGS } = require("../config/market-countries.cjs");

const MINIMUM_INDEXABLE_COUNTRY_ROOMS = 1;
const MIN_WORDS_BY_TIER = Object.freeze({
  "Tier 1": 100,
  "Tier 2": 100,
  "Tier 3": 180
});

function countCountryContentWords(country) {
  if (!country || typeof country !== "object") return 0;
  const parts = [country.name, country.intro];
  if (Array.isArray(country.paragraphs)) parts.push(...country.paragraphs);
  if (Array.isArray(country.faqs)) {
    for (const faq of country.faqs) {
      if (Array.isArray(faq)) parts.push(...faq);
    }
  }
  return parts.filter((part) => typeof part === "string")
    .join(" ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function countIndexableCountryRooms(rooms = []) {
  const uniqueByCountry = new Map();
  for (const room of Array.isArray(rooms) ? rooms : []) {
    if (!isValidCountryRoom(room)) continue;
    const countryCode = normalizeCountryCode(room.country).toLowerCase();
    if (!countryCode) continue;
    if (!uniqueByCountry.has(countryCode)) uniqueByCountry.set(countryCode, new Set());
    uniqueByCountry.get(countryCode).add(String(room.id).trim());
  }
  return uniqueByCountry;
}

function getCountrySitemapDiagnostics({ marketMeta = {}, countryContent = {}, rooms = [], feedHealth = "unknown", providerHealth = {} } = {}) {
  const roomIdsByCountry = countIndexableCountryRooms(rooms);
  const eligibleCountrySlugs = [];
  const excludedCountries = [];

  for (const rawSlug of Object.keys(marketMeta).sort()) {
    const slug = String(rawSlug).toLowerCase();
    const priority = marketMeta[rawSlug] && marketMeta[rawSlug].priority;
    const seoTier = marketMeta[rawSlug] && marketMeta[rawSlug].seoTier;
    const minimumWords = MIN_WORDS_BY_TIER[seoTier];
    const qualifyingRoomCount = roomIdsByCountry.get(slug)?.size || 0;
    const contentWordCount = countCountryContentWords(countryContent[slug]);
    let exclusionReason = "";

    if (!/^[a-z]{2}$/.test(slug)) exclusionReason = "invalid_country_slug";
    else if (NOINDEX_COUNTRY_SLUGS.has(slug)) exclusionReason = "noindex_thin_or_high_risk_market";
    else if (!minimumWords) exclusionReason = "unsupported_seo_tier";
    else if (qualifyingRoomCount < MINIMUM_INDEXABLE_COUNTRY_ROOMS) exclusionReason = "insufficient_valid_rooms";
    else if (contentWordCount < minimumWords) exclusionReason = "insufficient_country_content";

    if (exclusionReason) {
      excludedCountries.push({
        slug,
        priority: priority || null,
        seoTier: seoTier || null,
        qualifyingRoomCount,
        requiredRoomCount: MINIMUM_INDEXABLE_COUNTRY_ROOMS,
        contentWordCount,
        requiredContentWords: minimumWords || null,
        reason: exclusionReason
      });
    } else {
      eligibleCountrySlugs.push(slug);
    }
  }

  return {
    feedHealth,
    providerHealth: {
      chaturbate: providerHealth.chaturbate || "unknown",
      bongacams: providerHealth.bongacams || "unknown"
    },
    totalFeedRoomCount: Array.isArray(rooms) ? rooms.length : 0,
    validDistinctRoomCount: [...roomIdsByCountry.values()].reduce((sum, ids) => sum + ids.size, 0),
    eligibleCountryCount: eligibleCountrySlugs.length,
    eligibleCountrySlugs,
    excludedCountryCount: excludedCountries.length,
    excludedCountries
  };
}

function getEligibleCountrySitemapSlugs(options = {}) {
  return getCountrySitemapDiagnostics(options).eligibleCountrySlugs;
}

module.exports = {
  countCountryContentWords,
  countIndexableCountryRooms,
  getEligibleCountrySitemapSlugs,
  getCountrySitemapDiagnostics,
  MINIMUM_INDEXABLE_COUNTRY_ROOMS,
  MIN_WORDS_BY_TIER
};
