"use strict";

const { normalizeCountryCode } = require("./country-directory.cjs");

const SEPARATORS = [",", ";", "|", "/"];

function inspectLocation(value) {
  if (typeof value !== "string" || !value.trim()) return { shape: "missing", candidates: [] };
  const text = value.trim();
  const separators = SEPARATORS.filter((separator) => text.includes(separator));
  if (!separators.length) {
    const code = normalizeCountryCode(text);
    return { shape: code ? "exact_country" : "undelimited_text", candidates: code ? [{ code, position: "only" }] : [] };
  }
  if (separators.length > 1) return { shape: "mixed_delimiters", candidates: [] };
  const parts = text.split(separators[0]).map((part) => part.trim());
  if (parts.length < 2 || parts.some((part) => !part)) return { shape: "empty_component", candidates: [] };
  const candidates = [];
  parts.forEach((part, index) => {
    const code = normalizeCountryCode(part);
    if (code) candidates.push({ code, position: index === 0 ? "first" : index === parts.length - 1 ? "last" : "middle" });
  });
  return { shape: candidates.length ? "delimited_with_country_component" : "delimited_without_country_component", candidates };
}

function summarizeChaturbateCountryRecovery(rows = []) {
  const source = Array.isArray(rows) ? rows : [];
  const shapes = new Map();
  const candidatePositions = new Map();
  const candidateCountries = new Map();
  const explicitLocationPairs = new Map();
  let explicitRecognizedCount = 0;
  let locationOnlyPotentialCount = 0;
  let explicitLocationConflictCount = 0;
  let rowsWithNonFinalCandidateCount = 0;
  let rowsWithMultipleCandidateCountriesCount = 0;

  for (const row of source) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const explicit = normalizeCountryCode(row.country);
    if (explicit) explicitRecognizedCount += 1;
    const inspected = inspectLocation(row.location);
    shapes.set(inspected.shape, (shapes.get(inspected.shape) || 0) + 1);
    const uniqueCodes = [...new Set(inspected.candidates.map((candidate) => candidate.code))];
    if (uniqueCodes.length > 1) rowsWithMultipleCandidateCountriesCount += 1;
    if (inspected.candidates.some((candidate) => candidate.position !== "last" && candidate.position !== "only")) rowsWithNonFinalCandidateCount += 1;
    for (const candidate of inspected.candidates) {
      const key = candidate.position;
      candidatePositions.set(key, (candidatePositions.get(key) || 0) + 1);
      candidateCountries.set(candidate.code, (candidateCountries.get(candidate.code) || 0) + 1);
    }
    const locationCodes = uniqueCodes;
    if (!explicit && locationCodes.length) locationOnlyPotentialCount += 1;
    if (explicit && locationCodes.some((code) => code !== explicit)) {
      explicitLocationConflictCount += 1;
      for (const code of locationCodes.filter((item) => item !== explicit)) {
        const pair = [explicit, code].sort().join(":");
        explicitLocationPairs.set(pair, (explicitLocationPairs.get(pair) || 0) + 1);
      }
    }
  }

  const sorted = (map, keyName) => [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([key, count]) => ({ [keyName]: key, count }));

  return {
    inspectedRoomCount: source.length,
    explicitRecognizedCount,
    locationOnlyPotentialCount,
    explicitLocationConflictCount,
    rowsWithNonFinalCandidateCount,
    rowsWithMultipleCandidateCountriesCount,
    locationShapeCounts: sorted(shapes, "shape"),
    candidatePositionCounts: sorted(candidatePositions, "position"),
    candidateCountryCounts: sorted(candidateCountries, "country"),
    explicitLocationConflictPairs: [...explicitLocationPairs.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([pair, count]) => ({ countries: pair.split(":"), count }))
  };
}

module.exports = { summarizeChaturbateCountryRecovery, inspectLocation };
