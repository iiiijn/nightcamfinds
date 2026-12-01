"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { summarizeChaturbateCountryRecovery, inspectLocation } = require("../src/services/chaturbate-country-recovery-diagnostics.cjs");

test("country recovery diagnostics classify verified components without returning source text", () => {
  const rows = [
    { username: "private-user-1", country: "", location: "City, Germany" },
    { username: "private-user-2", country: "US", location: "Toronto, Canada" },
    { username: "private-user-3", country: "", location: "Berlin; Germany" },
    { username: "private-user-4", country: "", location: "City / State, France" },
    { username: "private-user-5", country: "", location: "Unknown City" }
  ];
  const result = summarizeChaturbateCountryRecovery(rows);
  assert.equal(result.inspectedRoomCount, 5);
  assert.equal(result.locationOnlyPotentialCount, 2);
  assert.equal(result.explicitLocationConflictCount, 1);
  assert.equal(result.rowsWithNonFinalCandidateCount, 1);
  const serialized = JSON.stringify(result);
  for (const privateValue of ["private-user", "Germany", "Toronto", "Berlin", "Unknown City", "City"]) {
    assert.equal(serialized.includes(privateValue), false);
  }
});

test("ambiguous mixed delimiters are never interpreted as country candidates", () => {
  assert.deepEqual(inspectLocation("City, State; Germany"), {
    shape: "mixed_delimiters",
    candidates: []
  });
});

test("recognized country component position is diagnostic only", () => {
  assert.deepEqual(inspectLocation("Germany, City"), {
    shape: "delimited_with_country_component",
    candidates: [{ code: "DE", position: "first" }]
  });
});
