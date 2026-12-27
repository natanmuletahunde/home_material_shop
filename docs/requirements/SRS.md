# Software Requirements Specification

**Product:** Ethiopian home-construction material marketplace (working title)
**Version:** 1.0, 26 December 2026
**Status:** Decisions D-01 to D-18 APPROVED. Implementation starts only after the detailed design is approved.

Priority: **M** = must be in release 1, **S** = should, **L** = later release.
`D-xx` refers to an approved decision in [decisions.md](decisions.md).

## 1. Introduction

This document defines what the system must do and how we will know it works. It is based on the [market research](../research/01-market-research.md) and [competitor analysis](../research/02-competitor-analysis.md).

| Term | Meaning |
|---|---|
| Main order | One customer checkout; may cover several suppliers |
| Supplier order | The part of a main order handled by one supplier branch |
| Available stock | Stock on hand minus reserved stock |
| Snapshot | A copy of price, unit and tax saved on the order, never changed later |
| COD | Payment to the supplier at delivery |
| Quintal | 100 kg |

## 2. Project purpose

Let customers in Ethiopia compare the full delivered price of building materials from verified suppliers, order them, and receive them at home or on site.

## 3. Business objectives

Pilot targets (D-17).

| ID | Objective | Measure |
|---|---|---|
| BO-01 | Prove supplier demand | 20 approved suppliers in the pilot area |
| BO-02 | Keep prices trustworthy | 90% of visible prices confirmed within 24 hours |
| BO-03 | Make orders reliable | 85% of supplier orders accepted; 90% of accepted orders delivered |
| BO-04 | Respond quickly | Median supplier response under 30 minutes in working hours |
| BO-05 | Earn repeat use | 25% of customers order again within 60 days |

## 4. Scope

**Release 1:** customer, supplier, driver and administrator roles; Addis Ababa and nearby Sheger City; cement, steel, sand and aggregate, blocks, roofing, plumbing, electrical and paint; payment on delivery; English and Amharic; Android first, with iOS from the same code.

**Later:** online payment, Afaan Oromo, more cities, quotations for made-to-order goods, contractor accounts, commission billing, promoted listings.

**Out of scope:** holding customer money, credit sales, tax filing for suppliers, equipment rental, building our own navigation.

## 5. Stakeholders

| Stakeholder | Interest |
|---|---|
| Homeowners, foremen, small contractors | Fair price, right quantity, on-time delivery |
| Suppliers | More orders, less wasted time |
| Drivers and truck owners | Clear jobs and prompt payment |
| Platform owner and staff | Trust, growth, legal compliance |
| Regulators (trade, revenue, communications, city transport) | Licensing, tax, data protection, road rules |

## 6. User roles

| ID | Role | Can | Cannot |
|---|---|---|---|
| ROL-01 | Customer | Search, order, pay, track, review, complain | See other customers' data |
| ROL-02 | Supplier owner | Manage business, branches, staff, products, orders, reports | Approve own verification |
| ROL-03 | Supplier staff | Manage stock and orders for assigned branches | Change business documents or staff |
| ROL-04 | Driver | View and update assigned deliveries | See unassigned deliveries or prices not needed for collection |
| ROL-05 | Administrator | Verify suppliers, manage users, orders, complaints, refunds | Edit audit logs |
| ROL-06 | Support agent | Place assisted orders, handle complaints | Approve suppliers or refunds |

ROL-03 and ROL-06 are additions to your brief. Shops usually have staff [assumption], and phone orders need an operator.

## 7. Functional requirements

### Accounts

