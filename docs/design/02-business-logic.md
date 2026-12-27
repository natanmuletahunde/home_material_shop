# Stage E: Business logic

All rules here run on the backend. The mobile app only displays results. Implements SRS sections 9 and 11-15.

Settings marked ⚙ can be changed by an administrator without a new release.

## 1. Money and quantities

| Item | Stored as | Example |
|---|---|---|
| Money | Whole santim | ETB 1,980.00 → `198000` |
| Quantity | Whole thousandths | 2.5 m³ → `2500` |
| Weight | Whole grams | 1 quintal → `100000` |
| Volume | Whole litres | 1 m³ → `1000` |
| VAT rate | Basis points | 15% → `1500` |

**Line total** = unit price × quantity ÷ 1000, rounded half up to the nearest santim.
**VAT inside a gross price** = gross × rate ÷ (10000 + rate), rounded half up.

Multiply with `BigInt`: a large price times a large quantity can exceed the range in which normal JavaScript numbers are exact.

> **Example:** 25 quintals at ETB 1,980.00 including VAT.
> Line total: 198000 × 25000 ÷ 1000 = 4,950,000 santim = **ETB 49,500.00**.
> VAT inside: 4,950,000 × 1500 ÷ 11500 = 645,652 santim = **ETB 6,456.52**.

A supplier that does not charge VAT has a rate of 0, and the app says "VAT not included or not applicable".

## 2. Which offers can be ordered

An offer is orderable only when **all** of these are true:

1. The supplier is `APPROVED` and its licence has not expired.
2. The branch is active and serves the delivery address, or pickup is chosen.
3. The offer is active and not hidden by an administrator.
4. The price was confirmed within the category's limit ⚙: 24 hours for cement, steel, sand, aggregate and blocks; 7 days for the rest.
5. The quantity respects the offer's minimum and step.
6. Stock is sufficient, or the offer uses "confirm on order".
7. If the category needs a licence, one of its words is among the supplier's licence categories (VER-03).

### Rules for items and offers

- **Categories** have two levels. Each lists the units its goods may be sold in, and the unit used to compare prices. A truckload or a roll cannot be the comparison unit, because their size varies.
- A category or item that is still in use cannot be deactivated, and the comparison unit cannot change once offers exist.
- **New items** suggested by a supplier are visible only to that supplier until an administrator approves, rejects or merges them. A supplier can send 30 suggestions a day.
- An offer may be prepared before the supplier is approved. Customers cannot order it until then.
- **The server checks the size of the unit.** Weight, volume and comparison factor must agree, so nobody can look cheaper through a wrong factor. A truckload needs its volume.
- Bags, bars, pieces, sheets, rolls and truckloads are only sold and counted whole.
- Sending a price confirms it, even when it did not change. The price history gets an entry only when price or VAT changed.
- **All prices of a supplier expire at once** when its VAT registration changes, and when it is restored after a suspension. Without VAT registration the rate becomes 0.
- If an administrator shortens a category's price limit, existing prices expire earlier at once. A longer limit applies from the next confirmation.
- Removing a branch ends its offers.
- A price counts as "confirm soon" during its last 6 hours.

## 3. Checkout

```mermaid
sequenceDiagram
    participant App
    participant API
    participant DB as MongoDB
    App->>API: POST /checkout/quote (address, payment choice)
    API->>DB: Read cart, offers, stock, delivery fees
    API-->>App: Quote with totals, warnings, quoteHash
    App->>API: POST /checkout (quoteHash, Idempotency-Key)
    API->>DB: Same key used before?
    API->>DB: Recalculate everything
    alt Result differs from quoteHash
        API-->>App: 409 QUOTE_CHANGED with new quote
    else Same
        API->>DB: Transaction: reserve stock, count cash, create orders, empty cart, queue messages
        API-->>App: 201 with main order
    end
```

- `quoteHash` is a fingerprint of every price, quantity, fee and tax the customer saw. If any changes, the customer must accept the new quote (FR-ORD-03).
- Google distance requests happen **before** the transaction, never inside it.
- Offers are reserved in ID order, so two checkouts that share items do not block each other in opposite order.
- If the database reports a temporary conflict, the whole transaction is retried, up to 5 times.

## 4. Stock reservation

Each step is **one conditional update** plus **one permanent history record**, in the same transaction.

