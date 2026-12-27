# Decision register

**All decisions D-01 to D-18 were APPROVED as recommended by the project owner on 26 December 2026.** Later changes must be recorded here with a date and reason. D-04 (hosting), D-10 (reporting times) and D-18 (app name) still need the follow-up described in their rows.

## Decide first: these shape the design

| ID | Question | Options | Recommendation |
|---|---|---|---|
| D-01 | How do we differ from Conmart? | A) Dated, delivered prices from independent suppliers. B) Regional cities first. C) Same features, compete on service | **A**, with a second city soon after the pilot |
| D-02 | Who receives the customer's money? | A) Supplier directly. B) Platform collects, then pays suppliers | **A**. B may need a payment licence and makes us liable for refunds |
| D-03 | What is the cash limit? | A) ETB 50,000 (most sources). B) ETB 30,000 (one source). C) No cash | **B until a lawyer confirms**, then adjust in settings. Bank transfer and telebirr on delivery have no such cap in the app |
| D-04 | Where is data hosted? | A) Ethiopia. B) Abroad with legal safeguards | Develop locally now; **decide after legal advice**, before any real user data |
| D-05 | How long is a price valid? | A) 24 h for cement, steel, sand, aggregate and blocks; 7 days for the rest. B) 24 h for all. C) No limit | **A** |

## Business rules

| ID | Question | Recommendation | Alternative |
|---|---|---|---|
| D-06 | Supplier response time | 30 minutes in opening hours; orders outside hours start at opening | 60 minutes |
| D-07 | Launch area | Addis Ababa and nearby Sheger City | Adama or Hawassa, with less competition seen |
| D-08 | Fees in the pilot | None for 3 months, then commission by category | Small commission from the start |
| D-09 | Customer refuses correct goods after dispatch | Customer owes the delivery fee; repeat cases lose payment on delivery | Supplier absorbs it |
| D-10 | Time to report problems | 48 h for visible shortage or damage, 7 days otherwise | 7 days for all, which a lawyer may require |
| D-11 | Who delivers in release 1? | Supplier's own or hired trucks, or pickup | Partner with a freight platform |
| D-12 | Made-to-order doors and windows | Later, with quotations | Include as "request a quote" |

## Technical

| ID | Question | Recommendation | Alternative |
|---|---|---|---|
| D-13 | Database changes | Add `offers`; keep order items inside supplier orders | Separate `orderItems` as in your brief |
| D-14 | Apps | One Expo app with role-based navigation, plus the admin website | Separate customer and business apps |
| D-15 | Git repository | Create a new repository inside this project folder | Keep using the current one |
| D-16 | Language | TypeScript everywhere | JavaScript |

**About D-15:** Git currently treats your whole user folder, `C:/Users/PC`, as one repository. A careless `git add` there could include private files such as `.ssh`. A separate repository was created in this project folder on 26 December 2026. The outer one was not changed.

## Pilot

| ID | Question | Recommendation |
|---|---|---|
| D-17 | Pilot targets | 20 suppliers, 100 completed orders, then review whether to continue |
| D-18 | App name and brand | Yours to choose; check trademark and domain first |

## Things only you can do

1. Change the Google password that was shared in chat, and turn on 2-step verification.
2. Hire an Ethiopian lawyer for the points in [Stage A, section 7](../research/01-market-research.md#7-legal-and-regulatory-findings).
3. Carry out or arrange the [field interviews](../research/02-competitor-analysis.md#7-field-interview-guide).
4. Create the Google Cloud project and restricted API keys.
5. Register an SMS sender ID with a provider.

## Later approvals

| Date | Approved by | What |
|---|---|---|
| 27 December 2026 | Project owner | Detailed design (Stages D to J), including defaults DD-01 to DD-07 |
