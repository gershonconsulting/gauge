# Gauge dashboard 1.0.0 and monthly PDF reports

Production: https://gauge.gershon.ai

## Release

- Deploy the contents of `site/` to the existing Cloudflare Pages **gauge-gershon-ai** project, Production. It is a direct-upload project; a GitHub push does not publish it.
- Preserve the GAUGE_KV binding and the existing LINKEDIN_CLIENT_SECRET and RESEND_API_KEY secrets.
- Set the plain-text Production variable MONTHLY_REPORTS_ENABLED to `true` before the deployment that enables reporting.
- `/api/health` must report `dashboardVersion: "1.0.0"`, `monthlyReportsReady: true`, and the existing sign-in flags. The extension version remains 0.7.0.
- Validate `/app`, `/monthly-report`, `/monthly-report.pdf`, and the admin-only `/monthly-admin-report`. Do not POST the delivery endpoint just to test deployment: it sends real reports.

## Monthly delivery

- Every first of the month: personal one-page PDF attachments to members who enabled **Email me my monthly usage report**, and an anonymous aggregate PDF to REPORT_TO (default report@gershonconsulting.com).
- Reports cover the previous complete UTC calendar month. Stored historical balances are used; current-month credits never fill a prior month's gaps.
- GitHub Actions runs at 13:05 UTC (09:05 America/La_Paz) on the 1st. A Codex monthly trigger may run the same sender at 09:00. Durable delivery records and provider idempotency keys prevent duplicate messages across triggers.
- `node tools/send-monthly-reports.mjs` calls the fixed endpoint sequentially until all bounded batches and the admin PDF finish. It can be rerun after a transient failure. It never supplies recipients or message contents.
- Normal delivery is the 1st. The endpoint allows retries through the 7th. An uncertain delivery older than 23 hours requires review against Resend delivery logs rather than blind retry.
- Provider API failures make the scheduler fail visibly. A completed month returns `already_completed` without sending again.

## Privacy and data

- Personal report and PDF links require sign-in and always use the current member's identity. Admin summaries require an admin session and contain no individual names, email addresses, or private credit balances.
- Personal monthly email is opt-in and can be disabled in Settings. The separate admin summary remains anonymous.
- Storage: `evalhist:<id>` holds up to 400 daily evaluation snapshots; `monthhist:<id>:<YYYY-MM>` preserves a month's first and latest 100 syncs plus a save count; `monthly:<id>:<YYYY-MM>` freezes the recipient, report, attached PDF and delivery status. All use the existing 24-month expiry and are removed by Delete my data.
- Anonymous dispatch/admin summaries use `monthly-dispatch:<month>` and `monthly-admin:<month>`.
- The PDF is one A4 page with vector text and standard PDF fonts. Names outside those fonts' alphabet use the verified account email as the report identifier; the web report preserves the full name.

## Verification

113 automated tests pass. Both sample PDFs have one A4 page and were rendered and visually inspected. Desktop/narrow dashboard interactions, credit figure editing, three-color heatmap, report member isolation and duplicate-send protection have been checked.

## Rollback

Use the previous successful Production deployment in Cloudflare Pages. Set MONTHLY_REPORTS_ENABLED to `false` to suspend deliveries without changing user email preferences or deleting their reports. Never delete delivery records to force a resend without checking the provider log.