| Event | On hand | Reserved | Condition |
|---|---|---|---|
| Order placed | - | + qty | on hand - reserved ≥ qty |
| Rejected, expired, cancelled before dispatch | - | - qty | Not released before |
| Dispatched or picked up | - qty | - qty | reserved ≥ qty |
| Returned after failed delivery | + good qty | - | Supplier confirmed condition |
| Retry after failure | - | + qty | Same transaction as the return |
| Supplier adjustment | ± qty | - | on hand never below reserved |

The history record has a unique `operationKey`, for example `release:<supplierOrderId>:<offerId>`. If the same release runs twice, the second insert fails and the whole transaction is undone. That makes "released exactly once" a database guarantee, not a hope.

- The quantity to release or dispatch is read from the reservation in the history, never from the request.
- A manual adjustment carries an `Idempotency-Key`. Sending it again after a lost answer changes nothing.
- MongoDB itself refuses a count below zero and a reservation above the count.
- The nightly check writes differences to the audit log and corrects nothing (INV-05).

**"Confirm on order" offers** skip the counts. The order depends on the supplier's acceptance.

## 5. Order status changes

| From → To | Who | Condition | Effects |
|---|---|---|---|
| (new) → PENDING_SUPPLIER | Customer, support | Checkout succeeds | Reserve; notify supplier by push and SMS |
| PENDING_SUPPLIER → ACCEPTED | Supplier | Before deadline | Reveal contact details; notify customer |
| PENDING_SUPPLIER → REVISED | Supplier | Before deadline, first revision only | Notify customer; start the answer timer |
| PENDING_SUPPLIER → REJECTED | Supplier | Reason given | Release stock and cash count |
| PENDING_SUPPLIER → EXPIRED | System | Deadline passed | Release; count as missed for the supplier |
| PENDING_SUPPLIER → CANCELLED | Customer | - | Release |
| REVISED → ACCEPTED | Customer | Before deadline; extra stock available | Replace snapshot; adjust reservation |
| REVISED → CANCELLED or EXPIRED | Customer or system | - | Release |
| ACCEPTED → PREPARING | Supplier | - | Free cancellation ends |
| ACCEPTED → CANCELLED | Customer; admin with reason | - | Release |
| PREPARING → READY | Supplier | - | Notify customer if pickup |
| PREPARING or READY → CANCELLED | Customer asks and supplier agrees; admin | A request alone sets `cancelRequest`; the status stays the same until the answer | Release |
| READY → IN_DELIVERY | Driver, supplier | Driver and vehicle assigned | Reduce stock; send code to customer |
| READY → DELIVERED | Supplier | Pickup and code correct | Reduce stock; create payment due |
| IN_DELIVERY → DELIVERED | Driver | Quantities and proof recorded | Create payment due |
| IN_DELIVERY → DELIVERY_FAILED | Driver | Reason and photo | Notify customer and supplier |
| DELIVERY_FAILED → READY | Supplier | Goods returned, new date agreed | Return and reserve again |
| DELIVERY_FAILED → CANCELLED | Supplier, admin | Goods returned | Return stock; return fee if D-09 applies |
| DELIVERED → COMPLETED | System | Payment confirmed for the full amount due | Review becomes possible |

- A change is saved only if the status is still the one the user saw. Otherwise the API returns `409`. If a customer cancels at the moment a supplier accepts, exactly one wins.
- If a supplier cannot continue after accepting, it asks an administrator to cancel. This counts against the supplier's reliability.

### Main order status

Calculated from its supplier orders each time one changes:

| Condition, checked in this order | Main order shows |
|---|---|
| All rejected, expired or cancelled | CANCELLED |
| Every remaining one completed | COMPLETED |
| At least one delivered or completed, others still open | PARTLY_DELIVERED |
| At least one waiting for supplier or customer | AWAITING_CONFIRMATION |
| Otherwise | IN_PROGRESS |

## 6. Response deadlines

- Supplier: 30 minutes ⚙, counted **only during the branch's opening hours**.
- Customer answer to a revised quote: 60 minutes ⚙, but never ending between 9 pm and 7 am.

> **Example:** a branch opens 8:00 am to 6:00 pm. An order placed at 5:45 pm uses 15 minutes that day. The remaining 15 continue at opening, so the deadline is 8:15 am.

A scheduled job checks every minute for expired orders. It uses the same conditional status change, so a late acceptance and an expiry cannot both succeed.

