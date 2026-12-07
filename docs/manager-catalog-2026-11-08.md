# Stable manager identities — 8 November 2026

## Authority and scope

`server/manager_catalog.json` is the maintained Rasad-owned manager/group master list, version 2026-11-08.2. It is persisted as a versioned file, not regenerated from Fipiran/TSETMC on each request or job. The backend and frontend use the same catalog. Source observations keep their original spelling in `_rasadRawManager`; API rows add `_rasadManagerId` and catalog version. Financial observations and fund identities are unchanged. The public read-only catalog is `/api/managers/catalog`.

The existing page's same-brand grouping scope is retained; these are display groups and not a claim that every entity in a group is the same legal company. Exact approved aliases are used, never fuzzy matching. Similar distinct firms remain separate (e.g. تامین سرمایه بانک مسکن vs گروه سرمایه گذاری مسکن, رایاسهم vs رایا نیکان, and سبدگردان لقمان vs گروه سرمایه گذاری لقمان). Unknown future names remain auditable and distinct until added to the maintained catalog; alias spelling changes not yet registered are not guaranteed to resolve automatically.

## Repairs and evidence

- User-confirmed aliases: پاداش / پاداش سرمایه; کورش / کوروش; ایساتیس پویا / پویا کیش / ایساتیس پویا کیش.
- تصمیم / تصمیم نگار ارزش آفرینان unified using the current fund inventory and the named fixed-income/market-making products.
- Misspelled `سبدگران توسعه فیروزه` and `سبدگران هوشمند رابین` unified with their correctly spelled managers. Whitespace, legal suffixes, Arabic/Persian letters and existing approved aliases are normalized consistently.
- Canonical names are fixed by the catalog, not the first source row or entity-type combination seen during rendering.
- Two non-manager source labels (`هیئت مدیره صندوق`, `سازمان بورس و اوراق بهادار`) no longer appear as ranked managers. Their fund rows are retained as unassigned.
- Existing old manager-core URLs resolve through the same alias registry. The `/managers/` routing fallback now serves the current manager entry rather than an unrelated old home bundle.

The saved 647-row production inventory had 194 raw source spellings and 167 groups under the old parser. After normalization there are 159 registered groups, 620 assigned fund rows and 27 unassigned rows (25 were already blank/placeholder; two had non-manager labels). No fund row or financial field was removed or altered. Static-snapshot AUM sums reconcile exactly using decimal arithmetic. This does not certify that all source AUM observations are current, or identify the missing managers of those 27 funds.

Current merged memberships: پاداش سرمایه 9 funds, کوروش 6, ایساتیس پویا کیش 5. The reproducible check is `ops/audit_manager_catalog.py SNAPSHOT.json`; the snapshot is a downloaded `/api/funds/compare?date=2026-11-08&view=compact` response. Only aggregate counts and public manager names are recorded here.

## Verification and publication

Python catalog tests: five; manager historical ranking/benchmark tests: five; fund view tests: five; live-efficiency tests: four. JS catalog tests: three; existing data-contract tests: seven. Checks cover alias roundtrips for every catalog entry, distinct-company separation, unknown-name handling, idempotence, unchanged financial fields and source spelling preservation. Frontend build and prerender completed successfully.

Backend existing-file checksums matched before replacement. Backup: `/var/backups/rasad/manager-catalog.IMl6KT`. API service restarted successfully. New hashed frontend assets plus manager list/history entries were overlaid without deleting old assets or replacing the home/B2B entry points. Nginx validation passed before reload; the original config and manager entries are recoverable from the backup. Public compare/catalog and manager routes returned 200. Browser verification of the final release showed 159 managers, 647 total funds, 620 assigned funds and the single canonical rows for پاداش سرمایه, کوروش and ایساتیس پویا کیش, without the misspelled سبدگران rows. The public catalog reports version 2026-11-08.2 and 159 entries.

Maintenance: add a new approved manager or alias to the shared JSON catalog with a version increment, run both language contract tests and the inventory reconciliation, then publish consistently. Do not automatically rewrite canonical IDs/names from upstream feeds.
