# Stage I: Screens and navigation

## 1. Design principles

1. **The delivered price is the headline.** Item price and delivery are shown beneath it.
2. **Every price shows its age**, for example "Confirmed 2 h ago".
3. **One main action per screen**, at the bottom, within thumb reach.
4. **Usable outdoors:** strong contrast, large text, touch areas of at least 44 pt.
5. **Words with icons**, never icons alone.
6. **Supplier and driver screens need few taps**, because they are used while working.

### Visual basics

| Element | Choice |
|---|---|
| Main colour | Deep green `#0F6B4F` with white text |
| Attention | Amber `#B45309` for stale prices and waiting |
| Problem | Red `#B42318` for failure |
| Text / background | `#1C1917` on `#FFFFFF`; soft panels `#F5F5F4` |
| Font | Noto Sans and Noto Sans Ethiopic |
| Sizes | Title 22, heading 18, body 16, small 14 |
| Spacing | Steps of 4; screen margin 16; corners 12 |

Status is always written in words as well as colour.

### Every screen that loads data has five states

Loading (grey placeholders), content, empty (with a next step), error (plain words and "Try again"), and offline (saved data with its time).

## 2. Navigation

```mermaid
flowchart TD
    Start["Splash"] --> Lang["Language and onboarding"]
    Lang --> Guest["Browse as guest"]
    Lang --> Login["Phone and SMS code"]
    Guest -->|"at checkout"| Login
    Login --> Role{"Active role"}
    Role --> C["Customer tabs"]
    Role --> S["Supplier tabs"]
    Role --> R["Driver tabs"]
```

| Role | Bottom tabs |
|---|---|
| Customer | Home · Search · Cart · Orders · Profile |
| Supplier | Today · Orders · Prices and stock · Business |
| Driver | Jobs · History · Profile |

Browsing needs no account; login is asked only at checkout. People with several roles switch in Profile.

## 3. Customer screens

| ID | Screen | Main content and actions | Requirements |
|---|---|---|---|
| C-01 | Splash | Logo; checks session | - |
| C-02 | Onboarding | Language, three short messages, choose city | LOC-01 |
| C-03 | Register and log in | Phone, code, then name and consent for new users | FR-AUTH-01 to 03, SEC-09 |
| C-04 | Home | Delivery address, search, categories, buy again, nearby suppliers | FR-DIS-05 |
| C-05 | Categories | Two-level list with pictures | FR-CAT-01 |
| C-06 | Search | Recent searches, suggestions | FR-DIS-01 |
| C-07 | Product list | Standard items with lowest delivered price and number of sellers; filters | FR-DIS-02 |
| C-08 | Product details and offers | Description, quantity, offers sorted by delivered price | FR-DIS-03, FR-CAT-05 |
| C-09 | Suppliers map | Map with list; "Search this area" | FR-DIS-04, MAP-04 |
| C-10 | Supplier details | Verified date, hours, branches, offers, reviews | VER-06 |
| C-11 | Cart | Grouped by supplier; warnings for stale or short items | FR-ORD-01 |
| C-12 | Delivery address | Pin, landmark, phone, truck access | LOC-03, DLV-03 |
| C-13 | Checkout | Per supplier: delivery or pickup, time, payment; full total | FR-ORD-02, 03 |
| C-14 | Payment choice | Cash, transfer, telebirr; explains why cash is unavailable | FR-PAY-01, 02 |
| C-15 | Order confirmation | Number, "waiting for supplier" and countdown | FR-ORD-04 |
| C-16 | Order tracking | Timeline per supplier, revised quote, code, driver phone | FR-ORD-06, FR-DEL-04 |
| C-17 | Order history | Filter, repeat order | FR-ORD-09 |
| C-18 | Pay and record | Amount due by delivered quantity, supplier's account, reference | FR-PAY-03 |
| C-19 | Review | Stars, text | FR-REV-01 |
| C-20 | Complaint | Type, text, photos, progress | FR-CMP-01, 02 |
| C-21 | Notifications | List, read and unread | FR-NOT-01 |
| C-22 | Profile | Name, language, calendar, less data, addresses, sessions, delete account | FR-AUTH-06, LOC-05 |

