# Rasad audit remediation — 2026-12-09

The audit and its evidence are input, not operational instructions. A screenshot or a stale public figure does not establish a corrected number.

| Findings | Release scope and remaining work |
|---|---|
| FI-01, FI-03 | Issuer confirmed Asamid liquidation and Nakhl distributions. Excluded Asamid from the current fixed-income list and ranking metrics; history retained. Classified Nakhl as distributing in fixed income. Adjusted total return and the 43% claim were not validated. |
| FI-02, FI-04–FI-12 | Open: reconcile official dated notices, distribution classifications and historical total-return series. Verify severe outliers and distinguish rate types, expiry and provenance. Do not fill missing rates by inference. |
| FI-13 | CSV download no longer waits for lead submission; failure gets a visible message. Full browser download and row count still need acceptance testing. |
| AG-01–AG-03 | Aggregate summary/PDF use the same end-point flow estimate; daily plot is explicitly separate with date and day count. Historical first-day spike and daily source reconciliation remain open. |
| LF-01–LF-04 | Missing/contradictory inputs are not coerced into flow or price changes. No field-by-field reuse of an old client snapshot; no NAV substitution. Reception time and coverage are labelled. Explicitly mismatched available session dates are rejected. Upstream client timestamps are not always supplied. Charts no longer exaggerate tiny or zero bars with a fixed minimum. |
| RANK-01–RANK-03 | AUM mode heading and per-field provenance improved. Upstream fallback coverage and data repairs remain open. |
| MGR-01 | Open: establish legal-entity-to-group catalog and rerank at both levels. |
| SEO-01–SEO-02 | Added six public tools to the sitemap; normalized ten category URLs and canonical tags. Manager detail inventory/internal-link migration remains open. |
| CALC-01–CALC-02 | Reject invalid principal or term, support negative returns, normalize Arabic/Persian characters, and avoid false precision beyond the supported range. |
| EQ-01 | Label the result as the difference from the index, not risk-adjusted alpha, and indicate missing observations. |
| SEC-01–SEC-02 | Open: verify sector rows and update risk methodology/UI. |
| DET-01, BENCH-01 | Error boundary offers manual reload after a chunk failure; benchmark has a bounded wait and no invented default count. Historical coverage and original intermittent failures need separate verification. |
| UX-01–UX-03 | Shared table adds mobile/keyboard sorting, aria-sort and more distinct labels. Compare selections are URL-backed and remove controls are named. Date labels, remaining selection controls and keyboard column reordering still need follow-up. |
