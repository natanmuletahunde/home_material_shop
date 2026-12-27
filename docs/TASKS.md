# Development task list

**All 20 steps are built.** Still open, because they need things only the project owner can provide:

- Steps 2 and 6: a test on a real phone.
- Step 16: Google Maps is connected and tested with a stand-in, but has not run with a real key.
- Step 17: push and SMS have only run with stand-ins.
- Step 20: backup and restore are proven on this computer. The online server needs the owner's accounts.

| Step | Task | Requirements | Done when |
|---|---|---|---|
| 1 | Project structure, shared package, test and lint setup | API-01, 02, NFR-08 | Tests run with one command; money, unit, phone and calendar functions pass |
| 2 | Mobile app base: navigation, languages, theme, API client | LOC-01, NFR-02, 04 | App opens in both languages on a real phone |
| 3 | Backend base: configuration, errors, logs, validation | SEC-03, 04, NFR-11 | Server refuses to start without its secrets |
| 4 | MongoDB with replica set, indexes, migrations, test data | DB-01 to 20 | Transactions work in tests |
| 5 | Login by SMS code, sessions, roles, admin login | FR-AUTH-01 to 07, SEC-01, 02, 07 | Permission test covers every endpoint so far |
| 6 | Supplier registration, documents, branches, staff | FR-SUP-01 to 04, 06, SEC-05 | A supplier can submit from a phone |
| 7 | Supplier approval, suspension, audit log | FR-ADM-01, 05, FR-SUP-05, VER-01 to 06 | TST-12 passes |
| 8 | Categories, products, offers, price confirmation | FR-CAT-01 to 08 | Expired prices cannot be ordered |
| 9 | Inventory and history | INV-01 to 05, BR-INV-01 to 06 | TST-01 passes |
| 10 | Browsing, search, comparison | FR-DIS-01 to 03, 05 | Amharic spelling variants find the same items |
| 11 | Cart and checkout quote | FR-ORD-01 to 03 | TST-04 and 09 pass |
| 12 | Placing multi-supplier orders | FR-ORD-04, 05 | TST-02 and 03 pass |
| 13 | Order handling, deadlines, revisions, cancellation | FR-ORD-06, 07, 09, OL-01 to 05 | TST-08 passes |
| 14 | Payment on delivery, cash limit, refunds | FR-PAY-01 to 04, 06 | TST-05 passes |
| 15 | Delivery, offline updates, proof | FR-DEL-01 to 07 | TST-10 passes |
| 16 | Maps, distance, truck hours | FR-DIS-04, MAP-01 to 08 | Works when Google is unavailable |
| 17 | Push, SMS and scheduled jobs | FR-NOT-01, 02 | No message lost when the worker restarts |
| 18 | Admin website, complaints, reviews, reports, assisted orders | FR-ADM-02 to 04, 06, 07, FR-CMP-01, 02, FR-REV-01, FR-SUP-07, FR-ORD-08 | Every page in the screen list works |
| 19 | Complete testing, slow network, security review | TST-01 to 12, AC-01 to 08 | All acceptance criteria met |
| 20 | Deployment guide, backup and restore test | NFR-07, 12 | Restore proven on staging |

**Payments with TST-06** (repeated provider messages) belong to the later online-payment release. The rule that a payment reference is used only once is tested in step 14.

## Work outside the code

| Task | Owner | Needed before |
|---|---|---|
| Lawyer review of tax, e-commerce, data and cement rules | Project owner | Step 14, and any real user data |
| Supplier, customer and driver interviews | Project owner | Pilot (units, categories, search words). Steps 8 and 9 use test goods |
| Google Cloud project and restricted keys | Project owner | Step 16 |
| SMS provider and sender ID | Project owner | Pilot; tests use a fake sender |
| Current truck hours from the city | Project owner | Pilot |
| Amharic review by a native speaker | Project owner | Step 19 |
| Android phone for testing | Project owner | Step 2 |