## 7. Delivery fee

Each supplier branch defines, per vehicle class: base fee, fee per km, capacity in kg and m³, and an optional unloading fee.

1. Add up total weight and volume of the supplier order.
2. For each class: trips = the larger of (weight ÷ capacity) and (volume ÷ capacity), each rounded up.
3. Class cost = trips × (base + distance × rate) + unloading fee.
4. Exclude classes too wide for the address or unavailable in the chosen time window.
5. Offer the cheapest remaining class.

> **Example with made-up rates:** 60 quintals = 6,000 kg, 12 km away.
>
> | Class | Capacity | Trips | Cost |
> |---|---|---|---|
> | Light | 3,500 kg | 2 | 2 × (800 + 12 × 60) = ETB 3,040 |
> | Medium | 7,000 kg | 1 | 1 × (1,500 + 12 × 90) = **ETB 2,580** |
>
> Medium is chosen.

- Distance comes from Google Routes. If that fails: straight-line distance × 1.4 ⚙, marked "estimate, supplier will confirm" (BR-DEL-04).
- Beyond the branch's maximum distance, only pickup is offered.

### Truck hours

Settings hold rules per city: vehicle weight from/to, weekdays, blocked hours, and the date last checked. **The rules start empty and must be entered from the traffic authority's current notice**, because only 2019 hours were found. A missing rule shows administrators a warning and does not block orders.

## 8. Payment on delivery

```mermaid
stateDiagram-v2
    [*] --> DUE: goods delivered
    DUE --> RECORDED: driver, customer or supplier records payment
    RECORDED --> CONFIRMED: supplier confirms
    RECORDED --> DISPUTED: supplier disagrees
    DISPUTED --> CONFIRMED: admin decides
    DISPUTED --> DUE: admin voids the record
```

- **Amount due** = delivered quantity × snapshot price + delivery fee. If less was delivered, the amount falls automatically.
- An order can have several payment records, such as part cash and part transfer. The order completes when confirmed payments equal the amount due.
- Transfers and telebirr require a reference number. The same reference cannot be used twice for the same method.
- If the supplier itself records the payment, it is confirmed immediately.
- If a record stays unconfirmed for 24 hours ⚙, the supplier gets a reminder. After 72 hours it appears on the administrators' list.

### Cash limit

The limit is ETB 30,000 ⚙ (D-03). It applies to each **customer, supplier and delivery day** in Addis Ababa time, across all of that supplier's branches.

1. At checkout, a daily counter is raised in the same transaction, only if the new total stays within the limit. Two orders at the same moment cannot both slip under it.
2. Rejection or cancellation lowers the counter. A new delivery date moves the amount to the new day.
3. The driver's screen shows the most cash that may be accepted. The rest must be transferred.
4. If cash above the limit is recorded anyway, the record is **kept and flagged**. Refusing it would hide what really happened.
5. One supplier order can never be paid in cash beyond the limit, even over several days.

Categories can also be set to **non-cash only** ⚙, in case cement must be cashless.

## 9. Online payment (later release)

1. The backend creates the payment with its own reference and asks the provider for a payment page.
2. The provider's message is stored under its unique event ID. A repeat is answered "OK" and ignored.
3. The backend **asks the provider** for the result and compares amount, currency and reference. The message alone is never trusted.
4. Only then does the payment become VERIFIED.
5. A job checks payments left PENDING.
6. A payment verified after the order was cancelled opens an automatic refund request.

## 10. Refunds

In release 1 the **supplier holds the money, so the supplier pays the refund**. The platform decides, records and follows up.

1. A complaint decision, or a supplier's own offer, creates a refund request.
2. An administrator approves the amount. Total approved refunds can never exceed confirmed payments minus earlier refunds.
3. The supplier pays within 7 days ⚙ and enters the reference.
4. The customer confirms, or it closes automatically 7 days after proof is added, unless disputed.
5. An overdue refund blocks new orders for that supplier until paid.

## 11. Delivery confirmation

1. At dispatch, the customer receives a 6-digit code in the app and by SMS.
2. The driver counts each item **with the customer** and enters the delivered quantities.
3. The customer gives the code. **Giving the code means the quantities are agreed.**
4. If the code does not work: a photo, recipient name and reason. The customer is then asked to confirm or dispute.

