// Shared fail-safe wrapper around window.localStorage (ticket #241, part of
// #236). Consolidates the near-identical try/catch read/write glue that used
// to live separately in favorites-ui.js, i18n-ui.js, ios-install-hint-ui.js,
// and curation-review-ui.js. Reaches directly into the ambient
// `localStorage` global rather than accepting it as a parameter — matches
// this codebase's existing convention (lineup-data.js's `fetch`,
// ios-install-hint-ui.js's `navigator`) of touching ambient globals directly
// instead of dependency-injecting them.
//
// Every catch here fails safe and silent: a read returns the caller's
// fallback, a write/remove is a silent no-op. Private browsing, storage
// disabled, quota exceeded, or a corrupt stored value must never throw past
// this module — same behavior as the call sites it replaces, just shared
// instead of duplicated. No logging, no behavior change by error type.
//
// Deliberately untested — matches the house style of every call site this
// replaces, each documented as "untested glue... verified by running the
// app." This repo has zero tests touching localStorage anywhere.

// Reads `key` and JSON.parses it, returning `fallback` if the key is absent,
// storage is unavailable, or the stored value doesn't parse. Callers that
// need more than "did it parse" (e.g. curation-review-ui.js's "is it
// actually an array" check on collapsed channels) do that validation
// themselves on the returned value — this module only guarantees a parsed
// value or the fallback.
export function readJSON(key, fallback) {
  try {
    const stored = localStorage.getItem(key);
    return stored ? JSON.parse(stored) : fallback;
  } catch {
    return fallback;
  }
}

// Serializes `value` to JSON and writes it to `key`. Silent no-op if
// storage is unavailable — the caller's in-memory state still reflects the
// change for the current page view, it just won't be remembered next visit.
export function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Nothing more we can do if storage is unavailable.
  }
}

// Reads `key` as a plain string, returning `fallback` if the key is absent
// or storage is unavailable. No parsing — callers compare the raw string
// themselves (e.g. ios-install-hint-ui.js's `=== "true"`).
export function readString(key, fallback) {
  try {
    const stored = localStorage.getItem(key);
    return stored === null ? fallback : stored;
  } catch {
    return fallback;
  }
}

// Writes a plain string to `key`. Silent no-op if storage is unavailable.
export function writeString(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Nothing more we can do if storage is unavailable.
  }
}

// Removes `key` entirely. Silent no-op if storage is unavailable.
export function remove(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing more we can do if storage is unavailable.
  }
}