| ID | Requirement | P |
|---|---|---|
| FR-AUTH-01 | Register and log in with an Ethiopian phone number and SMS code | M |
| FR-AUTH-02 | Accept `09…`, `07…` and `+251…` formats; store as `+251XXXXXXXXX` | M |
| FR-AUTH-03 | Codes expire after 5 minutes, allow 5 attempts, and are rate-limited per phone and address | M |
| FR-AUTH-04 | Use short-lived access tokens and rotating refresh tokens; reuse of an old refresh token ends the session | M |
| FR-AUTH-05 | Administrators must use a second factor | M |
| FR-AUTH-06 | Users can log out of all devices and request account deletion | M |
| FR-AUTH-07 | One account may hold several roles and switch between them | S |

### Suppliers

| ID | Requirement | P |
|---|---|---|
| FR-SUP-01 | Register business name, trade licence, TIN, categories, contact and at least one branch | M |
| FR-SUP-02 | Upload licence and TIN documents to private storage | M |
| FR-SUP-03 | Set each branch location by placing a map pin and typing directions | M |
| FR-SUP-04 | Set opening hours, delivery vehicles, delivery zones and fees per branch | M |
| FR-SUP-05 | Only approved suppliers appear to customers | M |
| FR-SUP-06 | Owners can invite staff and limit them to branches | S |
| FR-SUP-07 | Sales report by period, product and branch | S |

### Catalogue and prices

| ID | Requirement | P |
|---|---|---|
| FR-CAT-01 | Administrators manage categories in every supported language | M |
| FR-CAT-02 | A shared master catalogue defines standard items (for example "Rebar 12 mm Grade 75, 12 m") so offers can be compared | M |
| FR-CAT-03 | Suppliers attach an offer (price, unit, stock) to a master item, or propose a new item for approval | M |
| FR-CAT-04 | Each offer has a selling unit and a conversion to the category's comparison unit | M |
| FR-CAT-05 | Show price including VAT, whether VAT applies, and when the price was last confirmed | M |
| FR-CAT-06 | Suppliers can confirm all unchanged prices with one tap | M |
| FR-CAT-07 | Prices not confirmed within the category's limit are marked stale and cannot be ordered (D-05) | M |
| FR-CAT-08 | Keep the full price history | M |

### Discovery

| ID | Requirement | P |
|---|---|---|
| FR-DIS-01 | Search by name in English or Amharic, tolerating common spelling differences | M |
| FR-DIS-02 | Filter by category, distance, price, availability and rating | M |
| FR-DIS-03 | Compare offers for the same item by **delivered price** to the chosen address | M |
| FR-DIS-04 | Show approved suppliers on a map and as a list | M |
| FR-DIS-05 | Work without location permission by choosing a city and sub-city | M |

### Cart, checkout and orders

| ID | Requirement | P |
|---|---|---|
| FR-ORD-01 | The cart may hold items from several suppliers, grouped by branch | M |
| FR-ORD-02 | The backend recalculates prices, stock, fees and tax at checkout and ignores totals sent by the app | M |
| FR-ORD-03 | If anything changed, show the difference and ask the customer to accept it | M |
| FR-ORD-04 | Checkout creates one main order and one supplier order per branch in a single transaction | M |
| FR-ORD-05 | Repeating the same checkout request never creates a second order | M |
| FR-ORD-06 | Suppliers can accept, reject with a reason, or send one revised quote | M |
| FR-ORD-07 | Customers can cancel according to section 9 | M |
| FR-ORD-08 | Support agents can place an order for a caller, confirmed by SMS code | S |
| FR-ORD-09 | Customers can repeat a past order at current prices | S |

### Payment

| ID | Requirement | P |
|---|---|---|
| FR-PAY-01 | Offer cash, bank transfer or telebirr paid directly to the supplier on delivery | M |
| FR-PAY-02 | Hide the cash option when the legal limit would be exceeded (BR-PAY-02) | M |
| FR-PAY-03 | Record amount, method, reference, who recorded it and when | M |
| FR-PAY-04 | Supplier confirms receipt; a mismatch opens a dispute | M |
| FR-PAY-05 | Online payment through a licensed provider | L |
| FR-PAY-06 | Record refunds with reason, approver and proof | M |

### Delivery

