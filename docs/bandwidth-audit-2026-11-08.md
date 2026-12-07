# Rasad bandwidth incident — 2026-11-08

Initial read-only diagnosis. Subsequent authorized implementation and live evidence are recorded in bandwidth-optimization-2026-11-08.md; the observations below describe the pre-fix state.

## Observed

- User's provider screenshot: VPS irvm-245480 / 87.107.165.210 network suspended for bandwidth overuse; 300.05 GB of 300 GB in the 20 October–19 November period.
- At the 8 November investigation, public origin HTTP and SSH connections timed out. Request logs and deployed compression settings could not be inspected.
- Local retained compact compare response: 645 rows, 1,058,934 bytes; Python gzip.compress yields 91,305 bytes. This is an estimate of compressibility, NOT observed on-wire bytes.
- src/hooks/useLiveFundRefresh.js: visible pages poll every 10 seconds during market hours. useRangeFunds/useRankingData retrieve a complete current compare snapshot, not a small delta. Historical snapshots are cached in the browser after initial retrieval.
- src/pages/LiveFlow.jsx: 10-second interval has no visibility/market-hours guard. Full linked instrument batch is requested; server returns full clientType and closingPriceInfo objects. Multiple tabs can multiply outgoing transfers. Source-side caching reduces upstream work but does not eliminate response bytes sent to each browser.
- server/leads_api.py: compare response is no-store; application server has no explicit compression in send_json_bytes. The effective nginx/CDN compression of origin JSON is unknown. An August architecture note is not current proof.
- server/update_live_fund_data.py: 20-second target cadence, three TSE fetches per fund per cycle, with separate browser gateway cache. Upstream fetch_json does not request gzip explicitly. Actual incoming byte volume is unmeasured.
- Home desktop background video is about 3 MB; some static PNGs are 1–2.2 MB. Traffic contribution depends on origin/CDN cache hits and visits; not measured.
- Existing daily local database backup sample is 235 MiB. One successful transfer daily is only about 7.4 GB per 30 days, not 300 GB. Actual run/retry count is unverified.

## Sensitivity calculation

1,058,934 bytes × 360 requests/hour = 381.22 MB/hour per open page before compression.
At 9.5 hours × 22 market days, this is 79.67 GB/page/month uncompressed or 6.87 GB if compressed to the measured gzip size. These are scenarios, not attribution of the provider bill.

## Required evidence after origin connectivity returns

1. Provider inbound/outbound totals, counting policy and daily breakdown.
2. Nginx access logs: aggregate body_bytes_sent by URI, status, hour, user agent and client (account for trusted CDN forwarding); identify full compare, TSE batch/history, media and downloads.
3. Live nginx configuration, JSON Content-Encoding/Content-Length and CDN hit/miss behavior.
4. Process/network counters and updater/backup logs to separate source ingestion from browser egress and maintenance transfers.

## Priorities, not applied

- Stop LiveFlow polling while hidden/outside market hours; prevent overlapping refreshes.
- Keep required <=30-second freshness using shared compact/delta current metrics, not complete historical/identity snapshots every 10 seconds.
- Verify JSON compression at the origin-to-CDN hop as well as CDN-to-browser.
- Share persisted source cache between worker ingestion and browser gateway; poll static metadata/history less often.
- Inspect bot traffic before rate limiting; do not infer an attack from aggregate bytes alone.

Conclusion: overuse is confirmed; the exact cause is not. The current code contains credible amplification paths that warrant correction, but logs are necessary to distinguish normal audience demand, inefficient polling/ingestion, bot traffic and maintenance downloads.
