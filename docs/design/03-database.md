# Stage F: Database design

MongoDB 8 with Mongoose 9. Implements SRS section 19. A **replica set is required** because orders use transactions; one node is enough for development.

## 1. How the collections relate

```mermaid
erDiagram
    users ||--o| supplierProfiles : owns
    users ||--o{ addresses : has
    users ||--o| carts : has
    users ||--o{ orders : places
    supplierProfiles ||--|{ supplierLocations : "has branches"
    supplierProfiles ||--o{ vehicles : has
    categories ||--o{ products : groups
    products ||--o{ offers : "sold as"
    supplierLocations ||--o{ offers : sells
    offers ||--|| inventory : "counted in"
    offers ||--o{ inventoryTransactions : "history"
    offers ||--o{ priceHistory : "history"
    orders ||--|{ supplierOrders : "split into"
    supplierLocations ||--o{ supplierOrders : fulfils
    supplierOrders ||--o{ payments : "paid by"
    payments ||--o{ refunds : "returned by"
    supplierOrders ||--o{ deliveries : "delivered by"
    supplierOrders ||--o| reviews : receives
    supplierOrders ||--o{ complaints : raises
```

**The key idea:** a *product* is a standard item, such as "Rebar 12 mm, Grade 75, 12 m bar". An *offer* is one branch's price for it. Many offers for one product make price comparison possible.

## 2. Conventions

- Fields ending in `Santim` are money, `Milli` quantities, `Bp` basis points; all are whole numbers.
- Every collection has `createdAt` and `updatedAt` in UTC. "Day" values use Addis Ababa time.
- Translated text is an object: `{ en, am, om }`. `en` and `am` are required.
- Coordinates use GeoJSON order: `[longitude, latitude]`.
- Unknown fields are rejected (`strict: "throw"`). Schema rules are also applied in MongoDB itself, so scripts cannot write invalid data.
- Records used by orders are never deleted, only deactivated.

## 3. People and access

### users
| Field | Type | Rules |
|---|---|---|
| phone | string | `^\+251[79]\d{8}$` |
| name | string | 2-80 characters |
| language | enum | `en`, `am` |
| roles | array | `{ role, supplierId?, locationIds? }` |
| status | enum | ACTIVE, BLOCKED, DELETED |
| passwordHash, totpSecretEnc | string | Admin and support only; never returned |
| consent | object | Policy version and date |

**Indexes:** unique `phone`; `roles.supplierId`.
On deletion, name and phone are replaced with anonymous values; order records remain.

### sessions
One record per signed-in device: `userId`, `kind` (USER, STAFF), `device`, `tokenHash`, `previousTokenHash`, `rotatedAt`, `expiresAt`, `revokedAt`.
**Indexes:** `userId + revokedAt`; automatic deletion on `expiresAt`.

### otpChallenges
`phone`, `purpose` (LOGIN, ASSISTED_ORDER), `codeHash`, `attempts` (max 5), `expiresAt`.
**Indexes:** `phone + purpose`; automatic deletion on `expiresAt`.

### addresses
| Field | Rules |
|---|---|
| userId, label | Required |
| region, city, landmark, phone, pin | `city`, `landmark`, `phone`, `pin` required |
| subCity, woreda, kebele, street, houseNo, directions | Optional |
| access | `{ roadType, maxVehicleClass, unloadingHelp }` |

**Indexes:** `userId`. Orders copy the address, so later edits do not change past orders.

## 4. Suppliers

### supplierProfiles
| Field | Rules |
|---|---|
| ownerUserId, legalName, tradeName | Required |
| tin | 10 digits; format to be confirmed with the tax authority |
| licence | `{ number, categories, expiresAt }` |
| documents | `[{ type, storageKey, contentType, uploadedAt }]`, private |
| vatRegistered | boolean |
| paymentAccounts | `[{ method, provider, accountName, accountNumber }]`; shown to customers after acceptance. Changes are audited and notified by SMS |
| status | DRAFT, SUBMITTED, UNDER_REVIEW, CHANGES_NEEDED, APPROVED, REJECTED, SUSPENDED |
| reviews | `[{ decision, reason, checks, adminId, at }]`; `checks` holds the five answers and the evidence. No `adminId` when the system suspended |
| lastReason, approvedAt, licenceReminders | Shown to the owner; shown to customers; reminders already sent |
| rating | `{ average, count }`, calculated |
| reliability | `{ accepted, rejected, expired }`, calculated |

