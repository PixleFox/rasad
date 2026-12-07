# Bandwidth optimization status

Implemented, tested and published on production after connectivity returned on 8 November 2026. No traffic add-on was purchased.

## Changes

- Origin JSON gzip with quality negotiation, deterministic compression and private response cache isolation.
- Conditional GET/ETag for anonymous compare/list/ranking responses; browser preserves latest response and reuses it for 304.
- LiveFlow, Aggregate live table and Triggers polling pauses outside market hours and in hidden tabs. Initial load still works outside market hours.
- LiveFlow and batch client reject/deduplicate overlapping refreshes.
- Batch flow view contains only fields consumed by all three current clients; default full endpoint contract retained.
- Per-instrument pending refreshes shared between concurrent batch requests; successful background refresh updates the memory cache.
- Live ingestion and public TSE gateway share the persisted source cache. Gzip requested and decoded for TSE traffic.

## Measurements and tests

Real retained compare JSON: 1,058,934 bytes. New HTTP helper sent 97,287 gzip bytes (90.81% smaller); decompressed bytes exactly matched. Same ETag returned HTTP 304 with an empty body. This is a local HTTP test, not measured production savings.

17 Python unit tests and 7 existing JS data-contract tests passed; production frontend build passed. Source modules passed Python compilation.

Production current compact compare returned HTTP 200 with gzip (98,267 transmitted bytes, 647 fund records). A historical compare returned 83,338 gzip bytes and the subsequent conditional request returned HTTP 304 with zero body bytes. Live-flow, aggregate, fixed-income, managers and ranking routes returned HTTP 200. API and live worker were active; worker cycles stored 366/366 targets with zero failures in approximately 17–18 seconds. These are point-in-time checks, not a month-long performance guarantee.

Nginx compression configuration passed validation before reload. Relevant frontend route entries and new hashed assets were overlaid without deleting existing assets or overwriting the home/B2B entry points. Backend and route backups were retained under /var/backups/rasad. The deployed compare-cache OOM safeguard was preserved.

Rotated nginx logs covering 25 October–8 November contain 153,511 parsed requests and 12,739,727,069 response-body bytes (12.74 decimal GB); 101 lines were unparsed. Compare, batch and list endpoints account for about 10.68 GB, roughly 84% of those logged bytes. This window differs from the provider billing window and excludes incoming source traffic, SSH, headers and other network transfers. It does not establish the cause of the full 300 GB bill. The background video accounts for about 104 MB in these logs, not hundreds of GB.

An eth0 RX/TX recorder now runs every five minutes via /etc/cron.d/rasad-network-usage and persists daily measurements under /var/lib/rasad/network-usage.json. It measures from its initial baseline; it does not reconstruct past provider usage. Provider counting policy and daily ingress/egress breakdown still need reconciliation.

## Capacity planning

Do not multiply a 90.81% JSON saving by the full hosting bill. Provider traffic also includes ingestion, static/media, backups and network overhead.

Old bill: about 300 GB over 19 days, about 16 GB/day. At that unchanged pace, 11 more days needs about 176 GB; rounding to 200 GB is an emergency additive allowance, NOT a purchase authorization or proof it will be required after optimization.

For a 31-day period with 1.5x headroom: budget = measured daily total GB × 31 × 1.5. A 300 GB allowance supports about 6.45 GB/day safely; 500 GB supports about 10.75 GB/day; 1 TB about 21.5 GB/day.

Recommendation: production is now reachable and optimized. Without measurements after deployment, 1 TB is the conservative envelope for the old ~16 GB/day pace. After 7 representative days, 500 GB may suffice if total stays below ~10 GB/day; 300 GB needs a daily total below about 6.45 GB with the same headroom. Do not claim 300 GB is sufficient or insufficient after optimization without those measurements.

## Remaining operating follow-up

1. Retain rollback backups and compare seven representative days of new network measurements with provider accounting.
2. Public production gzip/ETag and route checks passed. Continue observing authenticated/B2B paths without publicly caching account responses.
3. HTTP log audit completed; reconcile its narrower scope with provider incoming/outgoing totals.
4. Confirm CDN cache for static assets, range handling/video cache, and origin JSON compression. Do not cache account/auth endpoints publicly.
5. Configure provider notifications at 50%, 70%, 85% and daily run-rate alert; require explicit authorization for any paid add-on or auto-renewal. Notifications do not prevent hard suspension by themselves.
6. After traffic classification, apply appropriate bot/rate limits without blocking ordinary data polling. No evidence of an attack has yet been established.

No automatic purchases, new paid plans, disabling backups, or reduced market-data freshness were applied.

## Follow-up API latency audit and release

8 November follow-up: profiling found that a current-day overlay reran fund-master bootstrap/alias repairs and transferred the entire daily price history to Python on every read. A real profile took 3.303 seconds, with 804 execute calls and roughly 172,000 row allocations. Historical compare was already about 0.2 seconds.

The live overlay now reads the already-initialized identity map without bootstrap writes; normal ingestion/catalog maintenance still performs bootstrap. PostgreSQL calculates cumulative adjusted return indexes with a grouped double-precision logarithmic sum instead of returning every history row. The existing split/outlier guard, date cutoff and SQLite fallback are retained. No additional response-cache delay was introduced.

Before publication, the old and new calculation matched on all 383 production funds, with maximum relative difference 3.56e-15 (floating-point rounding). New regression tests cover date cutoffs, outliers, boundaries, identity mapping, a write-free live overlay, concurrent reader sharing and failed-job cleanup. 33 Python tests across the affected modules/HTTP transfer and seven JS data-contract tests passed. Two changed production modules were checksum-verified against the baseline, backed up to /var/backups/rasad/api-efficiency.v5SujD and published; only the API service needed restarting.

Public HTTPS timings (small point-in-time samples, not a latency SLA):

| Endpoint | Before | After | Compressed body |
|---|---|---|---|
| Today's compact compare | 2.90–3.56 s | 0.56–0.63 s | about 98 KB |
| Today's fund list | 2.79 s | 0.45 s | about 74 KB |
| Rankings | 2.99 s | 0.56–0.67 s | about 25 KB |
| Historical compact compare | 0.18–0.20 s | 0.19–0.27 s | about 83 KB |

Category flow history returned in 1.03 s, daily fixed-income averages in 0.40 s, gold portfolios/exchange rate/new fund events in 0.04–0.05 s. Unchanged historical responses still returned 304 with zero body bytes. Unauthorized admin export still returned 401.

Four concurrent local-origin reads initially each took about 2.75–2.88 s because identical live overlays still ran independently. In-flight-only sharing now coalesces identical base snapshots without retaining a completed result or adding TTL delay. Repeating four concurrent reads returned all 647 funds in 1.16–1.22 s per request; a subsequent public request took 0.60 s. This is a modest concurrency smoke check, not a load-capacity benchmark. It does not assert sub-two-second performance for every page, network or concurrency level.

An independent data-health check returned 503/degraded for fund_identity, ime_gold, inflation and market_benchmarks. Its records include a DNS failure for the IME source, an inflation-parser failure and stale health/run records. This is not an API latency failure and was not hidden or marked healthy by this release; source freshness needs separate repair/verification. Successful HTTP and faster reads do not prove that every source dataset is up to date.
