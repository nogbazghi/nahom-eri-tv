# Cloudflare Workers Analytics Engine — reference

Background research from ADR-0027's implementation (spec #231, ticket #232),
kept so future Analytics Engine work doesn't re-research this from scratch.
`worker/watch-counter.js`/`wrangler.toml` are the real, current worked
example of everything below — read this alongside them, not instead of them.

## 1. wrangler.toml binding

```toml
[[analytics_engine_datasets]]
binding = "ANALYTICS"
dataset = "my_dataset"
```

Fields (per the Wrangler config schema):
- `binding` (string, required) — the name exposed on `env` inside the Worker.
- `dataset` (string, optional) — the dataset/table name used in SQL queries. Defaults to the
  binding name if omitted.
- `remote` (boolean, optional) — when `true`, `wrangler dev` / the Vite plugin forward
  `writeDataPoint()` calls to the real remote dataset instead of discarding them locally. Default
  is `false` ("Data points are discarded locally by default.").

**Dataset pre-creation**: not required. The dataset name is just a string you choose; it is
created implicitly the first time a data point is written to it. The dataset name is
account-global: another Worker using the same `dataset` string merges rows into the same table.

Source: [Wrangler configuration — Analytics Engine Datasets](https://developers.cloudflare.com/workers/wrangler/configuration/), [Write to Analytics Engine (example)](https://developers.cloudflare.com/workers/examples/analytics-engine/), [workers-sdk PR #16536 "Support remote Analytics Engine bindings in local dev"](https://github.com/cloudflare/workers-sdk/pull/16536).

## 2. Worker-side write API

```js
env.ANALYTICS.writeDataPoint({
  indexes: ["a3cd45"],                 // sampling key
  blobs: ["Seattle", "USA", "pro_sensor_9000"],
  doubles: [25, 0.5],
});
```

Argument object fields:
- `blobs`: array of strings. Grouping/filtering dimensions. Returned from SQL as `blob1`, `blob2`,
  … in the order written.
- `doubles`: array of numbers. Aggregatable metrics. Returned as `double1`, `double2`, …
- `indexes`: array of strings, used as the sampling key — **max 1 element** ("Analytics Engine will
  accept up to twenty blobs, twenty doubles, and **one index** per call to `writeDataPoint`").

Limits (from the Limits page):
- Up to 20 blobs, 20 doubles, 1 index per data point.
- Total size of all blobs in one data point ≤ 16 KB.
- Each index ≤ 96 bytes.
- Max 250 `writeDataPoint()` calls per Worker invocation.
- Data retained for 3 months.

Sync/async: **do not `await` it**. "You do not need to await `writeDataPoint()` — it will return
immediately, and the Workers runtime handles writing your data in the background." No
`ctx.waitUntil()` needed either.

Sources: [Write to Analytics Engine (example)](https://developers.cloudflare.com/workers/examples/analytics-engine/), [Get started with Workers Analytics Engine](https://developers.cloudflare.com/analytics/analytics-engine/get-started/), [Analytics Engine limits](https://developers.cloudflare.com/analytics/analytics-engine/limits).

## 3. SQL query API (HTTP, for the Python pipeline)

Endpoint:
```
https://api.cloudflare.com/client/v4/accounts/{account_id}/analytics_engine/sql
```
(This is the Analytics-Engine-specific SQL endpoint — distinct from Cloudflare's newer, broader
"SQL API" at `developers.cloudflare.com/analytics/sql-api/`, which covers other datasets like
`events.httpRequests`. Don't mix the two up.)

- Method: `POST`.
- Auth: `Authorization: Bearer <API_TOKEN>` header.
- Body: **raw SQL text**, not JSON — the literal query string as the POST body, no
  `{"query": "..."}` wrapper.
- Response: JSON, default `FORMAT JSON` (ClickHouse-style). Shape:
  ```json
  {
    "meta": [{ "name": "city", "type": "String" }, { "name": "avg_humidity", "type": "Float64" }],
    "data": [{ "city": "Seattle", "avg_humidity": 25.3 }],
    "rows": 1
  }
  ```

Example query (blob1/blob2/double1/double2 map to §2's write order):
```sql
SELECT blob1 AS city, SUM(_sample_interval * double2) / SUM(_sample_interval) AS avg_humidity
FROM my_dataset
WHERE double1 > 0
GROUP BY city
ORDER BY avg_humidity DESC
LIMIT 10
```
Note the `_sample_interval`-weighted aggregation idiom — AE can sample under load, so sums/averages
should weight by `_sample_interval` to stay statistically correct; a documented AE SQL convention,
used in `curation/pipeline.py`'s Analytics Engine query helpers.

Python/`urllib.request` sketch (see `curation/pipeline.py`/`curation/export_weekly_snapshot.py` for
the real, current implementation):
```python
import json
import urllib.request

SQL_URL = "https://api.cloudflare.com/client/v4/accounts/{account_id}/analytics_engine/sql"

def query_analytics_engine(sql, *, account_id, api_token):
    url = SQL_URL.format(account_id=account_id)
    request = urllib.request.Request(
        url,
        data=sql.encode("utf-8"),
        headers={"Authorization": f"Bearer {api_token}"},
        method="POST",
    )
    with urllib.request.urlopen(request) as response:
        return json.loads(response.read().decode())
```

Sources: [Workers Analytics Engine SQL API](https://developers.cloudflare.com/analytics/analytics-engine/sql-api/), [Get started with Workers Analytics Engine](https://developers.cloudflare.com/analytics/analytics-engine/get-started/), [SQL reference — Statements and clauses (FORMAT)](https://developers.cloudflare.com/analytics/analytics-engine/sql-reference/statements/).

## 4. API token permission scope

The docs' own setup instructions say, verbatim: "Create an API Token that has the
**`Account Analytics Read`** permission." In the dashboard's custom-token builder this corresponds
to the permission group **Account → Account Analytics → Read** (resource = your account under
"Account Resources"). Not an "Analytics Engine"-specific label — Cloudflare doesn't appear to have
a narrower, AE-only scope. This is the scope `CF_ANALYTICS_API_TOKEN` (this repo's GitHub Actions
secret) was created with.

Confidence: high on the string "Account Analytics" + "Read"; not 100% certain the live dashboard
UI hasn't since renamed the group — verify against the actual token-creation screen at
<https://dash.cloudflare.com/profile/api-tokens> → "Create Token" → "Custom token" before relying
on the exact label in a new wizard script.

Sources: [Get started with Workers Analytics Engine](https://developers.cloudflare.com/analytics/analytics-engine/get-started/), corroborated by [Cloudflare Analytics Engine connection docs (Sling Data)](https://docs.slingdata.io/connections/api-connections/cloudflare-analytics-engine).

## 5. Local/unit testing

There is **no working local emulation that lets you assert on written data points**. By default,
`wrangler dev`, Miniflare, and `@cloudflare/vitest-pool-workers` all treat `writeDataPoint()` as a
**no-op** — Miniflare has no local AE store, so writes are silently discarded (confirmed by
workers-sdk PR text: "writes were always dropped by Miniflare's local no-op simulator"). The
`remote: true` wrangler.toml flag (§1) can route local-dev writes to the *real* remote dataset for
manual verification, but that's not a path to deterministic test assertions.

This repo doesn't use `@cloudflare/vitest-pool-workers` — `worker/*.test.js` runs on plain Node's
`node:test`, and fakes bindings by hand-rolling a plain object matching the shape the Worker
expects. `worker/watch-counter.test.js`'s `fakeAnalytics()` is the real, current example of this
for Analytics Engine — a plain object with a `writeDataPoint(point)` method pushing onto an array
you assert against, passed in via `env` the same way KV namespaces used to be faked.

Sources: [workers-sdk PR #16536 "Support remote Analytics Engine bindings in local dev"](https://github.com/cloudflare/workers-sdk/pull/16536), [Wrangler configuration (remote flag)](https://developers.cloudflare.com/workers/wrangler/configuration/), `worker/watch-counter.test.js`.
