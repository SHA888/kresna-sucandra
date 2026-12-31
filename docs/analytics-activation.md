# Analytics activation

Merging to `main` deploys the site, so **merging the analytics change activates it for visitors who allow it**. It needs independent review and explicit owner authorization first.

This is a working record, not legal advice or a statement of compliance.

## Open before activation

| Item | What is known | What is missing |
|---|---|---|
| **Overseas transfer** | Allowing analytics sends personal data from Indonesia to the EU. Law 27/2022 art. 56 requires equivalent protection in the destination, or adequate and binding safeguards, or failing both, consent. Government Regulation 33/2026 (published nonofficial copy; effective date around mid-January 2027, confirm official text/date) repeats this in art. 165. Art. 173(2) limits consent-based transfers to cases that are, among other conditions, not repeated and limited in number. | A documented decision, by someone qualified, on whether EU protection is equivalent or the DPA is an adequate binding safeguard, plus the assessment in arts. 161 and 162. The opt-in alone should not be relied on. |
| **Processor agreement (DPA)** | Assessed from public sources only, by owner decision. Metricool's [terms](https://metricool.com/legal-terms/) §16.2 (updated 3 November 2026) cover instructions, security, sub-processors, transfers, deletion and audits. §16.2.11 makes the DPA part of the contract, and the DPA prevails if they differ. Its [help page](https://help.metricool.com/data-processing-agreement-dpa-8vc0d) explains how to request a copy. | The DPA text itself has not been read or requested, so any difference from §16.2 is unknown. These are EU terms, not an established Indonesian transfer mechanism. |
| **Proof of consent** | [Law 27/2022 arts. 22 and 24](https://jdih.komdigi.go.id/produk_hukum/view/id/832/t/undangundang%20nomor%2027%20tahun%202022) already require recorded or written consent and evidence; Regulation 33/2026 art. 36 repeats the latter. The visitor's browser keeps a receipt with the decision, time and notice version, and analytics stays off if it cannot be saved. | The receipt is held by the visitor. The controller cannot see or verify it, and it is not an audit log. Whether that is enough evidence is not confirmed. |
| **Children** | Law 27/2022 art. 25 already requires parental or guardian consent for children's data; Regulation 33/2026 art. 38 adds identification and verification. Allowing analytics includes stating that the visitor is 18 or older, and others are asked to decline. | This is self-declared. It is not age verification or guardian consent, and a child could still select it. |
| **Policy text** | `/privacy/` describes this behaviour in both languages. | Owner approval of the new analytics sections. The Indonesian text is not a professional legal translation. |

## Vendor script

`be.js` was read on 31 December 2026: 379 bytes, SHA-256 `b4e62a8daa779d16b2c25d343db85f6501e334632b0eeafd7d9f5bc5b8f96367`, unchanged from 30 December.

- It does nothing until called. Each call requests one image, `c3po.jpg`, with the hash, full page address, window size and referrer if there is one.
- It uses no cookies or storage. Whether the image response sets a cookie was not tested, because no real request was made.
- It is unversioned, so Metricool can change it at any time. It is served without CORS headers, so browsers cannot check it against an integrity hash.
- Recheck it before activation and periodically: `curl -s https://tracker.metricool.com/resources/be.js | sha256sum`

## Behaviour and limits

- **Permission** lives only in the memory of the open homepage and ends when the visitor leaves it. The visitor is asked again on each homepage load until they decline.
- **The receipt** (`krs-analytics-choice`) holds the last decision, its time and the notice version, for up to 180 days. It never turns analytics on; a saved decline only stops the notice appearing. Each save is read back before it counts. If saving fails, analytics stays off, and the visitor is told. An expired receipt is deleted on the next homepage visit.
- **Notice version:** raise `NOTICE` in `AnalyticsPreferences.astro` whenever the notice text changes.
- **Withdrawal in other tabs** is best effort. It reaches homepage tabs open in the same browser and profile that support `BroadcastChannel`. It does not reach other browsers, devices, private windows or suspended tabs, and a page view can still leave another tab in the moment before the message arrives.
- **Already sent** data cannot be recalled. If the script was requested before withdrawal, the browser may still download and run it, but it is not called.
- **Addresses:** nothing is sent for a query string, an unknown fragment, or a referrer that is more than a site address, except this site's own `/privacy/`. A site's name can itself be revealing and is still sent.
- **Undercounting** is expected: visitors who decline, ignore the notice, block the script, or arrive through links with `fbclid` or `utm_*` are not counted.

## After an authorized deployment

1. In a private window without a blocker, open `https://kresnasucandra.com/` with the Network panel filtered to `metricool`. Expect the notice and no requests.
2. Select **Decline** and reload. Expect no notice and no requests.
3. Open **Analytics preferences** and select **I'm 18+, allow**. Expect one `be.js` and one `c3po.jpg` request with the hash `c1572c3c6fb09b7d4c940ab507448e5`. Check that no cookie is set.
4. Reload. Expect the notice again and no requests.
5. Open `/?utm_source=test` and `/privacy/`. Expect no notice and no requests.
6. Confirm the visit from step 3 in Metricool under Kresna Sucandra (9440680).

## Rollback

Revert the merge commit on `main` and let the deployment finish. That removes the tracker and restores the policy saying analytics is not enabled. Pages already open keep the old code until reloaded. Metricool keeps data already sent; its terms cover deletion when the service ends (§16.2.10).