| ID | Requirement | P |
|---|---|---|
| FR-DEL-01 | Supplier assigns its own driver and vehicle, or marks customer pickup | M |
| FR-DEL-02 | Driver sees pickup, drop-off, landmark, phone, instructions and amount to collect | M |
| FR-DEL-03 | Driver updates status, including while offline | M |
| FR-DEL-04 | Proof of delivery is a customer code, or photo plus recipient name if the code fails | M |
| FR-DEL-05 | Record delivered quantity per item, allowing partial delivery | M |
| FR-DEL-06 | Record a failed delivery with a reason and photo | M |
| FR-DEL-07 | "Navigate" opens the Google Maps app | M |
| FR-DEL-08 | Third-party freight partners | L |

### Reviews, complaints and notifications

| ID | Requirement | P |
|---|---|---|
| FR-REV-01 | Only customers with a completed supplier order can review it, once | M |
| FR-CMP-01 | Open a complaint on a supplier order with type, text and photos | M |
| FR-CMP-02 | Track complaints through open, awaiting supplier, under review and resolved | M |
| FR-NOT-01 | Send order updates by push and in-app message | M |
| FR-NOT-02 | Also send SMS for login codes, new supplier orders, acceptance, dispatch and delivery codes | M |

### Administration

| ID | Requirement | P |
|---|---|---|
| FR-ADM-01 | Verify, reject, suspend and restore suppliers | M |
| FR-ADM-02 | Manage users, categories and master catalogue | M |
| FR-ADM-03 | Monitor orders, payments and deliveries, with alerts for late responses | M |
| FR-ADM-04 | Resolve complaints and approve refunds | M |
| FR-ADM-05 | Search the audit log | M |
| FR-ADM-06 | Change business settings (time limits, cash limit, truck hours) without a new release | M |
| FR-ADM-07 | Reports on orders, acceptance, delivery, stale prices and complaints | S |

## 8. Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-01 | 95% of read requests finish within 500 ms on the server, and checkout within 2 s, at 100 concurrent users |
| NFR-02 | Main screens are usable within 5 s on a simulated 3G connection |
| NFR-03 | A search results page downloads under 150 KB, excluding map tiles |
| NFR-04 | Recently viewed items, cart and order list open offline |
| NFR-05 | Supports Android 8 and later on phones with 2 GB of memory, subject to the chosen Expo version |
| NFR-06 | 99.5% monthly availability |
| NFR-07 | Daily backups, restore tested each quarter; at most 24 h of data lost and 4 h to restore |
| NFR-08 | No text is hard-coded; every string is translatable |
| NFR-09 | Text contrast meets WCAG AA; touch targets are at least 44 pt |
| NFR-10 | Backend business logic has at least 80% test coverage |
| NFR-11 | Every request carries an ID that appears in the logs; logs contain no codes, tokens or documents |
| NFR-12 | Hosting can move between providers without code changes (D-04) |

## 9. Business rules

### Prices and money

| ID | Rule |
|---|---|
| BR-PRC-01 | Money is stored as whole santim, never as decimals |
| BR-PRC-02 | Quantities are stored as whole thousandths of a unit, so 2.5 m³ is stored as 2500 |
| BR-PRC-03 | The order keeps a snapshot of item, unit, price, VAT and delivery fee |
| BR-PRC-04 | After an order is placed, a supplier cannot raise its price. It can reject, or send **one** revised quote the customer must accept |
| BR-PRC-05 | The supplier issues the tax receipt. The platform's summary is labelled as not a tax receipt |

### Stock

| ID | Rule |
|---|---|
| BR-INV-01 | Available stock = on hand - reserved, and is never below zero |
| BR-INV-02 | Placing an order reserves stock in the same transaction. If any item is short, nothing is created |
| BR-INV-03 | Rejection, expiry or cancellation before dispatch releases the reservation exactly once |
| BR-INV-04 | Dispatch reduces on-hand and reserved stock together |
| BR-INV-05 | Returned goods re-enter stock only after the supplier confirms their condition |
| BR-INV-06 | Every stock change writes a permanent record with reason, user and order |

