"use strict";

// Guide registry: future guides can be added here as data instead of hand-written
// HTML files. The existing static guides in /guides/*.html keep working unchanged;
// this registry extends /guides/ rather than replacing it.
//
// A registry guide is published (served, listed on /guides/ and added to the
// sitemap) only when ALL of these hold:
//   - published: true
//   - slug matches /^[a-z0-9-]+$/
//   - title, description and h1 are non-empty
//   - sections contain at least MIN_GUIDE_WORDS words of real body text
// Anything else (drafts, planned topics, thin content) is never served as a page
// and never appears in the sitemap or on the guides index.
//
// Entry shape:
// {
//   slug: "best-free-cam-sites-uk",          // URL: /guides/<slug>/
//   title: "...",                            // <title>
//   description: "...",                      // meta description
//   h1: "...",
//   category: "Comparison" | "How-to" | ..., // small label on the guides index
//   summary: "...",                          // card text on the guides index
//   sections: [{ heading: "...", paragraphs: ["...", "..."] }],
//   related: [["/country/gb/", "UK live cams"]],
//   published: false
// }
//
// Copy rules: no earnings promises, no unverified claims (live counts,
// popularity, rates) and no compliance claims.
//
// Planned (not written yet, so not published):
//   - best-free-cam-sites-uk  "Best Free Cam Sites UK"
//   - how-to-start-camming    "How to Start Camming"

const MIN_GUIDE_WORDS = 300;
const GUIDES = [];

function escapeHtml(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
}

function guideWordCount(guide) {
  const parts = [];
  for (const section of Array.isArray(guide && guide.sections) ? guide.sections : []) {
    if (!section || typeof section !== "object") continue;
    if (typeof section.heading === "string") parts.push(section.heading);
    for (const paragraph of Array.isArray(section.paragraphs) ? section.paragraphs : []) {
      if (typeof paragraph === "string") parts.push(paragraph);
    }
  }
  return parts.join(" ").trim().split(/\s+/).filter(Boolean).length;
}

function isPublishableGuide(guide) {
  if (!guide || typeof guide !== "object" || guide.published !== true) return false;
  if (typeof guide.slug !== "string" || !/^[a-z0-9-]+$/.test(guide.slug)) return false;
  for (const key of ["title", "description", "h1"]) {
    if (typeof guide[key] !== "string" || !guide[key].trim()) return false;
  }
  return guideWordCount(guide) >= MIN_GUIDE_WORDS;
}

function publishedGuides(registry = GUIDES) {
  const seen = new Set();
  return (Array.isArray(registry) ? registry : []).filter((guide) => {
    if (!isPublishableGuide(guide) || seen.has(guide.slug)) return false;
    seen.add(guide.slug);
    return true;
  });
}

function findPublishedGuide(slug, registry = GUIDES) {
  return publishedGuides(registry).find((guide) => guide.slug === String(slug || "").toLowerCase()) || null;
}

function guidePath(guide) { return "/guides/" + guide.slug + "/"; }

function renderGuidePage(guide, origin = "https://nightcamfinds.com") {
  const canonical = origin + guidePath(guide);
  const sections = (guide.sections || []).map((section) => {
    const heading = section && section.heading ? "<h2>" + escapeHtml(section.heading) + "</h2>" : "";
    const paragraphs = (section && Array.isArray(section.paragraphs) ? section.paragraphs : [])
      .map((paragraph) => "<p>" + escapeHtml(paragraph) + "</p>").join("");
    return heading + paragraphs;
  }).join("");
  const related = (Array.isArray(guide.related) ? guide.related : [])
    .filter((item) => Array.isArray(item) && /^\/[a-z0-9/#._-]*$/i.test(String(item[0] || "")) && item[1])
    .map(([href, label]) => '<a href="' + escapeHtml(href) + '">' + escapeHtml(label) + "</a>")
    .join(" · ");
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + "<title>" + escapeHtml(guide.title) + '</title><meta name="description" content="' + escapeHtml(guide.description) + '">'
    + '<link rel="canonical" href="' + escapeHtml(canonical) + '"><meta name="robots" content="index,follow,max-image-preview:large">'
    + '<link rel="stylesheet" href="/styles.css"></head><body><div class="wrap">'
    + '<header><a class="logo" href="/">NightCam<span>Finds</span></a><nav><a href="/">Live Now</a><a href="/countries/">Countries</a><a href="/guides/">Guides</a></nav></header>'
    + '<main><article class="seo-content"><p class="eyebrow">' + escapeHtml(guide.category || "Guide") + "</p><h1>" + escapeHtml(guide.h1) + "</h1>"
    + sections
    + (related ? "<h2>Related</h2><p>" + related + "</p>" : "")
    + '<p><a href="/guides/">All guides</a> · <a href="/">Browse Live Rooms</a></p>'
    + '</article></main><footer><span>18+ independent directory.</span><a href="/affiliate-disclosure">Affiliate disclosure</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></footer>'
    + "</div></body></html>";
}

// Adds cards for published registry guides to the static /guides/ index.
function injectGuidesIndex(html, registry = GUIDES) {
  const guides = publishedGuides(registry);
  if (!guides.length || typeof html !== "string" || html.includes('data-ncf-guide-registry')) return html;
  const cards = guides.map((guide) => '<article data-ncf-guide-registry><p class="eyebrow">' + escapeHtml(guide.category || "Guide")
    + '</p><h2><a href="' + guidePath(guide) + '">' + escapeHtml(guide.h1) + "</a></h2><p>" + escapeHtml(guide.summary || guide.description) + "</p></article>").join("\n");
  const marker = "</section>\n<section class=\"seo-content\"><h2>Explore live rooms</h2>";
  if (html.includes(marker)) return html.replace(marker, cards + "\n" + marker);
  return html.replace("</main>", '<section class="grid">' + cards + "</section></main>");
}

module.exports = { GUIDES, MIN_GUIDE_WORDS, guideWordCount, isPublishableGuide, publishedGuides, findPublishedGuide, renderGuidePage, injectGuidesIndex };