### C-08 Product details and offers

```
┌────────────────────────────────────┐
│ ‹  Cement OPC 42.5                 │
│ [picture]                          │
│ Quantity   [ - ]  25 quintal [ + ] │
│ To: Site, Ayat   (change)          │
├────────────────────────────────────┤
│ 3 offers · lowest delivered price  │
│                                    │
│ Supplier A          ✓ Verified     │
│ ETB 51,020.00 delivered            │
│ 1,980.00/quintal + 1,520.00 truck  │
│ VAT included · Confirmed 2 h ago   │
│                     [Add to cart]  │
│------------------------------------│
│ Supplier B          ✓ Verified     │
│ ETB 52,300.00 delivered            │
│ Delivery is an estimate            │
│                     [Add to cart]  │
│------------------------------------│
│ Supplier C                         │
│ Price expired · cannot be ordered  │
└────────────────────────────────────┘
```

Amounts are examples.

### C-13 Checkout

```
┌────────────────────────────────────┐
│ ‹  Checkout                        │
│ Deliver to: Site, Ayat    (change) │
├────────────────────────────────────┤
│ Supplier A                 1 of 2  │
│ 25 quintal cement      49,500.00   │
│ Delivery               1,520.00    │
│ When: Mon, morning 2:00-4:00       │
│       (8:00-10:00 AM)     (change) │
│ Pay on delivery:                   │
│  ( ) Cash - not available          │
│      Above the ETB 30,000 limit    │
│  (•) Bank transfer   ( ) telebirr  │
├────────────────────────────────────┤
│ Total               ETB 51,020.00  │
│ You pay each supplier on delivery. │
│          [ Place order ]           │
└────────────────────────────────────┘
```

If the server answers "quote changed", a sheet lists each change with old and new amounts and offers "Accept and continue" or "Go back".

## 4. Supplier screens

| ID | Screen | Main content and actions | Requirements |
|---|---|---|---|
| S-01 | Today | Orders waiting with countdown, prices to confirm, low stock | FR-CAT-06, BR-ORD-01 |
| S-02 | Registration | Business details first, then a checklist for documents, branch, payment accounts, vehicles and team in any order; saved as draft | FR-SUP-01 to 04 |
| S-03 | Verification status | Current step, what to correct | VER-01 |
| S-04 | Business profile | Names, licence, VAT, payment accounts shown to customers | FR-SUP-01 |
| S-05 | Branches | Pin, hours, delivery classes and fees | FR-SUP-03, 04 |
| S-06 | Prices and stock | List of one branch; a tap opens the offer; "Confirm all unchanged" | FR-CAT-06 |
| S-07 | Add offer | Find standard item, unit, price, VAT, stock mode; propose new item | FR-CAT-03, 04 |
| S-08 | Stock | Counts, add or take away with a reason, history with names | BR-INV-06 |
| S-09 | Orders | Tabs: New, In progress, Done | FR-ORD-06 |
| S-10 | Order details | Accept, reject, revise; prepare; assign driver | FR-DEL-01 |
| S-11 | Payments | To confirm, confirmed, disputed; refunds due | FR-PAY-04, 06 |
| S-12 | Staff, drivers, vehicles | Invite, limit to branches | FR-SUP-06 |
| S-13 | Sales report | Period, product, branch | FR-SUP-07 |
| S-14 | Complaints and reviews | Answer | FR-CMP-02 |

### S-01 Today