### Orders and cancellation

| ID | Rule |
|---|---|
| BR-ORD-01 | A supplier has 30 working minutes to respond; then the order expires (D-06) |
| BR-ORD-02 | One supplier's rejection does not cancel the others. The customer may keep or cancel the rest |
| BR-ORD-03 | Free cancellation until the supplier starts preparing |
| BR-ORD-04 | After preparation starts, cancelling needs the supplier's agreement |
| BR-ORD-05 | After dispatch, refusal counts as a failed delivery; a return fee may apply (D-09) |
| BR-ORD-06 | Main order status is always calculated from its supplier orders |

### Payment

| ID | Rule |
|---|---|
| BR-PAY-01 | Customers pay the supplier directly. The platform holds no money in release 1 (D-02) |
| BR-PAY-02 | Cash is allowed only if the customer's total cash to that supplier that day stays within the configured limit (D-03). An order cannot be split to avoid it |
| BR-PAY-03 | Categories can be set to non-cash only, in case cement must be cashless |
| BR-PAY-04 | Payment is due only for the quantity actually delivered |
| BR-PAY-05 | A provider transaction reference can be used once across the system |
| BR-PAY-06 | Online payment counts only after the backend verifies it with the provider, never on the app's word |
| BR-PAY-07 | Total refunds cannot exceed the amount paid |

### Delivery

| ID | Rule |
|---|---|
| BR-DEL-01 | Fee = base fee for the vehicle class + rate per km × distance + optional unloading fee, all set by the supplier |
| BR-DEL-02 | Vehicle class is chosen from total weight and volume; loads above one vehicle's capacity need several trips |
| BR-DEL-03 | Delivery windows respect configurable truck hours by city and vehicle weight |
| BR-DEL-04 | If distance cannot be calculated, use straight-line distance × a set factor and label the fee an estimate for the supplier to confirm |

### Trust

| ID | Rule |
|---|---|
| BR-TRU-01 | Suspension hides a supplier and blocks new orders. Open orders are reviewed by an administrator one by one |
| BR-TRU-02 | An expired licence triggers reminders, then automatic suspension |
| BR-TRU-03 | Disputes can be opened up to 7 days after delivery, or 48 hours for visible shortage or damage (D-10) |
| BR-TRU-04 | Suppliers may answer a review but not remove it |

## 10. User workflows

| ID | Workflow | Main path |
|---|---|---|
| WF-01 | Buy | Set address → search → compare delivered prices → cart → checkout → supplier confirms → delivery → check quantity → pay → give code → review |
| WF-02 | Join as supplier | Register → documents → branch pin → admin review → agreement → add offers → live |
| WF-03 | Daily price update | SMS reminder → open app → "Confirm all" or edit changes |
| WF-04 | Fulfil | Alert → accept → prepare → assign driver → dispatch → payment confirmed → complete |
| WF-05 | Deliver | View job → load → navigate → unload → count with customer → record payment → proof |
| WF-06 | Complaint | Customer reports → supplier answers in 24 h → admin decides → refund or close |

## 11. Order lifecycle

```mermaid
stateDiagram-v2
    [*] --> PENDING_SUPPLIER
    PENDING_SUPPLIER --> ACCEPTED: supplier accepts
    PENDING_SUPPLIER --> REVISED: supplier sends revised quote
    REVISED --> ACCEPTED: customer accepts
    REVISED --> CANCELLED: customer declines
    REVISED --> EXPIRED: no answer
    PENDING_SUPPLIER --> REJECTED
    PENDING_SUPPLIER --> EXPIRED: time limit
    PENDING_SUPPLIER --> CANCELLED: customer
    ACCEPTED --> CANCELLED: customer
    ACCEPTED --> PREPARING
    PREPARING --> CANCELLED: supplier agrees
    PREPARING --> READY
    READY --> CANCELLED: supplier agrees
    READY --> IN_DELIVERY
    READY --> DELIVERED: customer pickup
    IN_DELIVERY --> DELIVERED
    IN_DELIVERY --> DELIVERY_FAILED
    DELIVERY_FAILED --> READY: try again
    DELIVERY_FAILED --> CANCELLED: returned
    DELIVERED --> COMPLETED: payment confirmed
```

