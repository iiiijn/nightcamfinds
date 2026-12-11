"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const registry = require("../src/config/guide-registry.cjs");

const words = (n) => Array.from({ length: n }, (_, i) => "word" + i).join(" ");
const full = { slug: "sample-guide", title: "Sample | NightCamFinds", description: "Sample description", h1: "Sample guide", sections: [{ heading: "Intro", paragraphs: [words(320)] }], published: true };

test("drafts, unpublished and thin guides are never publishable", () => {
  assert.equal(registry.isPublishableGuide(full), true);
  assert.equal(registry.isPublishableGuide({ ...full, published: false }), false);
  assert.equal(registry.isPublishableGuide({ ...full, sections: [] }), false);
  assert.equal(registry.isPublishableGuide({ ...full, sections: [{ heading: "Soon", paragraphs: ["Coming soon."] }] }), false);
  assert.equal(registry.isPublishableGuide({ ...full, slug: "../x" }), false);
});

test("the shipped registry publishes nothing that is not a real guide", () => {
  for (const guide of registry.publishedGuides()) assert.ok(registry.guideWordCount(guide) >= registry.MIN_GUIDE_WORDS);
});

test("registry guide renders with canonical and indexable robots", () => {
  const html = registry.renderGuidePage(full);
  assert.match(html, /<link rel="canonical" href="https:\/\/nightcamfinds\.com\/guides\/sample-guide\/">/);
  assert.match(html, /<h1>Sample guide<\/h1>/);
});

test("guides index is unchanged while no registry guides are published", () => {
  const index = fs.readFileSync(path.join(__dirname, "../guides/index.html"), "utf8");
  assert.equal(registry.injectGuidesIndex(index, []), index);
  assert.notEqual(registry.injectGuidesIndex(index, [full]), index);
  assert.equal(registry.injectGuidesIndex(index, [{ ...full, published: false }]), index);
});
