# Testing report

Last run: 27 December 2026, after all 20 steps. Command: `pnpm check` (about 2 minutes).

| Check | Result |
|---|---|
| Lint and format | Pass |
| Types: shared, API, mobile, administration | Pass |
| Shared package | 85 tests pass |
| API, on a temporary MongoDB replica set | 513 tests pass |
| Mobile app | 58 tests pass |
| Administration website | 11 tests pass |
| **Total** | **667 pass, 0 fail** |

## Acceptance criteria

| Criterion | Result |
|---|---|
| AC-01 Two suppliers in one checkout, tracked separately | Pass: automated, and by hand in the browser |
| AC-02 No overselling | Pass |
| AC-03 A stale price cannot be ordered | Pass |
| AC-04 Unapproved suppliers are invisible | Pass |
| AC-05 No cash above the limit | Pass |
| AC-06 Driver finishes without a connection | Pass in the automated tests; not yet on a real phone |
| AC-07 Amharic without cut-off text | Pass at phone size in the browser for all main screens. The inner forms of an order were not opened one by one, and no real phone was used |
| AC-08 All **M** requirements pass | **Open**: messages by a real SMS provider and the test on a real phone are missing |
| AC-09 Lawyer review | **Open**: project owner |

## What the tests prove

| Area | Requirement | Proof |
|---|---|---|
| Money | BR rounding rules | Exact totals where ordinary multiplication is one santim wrong |
| Calendar | LOC-05 | Agrees with the built-in calendar on every day from 1990 to 2060 |
| SMS codes | FR-AUTH-03 | 20 guesses sent together: only 5 are compared. A code sent three times at once logs in once |
| Sessions | FR-AUTH-04 | An old refresh token ends the session. A reply lost on a weak network does not |
| Staff login | FR-AUTH-05 | Needs password and authenticator code; each code works once; an SMS code cannot replace it |
| Roles | SEC-01 | Every role tried against every role's endpoint. Every private endpoint refuses visitors |
| Logs | NFR-11 | Codes, tokens and phone numbers do not appear |
| API design | API-01 | Every answer in the API tests is compared with `openapi.yaml` |
| Database | DB rules | Invalid records are refused by MongoDB itself; failed transactions leave nothing behind |
| Supplier approval | **TST-12**, VER-01 to 05 | Every step tried in every status. Customers see a supplier only while it is approved and its licence is valid. Two administrators deciding together: one decision counts |
| Review lock | VER-02 | Ten rounds of moving a branch while a review starts: the reviewer always sees the final location |
| Licence expiry | BR-TRU-02 | Reminders 30, 14 and 3 days before, once each; hidden from the first day after expiry, even before the job runs |
| Record ownership | SEC-01 | Another supplier's documents, branches, vehicles, members and invitations answer "not found" and stay unchanged |
| Documents | SEC-05 | Links end after 5 minutes. Wrong type, wrong size, a web page disguised as a photo, and other people's or used files are refused |
| TIN | FR-SUP-01 | Two businesses sending the same TIN at once: one gets through |
| Staff | FR-SUP-06 | Staff see only their branches; removal works at once; at most 20 invitations a day |
| Messages | FR-NOT-02 | Two workers send each message once; failures are repeated, five times at most |
| Last units | **TST-01**, BR-INV-01, 02 | 50 buyers at once for the last 10 units: exactly 10 succeed. An order with several items gets all or nothing |
| Stock release | BR-INV-03, 04 | Ten releases at once count once. A release and a dispatch at the same moment: one of them counts, in ten rounds |
| Returns | BR-INV-05 | Never more than was sent; the same order can be sent again |
| Stock changes | BR-INV-06, INV-04, 05 | Who, what and why are kept. The same request five times at once counts once. Never below what is reserved. After every stock test the counts agree with the history |
| Price confirmation | FR-CAT-06 to 08 | A price is orderable until its last second and refused after it, until confirmed. Each category has its own limit. Every price is kept with who set it |
| Offers | FR-CAT-03, 04 | Wrong factor, weight, unit, VAT or licence is refused. Other shops, and staff of other branches, get "not found" |
| Catalogue | FR-CAT-01, 02 | Same item in another spelling is refused, also when sent twice at once. Amharic letter variants find the same item |
| App: prices and stock | FR-CAT-03 to 06, INV-04 | Selling an item, new price, confirming all, staff without access to the business record, suggestions, stock change repeated after a lost connection |
| App: supplier | FR-SUP-01 to 06 | Ethiopian date, missing items, photo upload, branch with fees, invitations, payment accounts |
| App login | FR-AUTH-01, 02 | Registration, wrong number, wrong code, no connection |
| Placing orders | **TST-02, 03, 04, 09** | A repeated checkout makes one order; one supplier can reject while the others continue; a changed price is asked about |
| Payment | **TST-05**, FR-PAY-01 to 06 | Cash limit over a day; a reference is used once; refunds never exceed what was paid |
| Status changes | **TST-08** | Allowed and forbidden changes |
| Delivery | **TST-10** | A delivery finished without a connection is kept on the phone and sent once later |
| Backup | NFR-07 | The database is deleted and restored: every record is identical, down to the number types. A damaged file and a filled database are refused |
| Settings | SEC-03 | Production refuses the demonstration mode and addresses without https |
| Administration | FR-ADM, FR-ORD-08 | Login, checks before approval, payment in doubt, partial refund, reports, dashboard figures, order by phone |

