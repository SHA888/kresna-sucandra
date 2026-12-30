# Dormant analytics

Website analytics is **not enabled** (KRS-DEC-066). Nothing here is imported by the site or copied into `dist/`, and there is no setting that turns it on. `tests/site.mjs` fails if vendor code reaches the build.

These files keep the reviewed opt-in Metricool implementation, with the P4D-REV-003 withdrawal fix, for a possible later decision. `tests/dormant-analytics.mjs` checks them against a mocked page.

| File | Purpose |
|---|---|
| `analytics.js` | Consent, storage and loader logic |
| `notice.html` | Notice and styles, placed after the skip link |
| `footer.html` | Preferences button and status, placed at the end of `.footer-in` |

## Before activation

Activation needs a separate code change, independent review and explicit owner authorization. Settle these first:

1. **Overseas transfer.** Establish and document the basis under Law 27/2022 art. 56 and Government Regulation 33/2026 arts. 161, 162, 165 and 173. Consent covers transfers only in narrow, non-repeated cases, so the opt-in alone should not be relied on.
2. **Processor agreement.** Obtain and review Metricool's DPA and sub-processor list.
3. **Proof of consent.** The choice exists only in the visitor's browser. Decide whether that meets art. 36.
4. **Children.** Assess art. 38; the site does not ask visitors' ages.
5. **Address minimisation.** Metricool always sends the full page URL and referrer. Visits with a query string or unknown fragment are skipped, but a referrer path without a query can still be sent.
6. **Policy.** Describe the analytics in both languages of `/privacy/` before enabling it. The earlier wording is in commit `806bb38`.
7. **Vendor script.** Recheck `be.js`; it is unversioned and was last read on 30 December 2026.

## Known limit

If the browser refuses to save a withdrawal, it applies to the current page only and the visitor is told how to clear the old choice. Later pages stay off while storage remains unwritable, but an old "allow" counts again if storage recovers. Another tab that is already loading the script cannot see an unsaved withdrawal.
