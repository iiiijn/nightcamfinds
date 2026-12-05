const grid = document.querySelector("#grid");
const loadMoreButton = document.querySelector("#load-more");
let currentOffset = 0;
const notice = document.querySelector("#notice");
const gate = document.querySelector("#gate");
const countEl = document.querySelector("#result-count");
const sort = document.querySelector("#sort");
const q = document.querySelector("#q");
const countrySelect = document.querySelector("#country");
const regionSelect = document.querySelector("#region");
const languageSelect = document.querySelector("#language");
let selectedTag = "";

let ageAccepted = false;
try { ageAccepted = localStorage.getItem("ncf18") === "1"; } catch (_) {}
if (ageAccepted && gate) gate.hidden = true;
document.querySelector("#enter")?.addEventListener("click", () => {
  try { localStorage.setItem("ncf18", "1"); } catch (_) {}
  document.documentElement.classList.add("ok");
  document.documentElement.classList.remove("age-pending");
  if (gate) gate.hidden = true;
});

const PAGES = {
  all: ["Independent discovery", "Who's live in your country, tonight.", "Explore live rooms, compare viewer counts, and open a room on Chaturbate or BongaCams. NightCamFinds does not stream video itself.", "NightCamFinds — Live cam directory"],
  live: ["Live now", "Rooms that are live now", "Currently online rooms from partner platforms. Counts and subjects come from the feed and can change every minute.", "Live cams now — NightCamFinds"],
  female: ["Women", "Live Female Cams & Webcam Models", "Discover live female cams from Chaturbate and BongaCams. Browse free public rooms by country, language, or viewer count. Open a room on the partner platform to chat or tip. NightCamFinds is an independent directory.", "Live Female Cams | Free Webcam Girls | NightCamFinds"],
  male: ["Men", "Live Male Cams & Male Webcam Models", "Browse live male cams and gay cams from partner platforms. Filter by country or popularity, then continue to the room on Chaturbate or BongaCams. Independent 18+ directory.", "Live Male Cams | Gay Cams | NightCamFinds"],
  trans: ["Trans", "Live Trans Cams & Transgender Models", "Find live trans cams and transgender webcam models. Browse public rooms by country or tags, then open the room on its partner platform. NightCamFinds does not host video.", "Live Trans Cams | Transgender Webcam | NightCamFinds"],
  couples: ["Couples", "Live Couples Cams & Couple Webcam Shows", "Watch live couples cams and couple shows from Chaturbate and BongaCams. Filter rooms by country or viewer activity and open on the partner site. Independent directory for 18+.", "Live Couples Cams | Couple Webcam | NightCamFinds"],
  hd: ["HD", "Find HD live cams", "Browse rooms the feed marks as HD. Quality can change with the broadcaster's connection.", "HD live cams — NightCamFinds"],
  new: ["New", "Find new live broadcasters", "Browse rooms marked new in the live feed. Availability changes as broadcasters come online and offline.", "New live cams — NightCamFinds"],
  popular: ["Popular", "Find the most watched live rooms", "Browse rooms sorted by current viewer count and continue to the broadcaster's room on its partner platform.", "Popular live cams — NightCamFinds"],
  countries: ["Countries", "Live cams by country", "Pick a country to filter rooms that publish a country code. Not every room includes one.", "Live cams by country — NightCamFinds"]
};

const path = location.pathname.replaceAll("/", "") || "all";
const category = PAGES[path] ? path : "all";
const page = PAGES[category];
const queryParams = new URLSearchParams(location.search);
const kicker = document.querySelector("#kicker");
if (kicker) kicker.textContent = page[0];
const pageTitle = document.querySelector("#page-title");
if (pageTitle && page[1]) pageTitle.textContent = page[1];
const pageIntro = document.querySelector("#page-intro");
if (pageIntro) pageIntro.textContent = page[2];
document.title = page[3];
document.querySelector('meta[name="description"]').setAttribute("content", page[2]);
document.querySelector('link[rel="canonical"]').href = location.origin + location.pathname;
if (category === "popular" || queryParams.get("sort") === "viewers") sort.value = "viewers";
document.querySelectorAll("nav a").forEach((a) => {
  if (a.getAttribute("href") === location.pathname) a.setAttribute("aria-current", "page");
});

// ... rest of the file remains unchanged ...
