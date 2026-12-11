"use strict";

const { MARKET_META } = require("./src/config/market-countries.cjs");

const COUNTRIES = {
  us: {
    code: "US", name: "United States", adjective: "United States", region: "the United States",
    intro: "Explore public live rooms associated with the United States. NightCamFinds helps adult visitors compare currently listed rooms, viewer activity, categories and partner platforms before choosing where to continue. Listings come from partner feeds, so availability, room subjects and viewer counts can change without notice.",
    paragraphs: [
      "Use the category links to narrow the directory to female, male, trans or couples rooms. Where a broadcaster feed supplies a country label, it can help you discover rooms associated with the United States; it is not a guarantee of a performer's residence or nationality.",
      "NightCamFinds is an independent discovery directory, not a streaming service. Selecting a room takes you to the relevant partner platform, where its own account rules, age requirements, privacy policy and payment terms apply. Review those terms before registering or spending.",
      "For visitors in different US time zones, the directory can be useful at different points in the day. A room marked live is simply a snapshot from the feed, not a promise that the broadcaster will remain online. Compare the room description and category, then use the partner site's own controls to decide whether to stay, follow or leave.",
    ],
    faqs: [
      ["Are these rooms hosted by NightCamFinds?", "No. NightCamFinds lists public room information and links to partner platforms. Video and account activity take place on those platforms."],
      ["Are all listed broadcasters in the United States?", "Not necessarily. Country labels depend on information supplied in partner feeds and may be missing or inaccurate."],
      ["Does opening a room cost money?", "Browsing this directory is free. Partner platforms may offer free public rooms and paid features; check their terms before making a purchase."]
    ]
  },
  gb: {
    code: "GB", name: "United Kingdom", adjective: "UK", region: "the United Kingdom",
    intro: "Find the best cam sites UK in 2026 with NightCamFinds. Compare top live cam sites for the United Kingdom, including Chaturbate United Kingdom rooms, free public cams, and currently active models. Our independent directory helps you discover high-quality UK cam sites, filter by category, and check live viewer counts before you visit a partner platform.",
    paragraphs: [
      "Looking for cam sites UK or the best Chaturbate United Kingdom options? This page aggregates live rooms associated with the UK from partner feeds. Browse female, male, trans, and couples categories, then open any room to continue on the partner platform. Country labels come from the feeds and are not independently verified.",
      "NightCamFinds is a free discovery directory for cam sites UK — we do not host streams or process payments. When you select a room you are taken to the partner site (such as Chaturbate), where their age rules, privacy policy, and pricing apply. Always review those terms before registering or spending.",
      "UK viewers often search for cam sites uk, chaturbate united kingdom, and free live cams. Activity varies by time of day across the UK. Treat the listings as a real-time snapshot for discovery. Check the room description on the partner platform and use its safety and reporting tools if you choose to interact.",
    ],
    faqs: [
      ["What are the best cam sites UK?", "NightCamFinds lists currently active public rooms associated with the United Kingdom from major partner platforms including Chaturbate. Availability changes frequently, so the directory is designed for discovery rather than a fixed ranking."],
      ["Is Chaturbate available in the United Kingdom?", "Yes. Chaturbate United Kingdom rooms appear in the listings when the partner feed supplies a UK country label. You continue to Chaturbate itself to watch or interact."],
      ["Are these UK cam sites free to browse?", "Browsing NightCamFinds is free. Partner platforms may offer free public rooms as well as paid private shows or tips; check their terms before making a purchase."],
      ["Does a UK label mean the model is in the United Kingdom?", "No. Country information is supplied by partner feeds and is not independently verified. It is a discovery signal only."]
    ]
  },
  ca: {
    code: "CA", name: "Canada", adjective: "Canadian", region: "Canada",
    intro: "Discover public live rooms associated with Canada through the NightCamFinds directory. Compare room categories, available descriptions and live viewer activity before choosing a partner platform. Listings are supplied by external feeds and can change throughout the day, which means a room shown here may no longer be online when you open it.",
    paragraphs: [
      "Browse female, male, trans and couples categories to narrow the listings. Country labels are displayed only when partner feeds provide country information. They are not independent verification of a broadcaster's location, citizenship or identity.",
      "NightCamFinds is a directory rather than a streaming or payment service. Room links take visitors to external partner platforms. Read the relevant platform's privacy policy, age requirements and payment terms before registering or using paid features.",
      "Activity can vary across Canadian time zones, and listings may include broadcasters from other locations as well. Use the country filter as a discovery aid rather than proof of where someone lives. Before interacting, review the room description on the partner site and make your own decision about whether its community rules and features suit you.",
    ],
    faqs: [
      ["Are the listings guaranteed to be online?", "No. Room availability and viewer counts change as broadcasters start and stop streaming."],
      ["Does a Canada label prove a broadcaster is Canadian?", "No. The label comes from partner-feed data and is not independently verified."],
      ["Who handles accounts and payments?", "The partner platform does. NightCamFinds does not host streams or process broadcaster-platform payments."]
    ]
  }
};

// Truncated for this call - full file needs complete content