## Checked by hand

- **Browser at phone size, with the real local API:** Amharic onboarding, registration with a code, switching to English, logging out of all devices.
- **Supplier flow in the browser, with the real API, database and worker:** registration, two documents, branch, submission, review and approval by an administrator, suspension with reason, restoration, vehicle, invitation, Amharic. SMS arrived in the local message file.
- **Prices and stock in the browser, with the real local API:** search by another name, new offer, stock taken away, refusal of too much, low stock and expired price on the Today tab, confirming all, a suggestion, Amharic.
- **Android bundle:** `expo export --platform android` succeeds.
- **Administrator command:** creates one account and refuses a second with the same number.
- **Whole purchase in the browser:** two shops in one order, also in Amharic on a slow 3G connection (TST-11). The English purchase was only done on a fast connection.
- **Driver in the browser:** loading, leaving, arriving, customer's code, payment.
- **Administration with the real server:** all 15 pages, an order by phone, a refund.
- **Clean installation:** a copy with only the files that Git would hold was installed, built and started with the settings of the online server. The demonstration data, logins, pages and documents worked.
- **Load on this computer:** 500 searches, 20 at a time: none failed, half took under 143 ms, and the server used 162 MB of memory. The free server is much slower than this computer, so expect longer times there.
- **Backup of the demonstration:** saved, restored into a new database, and the server started with it.

## Not tested yet

- A real Android phone or iPhone. Secure storage on a device has only been tested with a stand-in.
- Real SMS delivery. No provider has been chosen.
- Push messages on a real phone, and Google Maps with a real key.
- The online server and the installed Android app. Both need the owner's accounts.
- Camera, photo library and location on a real phone. They have only been tested with stand-ins and in the browser.
- File storage at a hosting provider. No provider has been chosen.


## Faults found by testing in steps 6 and 7

| Fault | Found by | Fixed |
|---|---|---|
| Conflicting changes answered "something went wrong", because the database library could not repeat a transaction | Race tests | Yes, with its own test |
| After registering, the app showed "Your account cannot do this" | Browser run; app tests now check roles as the server does | Yes |
| The invitation form refused numbers starting with 09 | App test | Yes |

## Faults found by testing in steps 8 and 9

| Fault | Found by | Fixed |
|---|---|---|
| "20x20x40" and "20 x 20 x 40" counted as different items | Shared test | Yes |
| Stock could be counted as 2.5 bars | Browser run | Yes, in the server and the app |
| Prices confirmed together could end one thousandth of a second apart | API test | Yes |
| A price expiring between two requests could appear twice on the Today tab | App test | Yes |
| The Today tab said "Your prices are confirmed" to a shop without any prices | Browser run | Yes |


## Faults found by testing in steps 10 to 20

| Fault | Found by | Fixed |
|---|---|---|
| Logging out of the app also ended the administrator's session in the same browser | Browser run | Yes, with its own test |
| An order by phone was refused for goods sold in several units | Browser run | Yes, with its own test |
| Tab names of the app were cut off at the bottom | Browser run | Yes |
| The first visit on slow 3G showed an empty page for 15 seconds | Slow network run | Partly: it now shows "Opening…", but the wait remains in the browser |