| ID | Rule |
|---|---|
| OL-01 | Only the transitions shown are allowed; the backend rejects any other |
| OL-02 | Each transition stores the time, user and reason |
| OL-03 | A dispute is a separate flag, so it does not overwrite the order's status |
| OL-04 | Main order shows: awaiting confirmation, in progress, partly delivered, completed or cancelled |
| OL-05 | A delivery retry reserves the returned stock again before the order goes back to READY |

## 12. Payment lifecycle

| ID | Flow | States |
|---|---|---|
| PL-01 | Paid on delivery | DUE → RECORDED (driver or customer) → CONFIRMED (supplier), or DISPUTED |
| PL-02 | Online (later) | CREATED → PENDING → VERIFIED or FAILED or EXPIRED |
| PL-03 | Refund | REQUESTED → APPROVED or DECLINED → PAID → CONFIRMED by customer |

- **PL-04:** each provider message is stored under a unique event ID; repeats are acknowledged and ignored.
- **PL-05:** a scheduled job checks payments that stay PENDING with the provider.

## 13. Inventory management

| ID | Requirement |
|---|---|
| INV-01 | Stock is tracked per offer and branch |
| INV-02 | A supplier may choose "confirm on order" instead of counting stock; the order then relies on acceptance |
| INV-03 | Reservation is one conditional update that succeeds only if enough stock is available |
| INV-04 | A low-stock alert level can be set per offer |
| INV-05 | A nightly check compares stock with its history and reports differences without changing them |

INV-02 exists because I found no evidence that shops keep accurate digital stock records.

## 14. Supplier verification

| ID | Requirement |
|---|---|
| VER-01 | Status moves DRAFT → SUBMITTED → UNDER_REVIEW → APPROVED, REJECTED or CHANGES_NEEDED; an approved supplier can become SUSPENDED |
| VER-02 | Reviewer checks trade licence, TIN, licence category, phone and location |
| VER-03 | Cement sellers must show a licence that covers cement trade |
| VER-04 | Location is confirmed by a visit or dated photos taken at the shop |
| VER-05 | Every decision records reviewer, evidence and reason |
| VER-06 | Discovered businesses from research are never shown in the app |

## 15. Delivery management

| ID | Requirement |
|---|---|
| DLV-01 | Status: ASSIGNED → LOADED → ON_THE_WAY → ARRIVED → DELIVERED or FAILED |
| DLV-02 | Vehicle record holds class, plate, capacity in kg and m³ |
| DLV-03 | Address records truck access: road type, widest vehicle that can enter, unloading help |
| DLV-04 | Failure reasons: nobody there, no access, wrong address, customer refused, damaged, vehicle fault |
| DLV-05 | Offline updates keep their original time and are applied once when connected |

## 16. Google Maps integration

| ID | Requirement |
|---|---|
| MAP-01 | Supplier locations come from suppliers, never from Google Places results |
| MAP-02 | If a place ID is kept, it is stored apart from supplier data |
| MAP-03 | No Google names, addresses, ratings or reviews are saved |
| MAP-04 | Google attribution is always visible; no other map provider is used in the apps |
| MAP-05 | The backend calls Routes with a restricted server key; app keys are restricted per platform |
| MAP-06 | Coordinates returned by Google are not kept beyond the permitted period. The fee snapshot stores only our charged distance and amount, subject to terms review |
| MAP-07 | Google routes do not account for local truck hours, so BR-DEL-03 applies separately |
| MAP-08 | Monthly budget alerts and daily request limits are set |

