# Director and staff guide

## Director

1. Create a separate employee account with a temporary password. Choose Director, Front desk, Cook, or Housekeeping. The employee changes this password at first sign-in.
2. Use Employees to reset an account or deactivate it. Both revoke existing sessions. An open drawer shift must be closed before its employee can be deactivated or moved to a different role.
3. Verify the physical labels and nightly USD amounts in Room inventory. Private room rates are indexed by guest count. Dorm capacity is the number of active bed labels. A maintenance block is independent of cleaning and occupancy.
4. Configure a direct-booking discount only after confirming the latest eligible time, categories, channel, night count and maximum. The late-night rule is disabled at install.
5. Add a statutory levy rule only after verifying the property's rate, eligibility, exemptions and effective dates. Each version stores its reference. Staff manually choose applicable guests and record a separate assessment, funds collected, and remittance evidence. The manual city charge on the booking remains separate. Assessments are evidence records and do not post a cash movement.
6. Review discrepancies in Shifts, export visible entries in Finance, and reverse a mistaken transaction with a reason. A reversal posts to the current shift while the original remains in its historical shift.

## Front desk

1. Open the available drawer shift. Verify your name and enter counted opening cash. Review the previous handover and open balances in the dashboard.
2. Find a reservation by name, room, reference or external ID. Create a direct booking from the dashboard or calendar. Choose the physical room or specific dorm bed, dates, party, guest and breakfast entitlement for each person. Check the USD tariff and the UZS conversion rate before saving.
3. From the reservation, review the guest, room and balance before check-in. An occupied, blocked, dirty, or inspection-pending unit cannot be checked in. Use the Registration tab to record proof from the official workflow if applicable.
4. Record each payment against its accommodation, city charge or other charge balance. Record the actual channel and currency. ETG partner payment evidence requires a reference and notes, and never adds to drawer cash.
5. Check out the guest. Acknowledge any remaining debt and leave a follow-up note as needed. Checkout creates or resets the cleaning task for the affected room or bed.
6. In Shifts, review expected drawer cash, expenses, refunds and recorded card amounts. Enter your actual cash count. Explain any discrepancy and record handover items before closing.

## Housekeeping

Open the dashboard, start an assigned or unassigned task, complete the checklist, and request inspection. Report a problem when needed. Optional JPEG and PNG attachments up to 1 MB are available to authorized users. The director or an authorized administrator releases the task after inspection. Maintenance blocks stay in effect.

## Kitchen

Breakfast Today reflects current checked-in guests and per-person breakfast eligibility. Review dietary requests, adults and children, early departures, and tomorrow’s forecast. Update service status and notes. The view refreshes periodically when open.

## Director analytics and guest communication

Import review records individually or in CSV with these columns.

```csv
source,externalId,displayName,reviewDate,rating,language,body
```

Use a 0–10 rating, `YYYY-MM-DD` date and language `ru`, `en` or `uz`. Choose a date range for the weekly report. Theme counts use phrases in actual review text. Recommendations require at least three reviews in the period and at least two lower-rated reviews mentioning the issue. The assistant answers a fixed set of role-aware operational questions using live records.

Message templates populate verified booking fields and open as drafts. Approved drafts and review replies can be copied to an authorized external channel. The app keeps an audit record of approval and does not represent an approved draft as externally delivered.
