# External service support

Credentials go in deployment secrets or a locally protected environment file. The UI shows service status, timestamps, failures and records processed. Demo mode ignores all private provider credentials.

| Service | Implemented | Requires follow-through |
| --- | --- | --- |
| Central Bank of Uzbekistan | Live public JSON feed, normalization per quoted nominal, historic rate cache, scheduled refresh, retry, stale status, and separate rate snapshots on bookings and ledger records | Monitor rate freshness in deployment |
| CoinGecko | Public USDT/USD quote with a timestamp and cached refresh for the dashboard calculator | If the feed is unavailable, enter a quote in the calculator |
| Bnovo PMS | Documented JWT sign-in and paginated read-only booking retrieval, deduplicated staging, safe metadata, manual mapping into physical rooms/beds, conflict checks and linked external IDs | Owner-enabled credentials and verified real Topchan reconciliation. Provider changes remain staged for staff review. Outbound PMS updates and complete automatic inventory mapping are pending |
| Booking.com | Read-only Connectivity review adapter with token exchange and deduplication, manual external references, previewable message templates and approval workflow | Approved Connectivity access and a live connection test. Messaging, review publication and direct reservation synchronization are pending |
| Yandex Mail | Opt-in IMAP over TLS, read-only mailbox search by linked ETG ID, sender comparison, candidate evidence and provider job status | App-specific password, IMAP access, validated sender addresses, and live account test. Automated parsing of payment amount and refund/cancellation semantics is pending |
| Emerging Travel Group | Manual verification with evidence reference and notes, partner-only accommodation allocations and separate city charge | Verify each candidate’s content and amounts in the authorized source before posting a partner payment |
| E-Mehmon | Manual registration status and evidence with official reference and timestamp, separate local levy records | Authorized registration in the external system. Official API and automated legal rules remain pending |
| OpenAI | Opt-in review reply generation through Responses API. The user reviews the draft and explicitly approves it in TOPCHAN OS | Provider credential, model, and approval for processing review content. Live model response and external publication have not been verified |

The CBU and CoinGecko feeds were checked against their public endpoints. Credentialed adapters and restricted data paths are covered with test responses.

## Provider references

- [Central Bank structured exchange-rates documentation](https://www.cbu.uz/en/arkhiv-kursov-valyut/veb-masteram/)
- [CoinGecko price endpoint](https://docs.coingecko.com/reference/simple-price)
- [Bnovo Open API documentation](https://api.pms.bnovo.ru/swagger)
- [Booking.com Connectivity API](https://developers.booking.com/connectivity/docs)
- [Yandex Mail IMAP configuration](https://www.yandex.com/support/yandex-360/customers/mail/en/mail-clients/others)
- [OpenAI Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)

## Remaining scope before a full property rollout

Provider activation with approved credentials, automatic outbound delivery, automated E-Mehmon registration, and a full real-data migration are pending. Reports support scoped CSV and browser printing. Native XLSX and server-rendered PDF exports, full payroll and invoice workflows, and production monitoring/backup provisioning are outside the current running build. Initial tax, discounts, currency policy and property identity require director review.