## 17. Ethiopian localisation

| ID | Requirement |
|---|---|
| LOC-01 | English and Amharic in release 1; adding Afaan Oromo needs only translation files |
| LOC-02 | Prices appear as `ETB 1,980.00` or `1,980.00 ብር` |
| LOC-03 | Address fields: region, city, sub-city, woreda, kebele, landmark, directions, phone, pin. Only city, landmark, phone and pin are required |
| LOC-04 | Street name and house number are optional and never block an order |
| LOC-05 | Users can choose the Ethiopian or Gregorian calendar |
| LOC-06 | Delivery times name the part of the day and can show Ethiopian and international clocks, which differ by six hours |
| LOC-07 | Metric units, with quintal, bar and truckload converted |
| LOC-08 | Amharic text is reviewed by a native speaker before release |

## 18. Security requirements

| ID | Requirement |
|---|---|
| SEC-01 | Every endpoint checks both role and ownership of the record |
| SEC-02 | Tokens are kept in secure device storage, never in plain storage |
| SEC-03 | All input is validated on the server; unknown fields are rejected |
| SEC-04 | Secrets live in environment variables and are never committed |
| SEC-05 | Licence documents are private and opened through short-lived links |
| SEC-06 | Traffic uses HTTPS; database and backups are encrypted |
| SEC-07 | Rate limits apply to login, codes, search and checkout |
| SEC-08 | Audit log records approvals, refunds, price overrides, role changes and settings; it cannot be edited through the app |
| SEC-09 | Consent, privacy notice, data export and deletion follow the data protection law |
| SEC-10 | A breach plan supports reporting to the authority within 72 hours |

## 19. Database requirements

MongoDB with Mongoose. **Transactions need a replica set**, including in development.

| ID | Collection | Main links and unique rules |
|---|---|---|
| DB-01 | users | Unique phone |
| DB-02 | supplierProfiles | Owner user; unique TIN |
| DB-03 | supplierLocations | Supplier; geographic index on pin |
| DB-04 | categories | Parent category; unique slug |
| DB-05 | products (master items) | Category; text search |
| DB-06 | offers | Product + location, unique pair; holds price |
| DB-07 | inventory | One per offer |
| DB-08 | inventoryTransactions | Offer and order; unique operation key |
| DB-09 | addresses | User |
| DB-10 | carts | One active cart per user |
| DB-11 | orders | Customer; unique checkout key |
| DB-12 | supplierOrders | Order, location; contains order items |
| DB-13 | payments | Supplier order; unique provider reference when present |
| DB-14 | refunds | Payment |
| DB-15 | deliveries | Supplier order, driver, vehicle |
| DB-16 | vehicles | Supplier; unique plate |
| DB-17 | reviews | Unique per supplier order |
| DB-18 | complaints | Supplier order, customer |
| DB-19 | notifications | User; expire automatically |
| DB-20 | auditLogs | User and record; insert only |

Two changes from your brief (D-13):
- **`offers` is new.** One shared product with many supplier offers is what makes price comparison possible.
- **Order items sit inside supplier orders** instead of a separate collection. They are always read together and never change after ordering.

Full schemas, indexes and examples follow in Stage F.

## 20. API requirements

| ID | Requirement |
|---|---|
| API-01 | REST with JSON under `/api/v1` |
| API-02 | Errors share one format: code, message, field errors, request ID |
| API-03 | Lists use cursor paging with a maximum of 50 items |
| API-04 | Checkout, payment and stock changes require an `Idempotency-Key` header |
| API-05 | Conflicting changes return 409; invalid status changes return 422 |
| API-06 | Groups: auth, suppliers, locations, categories, products, offers, inventory, addresses, cart, checkout, orders, supplier-orders, payments, deliveries, reviews, complaints, notifications, admin |
| API-07 | An OpenAPI file is the single source for documentation |