**Indexes:** unique `ownerUserId`; unique `tin`, except for drafts and rejected suppliers; `status`; `licence.expiresAt`.

### supplierLocations
| Field | Rules |
|---|---|
| supplierId, name, phone, address | Required |
| pin | GeoJSON point, placed by the supplier |
| pinVerifiedAt | Set by an administrator |
| hours | `[{ weekday, from, to }]` in minutes from midnight, Sunday = 0. Closed dates are not built yet |
| delivery | `{ enabled, maxKm, classes: [{ vehicleClass, baseSantim, perKmSantim, unloadingSantim, capacityKg, capacityLitres }] }` |
| active | False after removal; records are kept for old orders |
| visible | True when the supplier is approved, the branch active and its pin confirmed; for fast search |

**Indexes:** `2dsphere` on `pin`; `supplierId`.
`externalPlaceId`, if ever used, lives in a separate `externalPlaceLinks` collection holding only our ID and Google's place ID (MAP-02).

### vehicles
`supplierId`, `plate`, `vehicleClass`, `capacityKg`, `capacityLitres`, `active`. **Indexes:** unique `plate` among active vehicles; `supplierId`.

### invitations
`supplierId`, `phone`, `role`, `locationIds`, `expiresAt`. **Indexes:** unique `supplierId + phone + role`; `phone`; deleted on `expiresAt`.

### uploads
`ownerId`, `purpose`, `contentType`, `storageKey`, `attachBefore`, `usedAt`. A file can be attached once, by the person who sent it. **Indexes:** `usedAt + attachBefore`.

## 5. Catalogue and stock

### categories
`name`, `slug`, `parentId`, `comparisonUnit`, `sellingUnits` (1 to 12), `priceValidHours`, `nonCashOnly`, `requiredLicence` (list of words), `sortOrder`, `active`. **Indexes:** unique `slug`; `parentId + sortOrder`.

### products
| Field | Rules |
|---|---|
| categoryId, name | Required |
| attributes | For example `{ diameterMm: 12, grade: "75", lengthM: 12 }` |
| description, brand, images | Optional |
| nameKey | Name and brand in one spelling, so the same item is not added twice |
| proposedBySupplierId, decisionReason, mergedIntoId | For suggestions |
| searchTokens | Normalised words in every language |
| status | ACTIVE, PROPOSED, RETIRED |

**Indexes:** `searchTokens`; `categoryId + status`; `proposedBySupplierId`; unique `categoryId + nameKey` for active and proposed items.
Search uses our own normalised tokens because MongoDB's text search has no Amharic language support. See [localisation](05-localisation.md).

### offers
| Field | Rules |
|---|---|
| productId, supplierId, locationId | Required |
| sellingUnit | QUINTAL, BAG_50KG, KG, BAR, M3, TRUCKLOAD, PIECE, SHEET, METRE, M2, LITRE, ROLL |
| comparisonFactorMilli | How many comparison units one selling unit holds |
| priceSantim | Above 0, including VAT when it applies |
| vatRateBp | 0 or 1500 |
| priceConfirmedAt, priceValidUntil | Set together |
| minQtyMilli, stepQtyMilli | Above 0 |
| weightGramsPerUnit, volumeLitresPerUnit | Needed for delivery cost |
| stockMode | COUNTED or CONFIRM_ON_ORDER |
| active, hiddenByAdmin | boolean |
| hiddenReason | Shown to the supplier |

**Indexes:** unique `productId + locationId + sellingUnit`; `productId + active + priceValidUntil`; `locationId`.

### priceHistory
`offerId`, `priceSantim`, `vatRateBp`, `changedBy`, `at`. Insert only. **Index:** `offerId + at`.

### inventory
`offerId`, `onHandMilli` (≥ 0), `reservedMilli` (≥ 0 and ≤ on hand), `lowStockMilli`. MongoDB checks both limits itself. **Index:** unique `offerId`.