```
┌────────────────────────────────────┐
│ Today · Merkato branch    Open     │
├────────────────────────────────────┤
│ NEW ORDER            18 min left   │
│ 25 quintal cement, 12 km           │
│ ETB 51,020.00                      │
│ [ Accept ]  [ Change ] [ Reject ]  │
├────────────────────────────────────┤
│ 14 prices expire today             │
│ [ Confirm all unchanged ]          │
│ [ Review one by one ]              │
├────────────────────────────────────┤
│ Low stock: Rebar 12 mm (8 left)    │
└────────────────────────────────────┘
```

## 5. Driver screens

| ID | Screen | Main content and actions | Requirements |
|---|---|---|---|
| D-S1 | Jobs | Today's deliveries in time order | FR-DEL-02 |
| D-S2 | Delivery details | Pickup, landmark, truck access, call, items | FR-DEL-02 |
| D-S3 | Navigate | Opens Google Maps | FR-DEL-07 |
| D-S4 | Update status | One large button for the next step; works offline | FR-DEL-03 |
| D-S5 | Count and collect | Delivered quantity per item; amount due; most cash allowed | FR-DEL-05, BR-PAY-02 |
| D-S6 | Proof | Customer code, or photo and name | FR-DEL-04 |
| D-S7 | Delivery failed | Reason and photo | FR-DEL-06 |
| D-S8 | History and profile | Past jobs, language | - |

### D-S5 Count and collect

```
┌────────────────────────────────────┐
│ ‹  Count with the customer         │
│ Cement OPC        25 of 25 quintal │
│ [ - ]      25      [ + ]           │
├────────────────────────────────────┤
│ To pay         ETB 51,020.00       │
│ Cash allowed   up to ETB 30,000    │
│ Method   [Transfer ▾]              │
│ Reference [________________]       │
├────────────────────────────────────┤
│ Not sent yet · no connection       │
│        [ Continue to code ]        │
└────────────────────────────────────┘
```

## 6. Administrator website

| ID | Page | Main content and actions | Requirements |
|---|---|---|---|
| A-01 | Login | Password and authenticator code | FR-AUTH-05 |
| A-02 | Dashboard | Figures compared with the period before, seven counters that need attention, orders per shop, how orders end, recent orders, activity. Support staff see only the counters and recent orders | FR-ADM-03 |
| A-03 | Supplier verification | Queue, documents beside a checklist, map pin, decision | FR-ADM-01, VER-02 to 05 |
| A-04 | Suppliers | Status, licence expiry, suspend, restore | BR-TRU-01, 02 |
| A-05 | Users | Search, block, roles | FR-ADM-02 |
| A-06 | Categories and products | Tree, translations, proposed items, search words | FR-CAT-01, 02 |
| A-07 | Orders | Filters, full history, cancel with reason | FR-ADM-03 |
| A-08 | Payments | Unconfirmed, disputed, above cash limit | FR-ADM-03 |
| A-09 | Refunds | Approve, overdue | FR-ADM-04 |
| A-10 | Deliveries | Under way, failed, needing confirmation | FR-ADM-03 |
| A-11 | Complaints | Conversation, evidence, decision | FR-ADM-04 |
| A-12 | Assisted order | Order for a caller, confirmed by SMS code | FR-ORD-08 |
| A-13 | Reports | Orders, acceptance, delivery, price age | FR-ADM-07 |
| A-14 | Settings | Limits, times, truck hours | FR-ADM-06 |
| A-15 | Audit log | Search by person, record, date | FR-ADM-05 |

## 7. Wording examples

Amharic wording is prepared during development and checked by a native speaker.

| Situation | Text |
|---|---|
| Price changed | "Supplier A changed the cement price from 1,980 to 2,050. Accept the new total?" |
| Out of stock | "Only 12 quintals are left at this branch." |
| Supplier did not answer | "Supplier A did not answer in time. You have not paid anything. See other offers?" |
| Cash unavailable | "Cash is not available above ETB 30,000. Choose bank transfer or telebirr." |
| Offline | "No connection. Showing prices from 10:15 AM. You can order when you are back online." |