**Without a connection:** the driver's phone stores the update with its time and a unique ID, then sends it later. The server checks the code at that point. If it is wrong, the delivery is saved but marked "needs customer confirmation". While online, a wrong code is refused immediately. The code is never sent to the driver's phone beforehand, so it cannot be bypassed.

The code is **calculated from the delivery ID, attempt number and a server secret**. The customer can therefore open it again at any time, and no copy sits in the database. Five wrong entries block the code, and only the photo method remains.

## 12. Complaints and disputes

| Type | Time limit |
|---|---|
| Shortage or visible damage | 48 hours after delivery ⚙ |
| Quality, wrong item, payment, other | 7 days after delivery ⚙ |
| Not delivered | Until resolved |

Steps: OPEN → AWAITING_SUPPLIER (24 h ⚙) → UNDER_REVIEW → RESOLVED. If the supplier does not answer, the administrator decides with the evidence available.

Outcomes: no action, replacement, partial refund, full refund, warning, suspension. Outcome and reason are shown to both sides.

> **Legal check:** a press commentary mentions a 7-day return right without a reason. Until a lawyer confirms whether it covers bulk materials such as sand, administrators can accept such returns case by case.

## 13. Supplier suspension

1. The supplier and its offers disappear from search immediately, and new checkouts fail.
2. Orders still PENDING_SUPPLIER or REVISED are cancelled and stock released.
3. ACCEPTED and later orders stay open. Each appears on an administrator list to continue or cancel.
4. The supplier can still sign in to finish open orders, answer complaints and pay refunds.
5. Restoring a supplier requires a reason. Its prices must all be confirmed again.

Licence reminders go out 30, 14 and 3 days before expiry. Suspension is automatic on expiry.

### Changes to a registered supplier

- During a review, the business details, documents and branches are locked, so the reviewer approves exactly what they saw.
- If an approved supplier changes its legal name, TIN or licence, it returns to SUBMITTED and is hidden until checked again. Changing the shop name or payment accounts does not cause this.
- A branch that is new or moved after approval stays hidden until an administrator confirms its location.
- A rejected supplier cannot edit or resubmit. An administrator can reopen the review.
- Staff and drivers get their role only after accepting the invitation in the app. An invitation is valid for 14 days.

All points of the suspension list are built.

## 14. Notifications

| Event | Customer | Supplier | Driver |
|---|---|---|---|
| Login code | SMS | SMS | SMS |
| New order | App | Push + SMS | - |
| Accepted, rejected, expired | Push + SMS | App | - |
| Revised quote | Push + SMS | App | - |
| Delivery assigned | App | - | Push + SMS |
| Dispatched, with code | Push + SMS | App | - |
| Delivery failed | Push + SMS | Push | - |
| Payment recorded | Push | Push | - |
| Price reminder, every morning | - | Push + SMS | - |
| Complaint update | Push | Push + SMS | - |

Messages are written in the **same transaction** as the change that causes them, then sent by a background worker. A crash therefore cannot lose a message. SMS text uses the person's language. Amharic SMS allows far fewer characters per message, so texts must be short.

## 15. Scheduled jobs

| Job | Frequency | Task |
|---|---|---|
| Expire orders | 1 min | Supplier and customer deadlines |
| Send messages | Continuous | Push and SMS, retry with growing delay |
| Price reminder | Daily, 8:00 am | Suppliers with prices about to expire |
| Stock check | Nightly | Compare counts with history; report only |
| Licence check | Hourly | Reminders and suspension; each reminder is sent once |
| Payment and refund follow-up | Hourly | Reminders and overdue lists |
| Clean-up | Daily | Files sent but not attached within 24 hours, expired codes, old idempotency keys, cached Google coordinates |

## 16. New defaults introduced by this design

These were not in the approved decisions. **Please check them.**

| ID | Default | Value |
|---|---|---|
| DD-01 | Customer's time to answer a revised quote | 60 minutes |
| DD-02 | Refund payment deadline for suppliers | 7 days |
| DD-03 | Supplier's time to answer a complaint | 24 hours |
| DD-04 | Fallback distance factor | 1.4 |
| DD-05 | Customer contact details hidden until the supplier accepts | Yes |
| DD-06 | Overdue refund blocks new orders | Yes |
| DD-07 | VAT on the delivery fee | Fee is shown as a final amount with no separate VAT line, until a lawyer or accountant confirms the treatment |
