// Pure Channel filter decision logic (ticket #261, part of spec #248). No
// DOM or browser-global access — mirrors favorites.js/guide-sections.js —
// so this is both <script type="module">-loadable by the browser (via
// app.js) and import-able directly by node --test (guide-filter.test.js).

export function matchesChannelFilter(query, displayName) {
  return displayName.toLowerCase().includes(query.toLowerCase());
}

export function filterChannelNames(query, channelNames) {
  return channelNames.filter((name) => matchesChannelFilter(query, name));
}