Endpoint-level details follow in Stage J.

## 21. Testing requirements

| ID | Test | Type |
|---|---|---|
| TST-01 | 50 buyers at once for the last 10 units: exactly 10 succeed | Integration |
| TST-02 | Same checkout sent 5 times creates one order | Integration |
| TST-03 | One supplier rejects, the others continue, stock released once | Integration |
| TST-04 | Price changes during checkout and the customer is asked | Integration |
| TST-05 | Cash limit across several orders in a day | Unit and integration |
| TST-06 | Same payment message repeated 10 times counts once | Integration |
| TST-07 | Each role is refused other roles' data, for every endpoint | Integration |
| TST-08 | Every allowed and forbidden status change | Unit |
| TST-09 | Unit, VAT and rounding calculations | Unit |
| TST-10 | Driver completes a delivery offline, then reconnects | End to end |
| TST-11 | Full purchase on slow 3G in both languages | End to end |
| TST-12 | Supplier approval, suspension and licence expiry | Integration |

**TST-13:** tests use mock payment services or official sandboxes, never real payments or production data.

## 22. Acceptance criteria

| ID | Release 1 is accepted when |
|---|---|
| AC-01 | A customer can buy from two suppliers in one checkout and track each separately |
| AC-02 | Overselling is impossible under TST-01 |
| AC-03 | A stale price cannot be ordered |
| AC-04 | An unapproved or suspended supplier is invisible to customers |
| AC-05 | Cash is not offered above the limit |
| AC-06 | A driver can finish a delivery without a connection |
| AC-07 | Every screen works in Amharic without cut-off text |
| AC-08 | All **M** requirements pass their tests, with no open critical defects |
| AC-09 | A lawyer has reviewed the tax, e-commerce, data and cement points in Stage A |

## 23. Risks and mitigation

| ID | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| RSK-01 | Existing competitor (Conmart) | High | High | Focus on dated, delivered prices; pilot before building everything |
| RSK-02 | Suppliers do not update prices | High | High | One-tap confirmation, SMS reminders, hide stale offers |
| RSK-03 | Cash limit blocks normal orders | High | High | Transfer and telebirr on delivery from day one |
| RSK-04 | Rules on cement, tax or data change | High | Medium | Admin settings, legal review each quarter |
| RSK-05 | Google objects to the use case | Low | High | Own location data; written confirmation before launch |
| RSK-06 | Customer refuses goods at the site | Medium | High | Confirmation call for large loads, return-fee rule |
| RSK-07 | Buyers and suppliers bypass the platform | High | Medium | No commission in the pilot; value from tracking and dispute help |
| RSK-08 | Data must be hosted in Ethiopia | Medium | High | Portable deployment; decide before production |
| RSK-09 | SMS sender ID delayed | Medium | High | Register early |
| RSK-10 | Wrong quantity or poor quality | Medium | High | Count at delivery, photo evidence, disputes, suspension |

## 24. Development roadmap

Each stage ends with your approval.

| ID | Stage | Result |
|---|---|---|
| RM-01 | Validation | Interviews, lawyer review, decisions closed |
| RM-02 | Design (Stages D-J) | Schemas, API specification, screens, architecture |
| RM-03 | Foundation | Project structure, database, login, roles |
| RM-04 | Supply side | Supplier registration, approval, catalogue, stock |
| RM-05 | Buying | Search, cart, checkout, multi-supplier orders |
| RM-06 | Fulfilment | Order handling, payment on delivery, delivery, maps |
| RM-07 | Operations | Notifications, admin dashboard, complaints, reports |
| RM-08 | Pilot | Full testing, deployment guide, about 20 suppliers |
| RM-09 | Growth | Online payment, Afaan Oromo, second city, quotations |

RM-02 can run alongside RM-01, but closing D-01 to D-05 first avoids redesign.
