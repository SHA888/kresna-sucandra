# Analytics activation

Merging to `main` deploys the site, so **merging the analytics change activates it for visitors who allow it**. It needs independent review and explicit owner authorization first.

This is a working record, not legal advice or a statement of compliance.

## Open before activation

| Item | What is known | What is missing |
|---|---|---|
| **Overseas transfer** | Allowing analytics sends personal data from Indonesia to the EU. Law 27/2022 art. 56 requires equivalent protection in the destination, or adequate and binding safeguards, or failing both, consent. Government Regulation 33/2026, in force about 16 January 2027, repeats this in art. 165. Art. 173(2) limits consent-based transfers to cases that are, among other conditions, not repeated and limited in number. | A documented decision, by someone qualified, on whether EU protection is equivalent or the DPA is an adequate binding safeguard, plus the assessment in arts. 161 and 162. The opt-in alone should not be relied on. |
| **Processor agreement (DPA)** | Metricool's terms (§16.2, updated 3 November 2026) say the DPA is part of the contract and prevails over §16.2. A copy or signed copy is available on request and needs the account holder's name, tax details and signatory. | The DPA has not been requested, read or signed for this account. |
| **Proof of consent** | Regulation 33/2026 art. 36 requires the controller to show evidence of consent. The site keeps no record of an Allow, by design. | A decision on whether the described mechanism is enough evidence. A central record would mean collecting more data. |
| **Children** | Art. 38 requires steps to identify children and parental consent. The site does not ask ages and is not aimed at children. | An owner decision on whether that is proportionate. |
| **Policy text** | `/privacy/` describes this behaviour in both languages. | Owner approval of the new analytics sections. The Indonesian text is not a professional legal translation. |

## Vendor script

`be.js` was read on 31 December 2026: 379 bytes, SHA-256 `b4e62a8daa779d16b2c25d343db85f6501e334632b0eeafd7d9f5bc5b8f96367`, unchanged from 30 December.

- It does nothing until called. Each call requests one image, `c3po.jpg`, with the hash, full page address, window size and referrer if there is one.
- It uses no cookies or storage. Whether the image response sets a cookie was not tested, because no real request was made.
- It is unversioned, so Metricool can change it at any time. It is served without CORS headers, so browsers cannot check it against an integrity hash.
- Recheck it before activation and periodically: `curl -s https://tracker.metricool.com/resources/be.js | sha256sum`

## Behaviour and limits

- **Consent** lives only in the memory of the open homepage. It is never stored, so it cannot be stale, and it ends when the visitor leaves the page. The visitor is asked again on each homepage load until they decline.
- **Decline** stores only its time, for 180 days. If the browser refuses to save it, the decline still applies to the open page and the visitor is told they may be asked again.
- **Withdrawal in other tabs** is best effort. It reaches homepage tabs open in the same browser and profile that support `BroadcastChannel`. It does not reach other browsers, devices, private windows or suspended tabs, and a page view can still leave another tab in the moment before the message arrives.
- **Already sent** data cannot be recalled. If the script was requested before withdrawal, the browser may still download and run it, but it is not called.
- **Addresses:** nothing is sent for a query string, an unknown fragment, or a referrer that is more than a site address, except this site's own `/privacy/`. A site's name can itself be revealing and is still sent.
- **Undercounting** is expected: visitors who decline, ignore the notice, block the script, or arrive through links with `fbclid` or `utm_*` are not counted.

## After an authorized deployment

1. In a private window without a blocker, open `https://kresnasucandra.com/` with the Network panel filtered to `metricool`. Expect the notice and no requests.
2. Select **Decline** and reload. Expect no notice and no requests.
3. Open **Analytics preferences** and select **Allow analytics**. Expect one `be.js` and one `c3po.jpg` request with the hash `c1572c3c6fb09b7d4c940ab507448e5`. Check that no cookie is set.
4. Reload. Expect the notice again and no requests.
5. Open `/?utm_source=test` and `/privacy/`. Expect no notice and no requests.
6. Confirm the visit from step 3 in Metricool under Kresna Sucandra (9440680).

## Rollback

Revert the merge commit on `main` and let the deployment finish. That removes the tracker and restores the policy saying analytics is not enabled. Pages already open keep the old code until reloaded. Metricool keeps data already sent; its terms cover deletion when the service ends (§16.2.10).