### inventoryTransactions
| Field | Rules |
|---|---|
| offerId | Required |
| type | OPENING, ADJUST, RESERVE, RELEASE, DISPATCH, RETURN |
| onHandDeltaMilli, reservedDeltaMilli | Signed whole numbers |
| supplierOrderId, actorId, reason | As applicable |
| operationKey | **Unique** |

**Indexes:** unique `operationKey`; `offerId + createdAt`. Insert only.

## 6. Orders

### carts
`userId`, `items: [{ offerId, qtyMilli }]`, `addressId`. **Index:** unique `userId`. Maximum 100 items. No prices are stored, because the cart always shows current ones.

### orders
| Field | Rules |
|---|---|
| number | Readable, for example `HM-261226-00042` |
| customerId | Required |
| checkoutKey | From `Idempotency-Key` |
| address | Full copy |
| totals | `{ itemsSantim, vatSantim, deliverySantim, totalSantim }` |
| status | Calculated (business logic, section 5) |
| placedBy | Support agent, if assisted |

**Indexes:** unique `number`; unique `customerId + checkoutKey`; `customerId + createdAt`.

### supplierOrders
| Field | Rules |
|---|---|
| orderId, number, customerId, supplierId, locationId | Required |
| items | See below |
| delivery | `{ method, vehicleClass, trips, distanceKm, isEstimate, feeSantim, windowStart, windowEnd }` |
| totals, paymentPlan | Snapshot; planned method and cash amount |
| status, version | Checked on every change |
| respondBy | Deadline |
| revision | `{ items, feeSantim, reason, answerBy }`, at most one |
| history | `[{ from, to, actorId, role, reason, at }]` |
| disputed | boolean |
| cancelRequest | `{ reason, requestedAt }`, while the supplier has not answered |

**Item:** `offerId`, `productId`, name in all languages, unit, `qtyMilli`, `unitPriceSantim`, `vatRateBp`, `lineTotalSantim`, `priceConfirmedAt`, `deliveredQtyMilli`.

**Indexes:** `orderId`; `locationId + status + createdAt`; `status + respondBy`; `customerId + createdAt`.

### cashDailyTotals
`customerId`, `supplierId`, `day`, `totalSantim`. **Index:** unique `customerId + supplierId + day`.

## 7. Payment and delivery

### payments
| Field | Rules |
|---|---|
| supplierOrderId, customerId, supplierId | Required |
| method | CASH, BANK_TRANSFER, TELEBIRR; ONLINE later |
| amountSantim | Above 0 |
| reference | Required except for cash |
| status | RECORDED, CONFIRMED, DISPUTED, VOID; online: CREATED, PENDING, VERIFIED, FAILED, EXPIRED |
| recordedBy, confirmedBy | User and time |
| flags | For example OVER_CASH_LIMIT |

**Indexes:** unique `method + reference` where a reference exists; `supplierOrderId`; `status + createdAt`.
DUE is not stored here. It is the amount due minus confirmed payments.

### providerEvents (later release)
`provider`, `eventId`, `payload`, `processedAt`. **Index:** unique `provider + eventId`.

### refunds
`paymentId`, `complaintId`, `amountSantim`, `reason`, `status` (REQUESTED, APPROVED, DECLINED, PAID, CONFIRMED), `dueAt`, `proof`. **Indexes:** `paymentId`; `status + dueAt`.
The refund total is kept on the payment and raised with a conditional update, so two approvals cannot exceed the amount paid.

### deliveries
| Field | Rules |
|---|---|
| supplierOrderId, attempt | Unique together |
| driverId, vehicleId | Required before dispatch |
| status | ASSIGNED, LOADED, ON_THE_WAY, ARRIVED, DELIVERED, FAILED |
| codeAttempts | At most 5. The code itself is calculated from a server secret, not stored |
| proof | `{ type, photoKeys, recipientName, needsCustomerConfirmation }` |
| events | `[{ clientEventId, status, happenedAt, receivedAt, point? }]` |
| failure | `{ reason, note, photoKeys }` |

**Indexes:** unique `supplierOrderId + attempt`; `driverId + status`. An event with a known `clientEventId` is ignored.

## 8. Trust and operations

| Collection | Main fields | Indexes |
|---|---|---|
| reviews | supplierOrderId, supplierId, rating 1-5, text, reply, hidden | Unique `supplierOrderId`; `supplierId + createdAt` |
| complaints | supplierOrderId, type, text, photoKeys, messages, status, answerBy, outcome | `status + answerBy`; `supplierOrderId` |
| notifications | userId or phone, language, channel, template, params, status, attempts, nextTryAt | `status + nextTryAt`; `userId + createdAt`; deleted after 90 days |
| auditLogs | actorId, role, action, targetType, targetId, before, after, requestId | `targetType + targetId`; `actorId + createdAt`. Database user may insert and read only |
| settings | key, value, updatedBy | Unique `key` |
| rateCounters | who and window as `_id`, count | Automatic deletion on `expiresAt` |
| migrations | migration name as `_id`, appliedAt | Only `_id` |
| truckRules | city, minKg, maxKg, weekdays, blockedHours, verifiedAt | `city` |
| jobLocks | job name as `_id`, lockedUntil | Only `_id` |

## 9. Example documents

**Offer**
```json
{
  "_id": "66f0a1",
  "productId": "66e001",
  "supplierId": "66d001",
  "locationId": "66d101",
  "sellingUnit": "QUINTAL",
  "comparisonFactorMilli": 1000,
  "priceSantim": 198000,
  "vatRateBp": 1500,
  "priceConfirmedAt": "2026-12-26T05:10:00Z",
  "priceValidUntil": "2026-12-27T05:10:00Z",
  "minQtyMilli": 5000,
  "stepQtyMilli": 1000,
  "weightGramsPerUnit": 100000,
  "volumeLitresPerUnit": 70,
  "stockMode": "COUNTED",
  "active": true,
  "hiddenByAdmin": false
}
```

**Supplier order, shortened**
```json
{
  "_id": "670001",
  "orderId": "670000",
  "number": "HM-261226-00042-A",
  "supplierId": "66d001",
  "locationId": "66d101",
  "status": "PENDING_SUPPLIER",
  "version": 0,
  "respondBy": "2026-12-26T09:30:00Z",
  "items": [{
    "offerId": "66f0a1",
    "name": { "en": "Cement OPC", "am": "ሲሚንቶ OPC" },
    "unit": "QUINTAL",
    "qtyMilli": 25000,
    "unitPriceSantim": 198000,
    "vatRateBp": 1500,
    "lineTotalSantim": 4950000
  }],
  "delivery": { "method": "SUPPLIER", "vehicleClass": "LIGHT", "trips": 1, "feeSantim": 152000 },
  "totals": { "itemsSantim": 4950000, "vatSantim": 645652, "deliverySantim": 152000, "totalSantim": 5102000 }
}
```

This order totals ETB 51,020.00, so cash alone is not offered: the limit is ETB 30,000.

**Stock history**
```json
{
  "offerId": "66f0a1",
  "type": "RESERVE",
  "onHandDeltaMilli": 0,
  "reservedDeltaMilli": 25000,
  "supplierOrderId": "670001",
  "operationKey": "reserve:670001:66f0a1"
}
```

## 10. Does the stock design really work?

I tested the model on a temporary MongoDB 8 replica set on this computer. This was a throwaway check of the design, not application code.

| Check | Result |
|---|---|
| 50 buyers at once for 10 units | 10 succeeded, 40 were told "out of stock" |
| Same checkout sent 5 times at once | 1 order created |
| Two-item orders where one item runs out | All or nothing; no stray reservations |
| 20 orders locking the same two items in opposite order | All succeeded, no deadlock |
| 4 cash orders of ETB 12,000 against a 30,000 limit | 2 accepted, total 24,000 |
| Accept and cancel at the same moment, 60 rounds | Exactly one won every time |
| Stock history compared with stock counts | Equal for every item |

These become permanent automated tests (TST-01 to TST-05) during development.

## 11. Growth and backup

- Orders, stock history and audit logs grow without limit. At pilot scale this is not a concern; review after 100,000 orders.
- Daily backups, kept for 30 days, stored away from the main server and encrypted (NFR-07).
- Data changes use dated migrations that can safely run twice (`apps/api/src/platform/migrations.ts`). Collections, rules and indexes are applied by `pnpm db:setup`. The server refuses to start before that.
