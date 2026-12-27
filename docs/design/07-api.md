# Stage J: REST API

139 endpoints. The machine-readable version is [openapi.yaml](openapi.yaml). Both files come from the same definition. During development the OpenAPI file will be generated from the request schemas in the code, so it stays correct.

## Common rules

- Base address: `/api/v1`. Requests and responses are JSON.
- **Money** is whole santim, **quantities** are whole thousandths of a unit, **times** are UTC.
- **Signing in:** `Authorization: Bearer <access token>`. The admin website uses a secure cookie instead.
- **Several roles:** send `X-Active-Role`.
- **Lists** return `items` and `nextCursor`; `limit` is at most 50.
- **Unknown fields are rejected.** Field limits are listed under [Data types](#data-types).
- **Resending safely:** endpoints marked `Idempotency-Key` return the first result again. The same key with different content gives 409 `IDEMPOTENCY_MISMATCH`. Driver updates use `clientEventId` for the same purpose.
- **Fields that depend on the viewer** in `SupplierOrder`: `deliveryCode`, `driverPhone` and `paymentAccounts` are sent only to the customer; `dropOff` is sent to the supplier only after acceptance (DD-05). Before that it sees `dropArea` and `distanceKm`.
- **Changing an order** requires the `version` last seen; otherwise 409 `VERSION_CONFLICT`.

### Errors every endpoint can return

| Status | Meaning |
|---|---|
| 400 | Invalid input |
| 401 | Not signed in, or wrong code |
| 403 | Role not allowed, or account blocked |
| 404 | Not found, or not yours |
| 409 | Conflict with current state |
| 422 | Business rule not met |
| 429 | Too many requests |

```json
{
  "code": "OUT_OF_STOCK",
  "message": "Only 12 quintals are left at this branch.",
  "details": { "offerId": "66f0a1000000000000000001", "available": 12000 },
  "requestId": "req_8f2c"
}
```

The `message` is in the user's language. The app decides what to do from `code`, never from the text.

## Authentication

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **POST** `/auth/otp`<br>Send a login code by SMS | Public | [OtpRequest](#otprequest) | 202 | 429 OTP_TOO_MANY |
| **POST** `/auth/otp/verify`<br>Log in, or register on first use (name and consent then required) | Public | [OtpVerify](#otpverify) | 200 [Tokens](#tokens) | 401 OTP_INVALID<br>429 OTP_TOO_MANY<br>403 ACCOUNT_BLOCKED<br>403 ADMIN_LOGIN_REQUIRED<br>422 REGISTRATION_REQUIRED |
| **POST** `/auth/refresh`<br>Exchange a refresh token | Public | [RefreshRequest](#refreshrequest) | 200 [Tokens](#tokens) | 401 SESSION_REUSED<br>403 ACCOUNT_BLOCKED |
| **POST** `/auth/logout`<br>End this session | Signed in | - | 204 | - |
| **POST** `/auth/admin/login`<br>Administrator and support login | Public | [AdminLogin](#adminlogin) | 200 [User](#user) | 401 OTP_INVALID<br>403 ACCOUNT_BLOCKED |
| **POST** `/auth/admin/refresh`<br>Renew the website session, using its cookie and X-CSRF-Token | Public | - | 200 [User](#user) | 401 SESSION_REUSED<br>403 ACCOUNT_BLOCKED<br>403 CSRF |

## Users

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **GET** `/me`<br>Own profile and roles | Signed in | - | 200 [User](#user) | - |
| **PATCH** `/me`<br>Change name, language or calendar | Signed in | [UserPatch](#userpatch) | 200 [User](#user) | - |
| **DELETE** `/me`<br>Request account deletion | Signed in | - | 202 | 409 IN_USE |
| **GET** `/me/sessions`<br>Signed-in devices | Signed in | - | 200 List of [Session](#session) | - |
| **DELETE** `/me/sessions`<br>Log out of all devices | Signed in | - | 204 | - |
| **PUT** `/me/push-token`<br>Register this phone for push messages | Signed in | [PushToken](#pushtoken) | 204 | - |
| **GET** `/me/addresses`<br>Own addresses | customer | - | 200 List of [Address](#address) | - |
| **POST** `/me/addresses`<br>Add an address | customer | [AddressInput](#addressinput) | 201 [Address](#address) | - |
| **PUT** `/me/addresses/{addressId}`<br>Replace an address | customer | [AddressInput](#addressinput) | 200 [Address](#address) | - |
| **DELETE** `/me/addresses/{addressId}`<br>Remove an address | customer | - | 204 | - |
| **GET** `/me/invitations`<br>Invitations to work for a supplier | Signed in | - | 200 List of [Invitation](#invitation) | - |
| **POST** `/me/invitations/{invitationId}`<br>Accept or decline an invitation | Signed in | [InvitationAnswer](#invitationanswer) | 200 [User](#user) | 409 ALREADY_EXISTS |
| **POST** `/uploads`<br>Get a short-lived upload link | Signed in | [UploadRequest](#uploadrequest) | 201 [UploadTicket](#uploadticket) | - |

## Suppliers

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **GET** `/suppliers`<br>Approved suppliers near a place | Public | Query: `lat`, `lng`, `radiusKm`, `categoryId`, `city` | 200 Page of [PublicLocation](#publiclocation) | - |
| **GET** `/suppliers/{supplierId}`<br>Public supplier page | Public | - | 200 [PublicSupplier](#publicsupplier) | - |
| **POST** `/supplier/profile`<br>Start business registration | Signed in | [SupplierInput](#supplierinput) | 201 [Supplier](#supplier) | 409 TIN_TAKEN<br>409 ALREADY_EXISTS |
| **GET** `/supplier/profile`<br>Own business and verification status | owner | - | 200 [Supplier](#supplier) | - |
| **PUT** `/supplier/profile`<br>Correct details; licence or TIN changes need a new review | owner | [SupplierInput](#supplierinput) | 200 [Supplier](#supplier) | 409 TIN_TAKEN<br>422 INVALID_STATUS |
| **POST** `/supplier/documents`<br>Attach an uploaded document | owner | [DocumentInput](#documentinput) | 201 [Document](#document) | 422 UPLOAD_INVALID<br>422 INVALID_STATUS |
| **GET** `/supplier/documents/{documentId}`<br>Five-minute link to an own document | owner | - | 200 [Link](#link) | - |
| **POST** `/supplier/submit`<br>Send for verification | owner | - | 200 [Supplier](#supplier) | 422 CHECKS_INCOMPLETE<br>422 INVALID_STATUS<br>409 TIN_TAKEN |
| **GET** `/supplier/members`<br>Staff and drivers | owner | - | 200 List of [Member](#member) | - |
| **POST** `/supplier/members`<br>Invite staff or a driver by phone; they must accept in the app | owner | [StaffInvite](#staffinvite) | 201 [Member](#member) | 409 ALREADY_EXISTS |
| **DELETE** `/supplier/members/{memberId}`<br>Remove access or withdraw an invitation | owner | - | 204 | 409 IN_USE |
| **GET** `/supplier/drivers`<br>People who can deliver | owner, staff | - | 200 List of [Driver](#driver) | - |
| **GET** `/supplier/vehicles`<br>Vehicles | owner, staff | - | 200 List of [Vehicle](#vehicle) | - |
| **POST** `/supplier/vehicles`<br>Add a vehicle | owner | [VehicleInput](#vehicleinput) | 201 [Vehicle](#vehicle) | 409 ALREADY_EXISTS |
| **PUT** `/supplier/vehicles/{vehicleId}`<br>Change a vehicle | owner | [VehicleInput](#vehicleinput) | 200 [Vehicle](#vehicle) | 409 ALREADY_EXISTS |
| **DELETE** `/supplier/vehicles/{vehicleId}`<br>Deactivate a vehicle | owner | - | 204 | 409 IN_USE |
| **GET** `/supplier/reports/sales`<br>Sales by period | owner | Query: `from`, `to`, `groupBy` | 200 [Report](#report) | - |

## Supplier locations

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **GET** `/supplier/locations`<br>Own branches | owner, staff | - | 200 List of [Location](#location) | - |
| **POST** `/supplier/locations`<br>Add a branch | owner | [LocationInput](#locationinput) | 201 [Location](#location) | 422 INVALID_STATUS |
| **PUT** `/supplier/locations/{locationId}`<br>Change a branch; moving the pin needs a new check | owner | [LocationInput](#locationinput) | 200 [Location](#location) | 422 INVALID_STATUS |
| **DELETE** `/supplier/locations/{locationId}`<br>Deactivate a branch | owner | - | 204 | 409 IN_USE<br>422 INVALID_STATUS |

## Categories

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **GET** `/categories`<br>All active categories | Public | - | 200 List of [Category](#category) | - |
| **GET** `/admin/categories`<br>All categories, also deactivated ones | admin | - | 200 List of [Category](#category) | - |
| **POST** `/admin/categories`<br>Add a category | admin | [CategoryInput](#categoryinput) | 201 [Category](#category) | 409 ALREADY_EXISTS |
| **PUT** `/admin/categories/{categoryId}`<br>Change a category | admin | [CategoryInput](#categoryinput) | 200 [Category](#category) | 409 IN_USE |
| **DELETE** `/admin/categories/{categoryId}`<br>Deactivate a category | admin | - | 204 | 409 IN_USE |

## Products

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **GET** `/products`<br>Search standard items | Public | Query: `q`, `categoryId`, `supplierId`, `city`, `minRating`, `availableOnly`, `sort`, `lat`, `lng` | 200 Page of [ProductCard](#productcard) | - |
| **GET** `/products/{productId}`<br>Item details | Public | - | 200 [Product](#product) | - |
| **GET** `/products/{productId}/offers`<br>Compare offers by delivered price for a quantity and place | Public | Query: `qty` (required), `unit` (required), `lat`, `lng` | 200 Page of [OfferComparison](#offercomparison) | - |
| **GET** `/supplier/products`<br>Find a standard item to sell, or list own proposals | owner, staff | Query: `q`, `categoryId`, `mine` | 200 Page of [Product](#product) | - |
| **POST** `/supplier/products/proposals`<br>Propose a missing item | owner, staff | [ProductInput](#productinput) | 201 [Product](#product) | 409 ALREADY_EXISTS<br>422 UPLOAD_INVALID |
| **GET** `/admin/products`<br>Standard items and proposals | admin | Query: `q`, `categoryId`, `status` | 200 Page of [Product](#product) | - |
| **POST** `/admin/products`<br>Add a standard item | admin | [ProductInput](#productinput) | 201 [Product](#product) | 409 ALREADY_EXISTS<br>422 UPLOAD_INVALID |
| **PUT** `/admin/products/{productId}`<br>Change a standard item | admin | [ProductInput](#productinput) | 200 [Product](#product) | 409 ALREADY_EXISTS<br>409 IN_USE<br>422 INVALID_STATUS<br>422 UPLOAD_INVALID |
| **DELETE** `/admin/products/{productId}`<br>Deactivate a standard item | admin | - | 204 | 409 IN_USE |
| **POST** `/admin/products/{productId}/decision`<br>Approve, reject or merge a proposal | admin | [ProductDecision](#productdecision) | 200 [Product](#product) | 422 INVALID_STATUS |
| **GET** `/supplier/offers`<br>Own offers | owner, staff | Query: `locationId`, `state` | 200 Page of [Offer](#offer) | - |
| **POST** `/supplier/offers`<br>Sell an item at a branch | owner, staff | [OfferInput](#offerinput) | 201 [Offer](#offer) | 409 ALREADY_EXISTS<br>422 LICENCE_NEEDED<br>422 INVALID_STATUS |
| **GET** `/supplier/offers/{offerId}`<br>One own offer | owner, staff | - | 200 [Offer](#offer) | - |
| **PATCH** `/supplier/offers/{offerId}`<br>Change price or terms; a new price counts as confirmed | owner, staff | [OfferPatch](#offerpatch) | 200 [Offer](#offer) | 422 INVALID_STATUS<br>422 LICENCE_NEEDED |
| **POST** `/supplier/offers/confirm-prices`<br>Confirm unchanged prices, all or selected | owner, staff | [ConfirmPrices](#confirmprices) | 200 [ConfirmResult](#confirmresult) | - |
| **POST** `/admin/offers/{offerId}/visibility`<br>Hide or show an offer | admin | [HideInput](#hideinput) | 200 [Offer](#offer) | - |

## Inventory

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **GET** `/supplier/inventory`<br>Stock by branch | owner, staff | Query: `locationId`, `lowOnly` | 200 Page of [Stock](#stock) | - |
| **POST** `/supplier/inventory/{offerId}/adjustments`<br>Add or remove stock with a reason | owner, staff | [StockAdjust](#stockadjust)<br>Needs `Idempotency-Key` | 200 [Stock](#stock) | 422 BELOW_RESERVED<br>422 INVALID_STATUS<br>409 IDEMPOTENCY_MISMATCH |
| **GET** `/supplier/inventory/{offerId}/history`<br>Every stock change | owner, staff | - | 200 Page of [StockChange](#stockchange) | - |

## Cart

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **GET** `/cart`<br>Cart at current prices | customer | - | 200 [Cart](#cart) | - |
| **POST** `/cart/items`<br>Add an offer; repeats add to the quantity | customer | [CartItemInput](#cartiteminput) | 200 [Cart](#cart) | 422 SUPPLIER_UNAVAILABLE |
| **PATCH** `/cart/items/{itemId}`<br>Change a quantity | customer | [CartQty](#cartqty) | 200 [Cart](#cart) | - |
| **DELETE** `/cart/items/{itemId}`<br>Remove an item | customer | - | 200 [Cart](#cart) | - |

## Checkout

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **POST** `/checkout/quote`<br>Calculate the full price; creates nothing | customer | [QuoteRequest](#quoterequest) | 200 [Quote](#quote) | 422 PRICE_EXPIRED<br>409 OUT_OF_STOCK<br>422 SUPPLIER_UNAVAILABLE<br>422 WINDOW_NOT_ALLOWED<br>422 CASH_LIMIT |
| **POST** `/checkout`<br>Place the order exactly as quoted | customer | [CheckoutRequest](#checkoutrequest)<br>Needs `Idempotency-Key` | 201 [Order](#order) | 409 QUOTE_CHANGED<br>409 OUT_OF_STOCK<br>422 PRICE_EXPIRED<br>422 CASH_LIMIT<br>422 SUPPLIER_UNAVAILABLE<br>422 WINDOW_NOT_ALLOWED<br>409 IDEMPOTENCY_MISMATCH |

## Orders

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **GET** `/orders`<br>Own orders | customer | Query: `status` | 200 Page of [Order](#order) | - |
| **GET** `/orders/{orderId}`<br>Order with every supplier part | customer, support, admin | - | 200 [Order](#order) | - |
| **POST** `/orders/{orderId}/reorder`<br>Copy items into the cart at current prices | customer | - | 200 [Cart](#cart) | - |

## Supplier orders

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **GET** `/supplier-orders`<br>Orders for own branches | owner, staff | Query: `locationId`, `status`, `state` | 200 Page of [SupplierOrder](#supplierorder) | - |
| **GET** `/supplier-orders/{supplierOrderId}`<br>One supplier order | customer, owner, staff, support, admin | - | 200 [SupplierOrder](#supplierorder) | - |
| **POST** `/supplier-orders/{supplierOrderId}/accept`<br>Accept | owner, staff | [VersionOnly](#versiononly) | 200 [SupplierOrder](#supplierorder) | 409 VERSION_CONFLICT<br>422 INVALID_STATUS |
| **POST** `/supplier-orders/{supplierOrderId}/reject`<br>Reject with a reason | owner, staff | [VersionReason](#versionreason) | 200 [SupplierOrder](#supplierorder) | 409 VERSION_CONFLICT<br>422 INVALID_STATUS |
| **POST** `/supplier-orders/{supplierOrderId}/revise`<br>Send the one allowed revised quote | owner, staff | [RevisionInput](#revisioninput) | 200 [SupplierOrder](#supplierorder) | 409 VERSION_CONFLICT<br>422 INVALID_STATUS<br>422 REVISION_USED |
| **POST** `/supplier-orders/{supplierOrderId}/revision-answer`<br>Accept or decline the revised quote | customer | [RevisionAnswer](#revisionanswer) | 200 [SupplierOrder](#supplierorder) | 409 VERSION_CONFLICT<br>422 INVALID_STATUS<br>409 OUT_OF_STOCK<br>422 CASH_LIMIT |
| **POST** `/supplier-orders/{supplierOrderId}/prepare`<br>Start preparing | owner, staff | [VersionOnly](#versiononly) | 200 [SupplierOrder](#supplierorder) | 409 VERSION_CONFLICT<br>422 INVALID_STATUS |
| **POST** `/supplier-orders/{supplierOrderId}/ready`<br>Goods are ready | owner, staff | [VersionOnly](#versiononly) | 200 [SupplierOrder](#supplierorder) | 409 VERSION_CONFLICT<br>422 INVALID_STATUS |
| **POST** `/supplier-orders/{supplierOrderId}/cancel`<br>Cancel; after preparation starts, a customer call only asks the supplier | customer, admin | [VersionReason](#versionreason) | 200 [SupplierOrder](#supplierorder) | 409 VERSION_CONFLICT<br>422 INVALID_STATUS |
| **POST** `/supplier-orders/{supplierOrderId}/cancel-answer`<br>Agree to or refuse a cancellation request | owner, staff | [Decision](#decision) | 200 [SupplierOrder](#supplierorder) | 409 VERSION_CONFLICT<br>422 INVALID_STATUS |
| **POST** `/supplier-orders/{supplierOrderId}/pickup`<br>Hand over goods to a customer who collects | owner, staff | [PickupDone](#pickupdone) | 200 [SupplierOrder](#supplierorder) | 409 VERSION_CONFLICT<br>422 INVALID_STATUS<br>422 CODE_INVALID |
| **POST** `/supplier-orders/{supplierOrderId}/return`<br>After a failed delivery: take back goods, then retry or cancel | owner, staff | [ReturnInput](#returninput) | 200 [SupplierOrder](#supplierorder) | 409 VERSION_CONFLICT<br>422 INVALID_STATUS<br>409 OUT_OF_STOCK<br>422 WINDOW_NOT_ALLOWED |

## Payments

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **GET** `/supplier-orders/{supplierOrderId}/payments`<br>Payments for an order | customer, owner, staff, support, admin | - | 200 List of [Payment](#payment) | - |
| **POST** `/supplier-orders/{supplierOrderId}/payments`<br>Record a payment made on delivery | customer, owner, staff, driver | [PaymentInput](#paymentinput)<br>Needs `Idempotency-Key` | 201 [Payment](#payment) | 422 REFERENCE_REQUIRED<br>409 REFERENCE_USED<br>422 OVER_AMOUNT_DUE<br>422 INVALID_STATUS<br>409 IDEMPOTENCY_MISMATCH |
| **POST** `/payments/{paymentId}/confirmation`<br>Supplier confirms or disputes receipt | owner, staff | [PaymentAnswer](#paymentanswer) | 200 [Payment](#payment) | 422 INVALID_STATUS |
| **GET** `/supplier/refunds`<br>Refunds this supplier must pay | owner | - | 200 Page of [Refund](#refund) | - |
| **GET** `/refunds`<br>Refunds this customer receives | customer | - | 200 Page of [Refund](#refund) | - |
| **POST** `/refunds/{refundId}/proof`<br>Supplier records the refund payment | owner | [RefundProof](#refundproof) | 200 [Refund](#refund) | 422 INVALID_STATUS<br>409 REFERENCE_USED<br>422 UPLOAD_INVALID |
| **POST** `/refunds/{refundId}/confirmation`<br>Customer confirms receipt | customer | [PaymentAnswer](#paymentanswer) | 200 [Refund](#refund) | 422 INVALID_STATUS |

## Deliveries

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **POST** `/supplier-orders/{supplierOrderId}/delivery`<br>Assign or change driver and vehicle | owner, staff | [AssignInput](#assigninput) | 200 [Delivery](#delivery) | 422 INVALID_STATUS |
| **GET** `/deliveries`<br>Assigned deliveries | driver | Query: `state` | 200 Page of [Delivery](#delivery) | - |
| **GET** `/deliveries/{deliveryId}`<br>Delivery details | driver, owner, staff, support, admin | - | 200 [Delivery](#delivery) | - |
| **POST** `/deliveries/{deliveryId}/events`<br>Update status; safe to resend | driver, owner, staff | [DeliveryEvent](#deliveryevent) | 200 [Delivery](#delivery) | 422 INVALID_STATUS |
| **POST** `/deliveries/{deliveryId}/complete`<br>Counted quantities, proof and payments in one step; safe to resend | driver, owner, staff | [DeliveryComplete](#deliverycomplete) | 200 [Delivery](#delivery) | 422 INVALID_STATUS<br>422 CODE_INVALID<br>409 REFERENCE_USED<br>422 REFERENCE_REQUIRED<br>422 OVER_AMOUNT_DUE |
| **POST** `/deliveries/{deliveryId}/fail`<br>Record a failed delivery; safe to resend | driver, owner, staff | [DeliveryFail](#deliveryfail) | 200 [Delivery](#delivery) | 422 INVALID_STATUS |
| **POST** `/deliveries/{deliveryId}/customer-answer`<br>Customer agrees or disagrees when no code was used | customer | [DeliveryAnswer](#deliveryanswer) | 200 [Delivery](#delivery) | 422 INVALID_STATUS |

## Reviews

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **GET** `/suppliers/{supplierId}/reviews`<br>Public reviews | Public | - | 200 Page of [Review](#review) | - |
| **POST** `/supplier-orders/{supplierOrderId}/review`<br>Review a completed order, once | customer | [ReviewInput](#reviewinput) | 201 [Review](#review) | 409 ALREADY_EXISTS<br>422 INVALID_STATUS |
| **PUT** `/supplier/reviews/{reviewId}/reply`<br>Answer a review | owner | [Reply](#reply) | 200 [Review](#review) | - |
| **GET** `/admin/reviews`<br>All reviews, also hidden ones | admin | - | 200 Page of [Review](#review) | - |
| **POST** `/admin/reviews/{reviewId}/visibility`<br>Hide or show a review | admin | [HideInput](#hideinput) | 200 [Review](#review) | - |

## Complaints

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **GET** `/complaints`<br>Complaints visible to this role | customer, owner, staff, support, admin | Query: `status` | 200 Page of [Complaint](#complaint) | - |
| **POST** `/complaints`<br>Open a complaint | customer | [ComplaintInput](#complaintinput) | 201 [Complaint](#complaint) | 422 WINDOW_CLOSED<br>422 UPLOAD_INVALID |
| **GET** `/complaints/{complaintId}`<br>Complaint with messages | customer, owner, staff, support, admin | - | 200 [Complaint](#complaint) | - |
| **POST** `/complaints/{complaintId}/messages`<br>Add a message or evidence | customer, owner, staff, support, admin | [MessageInput](#messageinput) | 200 [Complaint](#complaint) | 422 INVALID_STATUS |
| **POST** `/complaints/{complaintId}/decision`<br>Decide the outcome | admin | [ComplaintDecision](#complaintdecision) | 200 [Complaint](#complaint) | 422 INVALID_STATUS<br>422 REFUND_TOO_LARGE |

## Notifications

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **GET** `/notifications`<br>Own messages | Signed in | - | 200 Page of [Notification](#notification) | - |
| **POST** `/notifications/{notificationId}/read`<br>Mark as read | Signed in | - | 204 | - |
| **POST** `/notifications/read-all`<br>Mark all as read | Signed in | - | 204 | - |

## Administration

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **GET** `/admin/dashboard`<br>Items needing attention | admin, support | - | 200 [Dashboard](#dashboard) | - |
| **GET** `/admin/suppliers`<br>Suppliers by status | admin, support | Query: `status`, `q`, `locationCheck` | 200 Page of [Supplier](#supplier) | - |
| **GET** `/admin/suppliers/{supplierId}`<br>Everything needed to verify a supplier | admin, support | - | 200 [SupplierFile](#supplierfile) | - |
| **POST** `/admin/suppliers/{supplierId}/locations/{locationId}/confirm`<br>Confirm the pin of a new or moved branch | admin | [Evidence](#evidence) | 200 [Location](#location) | 422 INVALID_STATUS |
| **GET** `/admin/suppliers/{supplierId}/documents/{documentId}`<br>Five-minute link to a document; always audited | admin | - | 200 [Link](#link) | - |
| **POST** `/admin/suppliers/{supplierId}/decision`<br>Approve, reject, suspend or restore | admin | [SupplierDecision](#supplierdecision) | 200 [Supplier](#supplier) | 422 INVALID_STATUS<br>422 CHECKS_INCOMPLETE<br>409 TIN_TAKEN |
| **GET** `/admin/users`<br>Search users | admin, support | Query: `q`, `role` | 200 Page of [User](#user) | - |
| **PATCH** `/admin/users/{userId}`<br>Block or unblock | admin | [UserAdminPatch](#useradminpatch) | 200 [User](#user) | - |
| **POST** `/admin/staff`<br>Create a support or administrator account | admin | [StaffAccount](#staffaccount) | 201 [StaffCreated](#staffcreated) | 409 ALREADY_EXISTS |
| **GET** `/admin/orders`<br>All orders | admin, support | Query: `status`, `q`, `from`, `to` | 200 Page of [Order](#order) | - |
| **GET** `/admin/payments`<br>Payments to check | admin, support | Query: `status`, `flag` | 200 Page of [Payment](#payment) | - |
| **POST** `/admin/payments/{paymentId}/decision`<br>Settle a disputed payment | admin | [PaymentDecision](#paymentdecision) | 200 [Payment](#payment) | 422 INVALID_STATUS |
| **GET** `/admin/refunds`<br>All refunds | admin, support | Query: `status` | 200 Page of [Refund](#refund) | - |
| **POST** `/admin/refunds`<br>Create a refund request | admin, support | [RefundInput](#refundinput)<br>Needs `Idempotency-Key` | 201 [Refund](#refund) | 422 REFUND_TOO_LARGE |
| **POST** `/admin/refunds/{refundId}/decision`<br>Approve or decline | admin | [Decision](#decision) | 200 [Refund](#refund) | 422 INVALID_STATUS<br>422 REFUND_TOO_LARGE |
| **GET** `/admin/deliveries`<br>All deliveries | admin, support | Query: `status` | 200 Page of [Delivery](#delivery) | - |
| **POST** `/admin/assisted-orders/otp`<br>Send the caller a confirmation code | admin, support | [AssistedStart](#assistedstart) | 202 | 429 OTP_TOO_MANY |
| **POST** `/admin/assisted-orders/quote`<br>Calculate the price for a caller; creates nothing | admin, support | [AssistedQuote](#assistedquote) | 200 [Quote](#quote) | 422 PRICE_EXPIRED<br>409 OUT_OF_STOCK<br>422 SUPPLIER_UNAVAILABLE<br>422 WINDOW_NOT_ALLOWED<br>422 CASH_LIMIT |
| **POST** `/admin/assisted-orders`<br>Place an order for a caller | admin, support | [AssistedOrder](#assistedorder)<br>Needs `Idempotency-Key` | 201 [Order](#order) | 401 OTP_INVALID<br>409 QUOTE_CHANGED<br>409 OUT_OF_STOCK<br>422 PRICE_EXPIRED<br>422 CASH_LIMIT<br>422 SUPPLIER_UNAVAILABLE<br>422 WINDOW_NOT_ALLOWED<br>409 IDEMPOTENCY_MISMATCH |
| **GET** `/admin/reports/{reportName}`<br>Named report | admin | Query: `from`, `to` | 200 [Report](#report) | - |
| **GET** `/admin/settings`<br>Business settings | admin | - | 200 List of [Setting](#setting) | - |
| **PUT** `/admin/settings/{key}`<br>Change a setting with a reason | admin | [SettingInput](#settinginput) | 200 [Setting](#setting) | - |
| **GET** `/admin/truck-rules`<br>Truck hours | admin | - | 200 List of [TruckRule](#truckrule) | - |
| **POST** `/admin/truck-rules`<br>Add truck hours with their source | admin | [TruckRuleInput](#truckruleinput) | 201 [TruckRule](#truckrule) | - |
| **DELETE** `/admin/truck-rules/{ruleId}`<br>Remove a rule | admin | - | 204 | - |
| **GET** `/admin/audit-logs`<br>Audit log | admin | Query: `actorId`, `targetType`, `targetId`, `from`, `to` | 200 Page of [AuditEntry](#auditentry) | - |

## System

| Method and URL | Who | Request | Success | Specific errors |
|---|---|---|---|---|
| **GET** `/health`<br>Service health | Public | - | 200 [Health](#health) | - |

## Data types

### Error

- `code`: text 1-60 chars
- `message`: text 1-500 chars
- `fields` (optional): list of [FieldError](#fielderror)
- `details` (optional): object
- `requestId`: text 1-60 chars

### FieldError

- `path`: text 1-200 chars
- `message`: text 1-300 chars

### Text

- `en`: text 1-300 chars
- `am`: text 1-300 chars
- `om` (optional): text 1-300 chars

### Pin

- `lat`: latitude 3-15
- `lng`: longitude 32-48.5

### OtpRequest

- `phone`: mobile phone

### OtpVerify

- `phone`: mobile phone
- `code`: text 6-6 chars
- `name` (optional): text 2-80 chars
- `consentVersion` (optional): text 1-20 chars
- `device` (optional): text 1-120 chars

### RefreshRequest

- `refreshToken`: text 32-512 chars

### AdminLogin

- `phone`: mobile phone
- `password`: text 12-128 chars
- `totp`: text 6-6 chars

### Tokens

- `accessToken`: text 1-4000 chars
- `refreshToken`: text 32-512 chars
- `expiresIn`: whole number
- `user`: [User](#user)

### Role

- `role`: `customer` `supplier_owner` `supplier_staff` `driver` `support` `admin`
- `supplierId` (optional): ID
- `locationIds` (optional): list of ID

### User

- `id`: ID
- `phone`: text 1-20 chars
- `name`: text 2-80 chars
- `language`: `en` `am`
- `calendar`: `ETHIOPIAN` `GREGORIAN`
- `roles`: list of [Role](#role)
- `status`: `ACTIVE` `BLOCKED` `DELETED`

### UserPatch

- `name` (optional): text 2-80 chars
- `language` (optional): `en` `am`
- `calendar` (optional): `ETHIOPIAN` `GREGORIAN`

### Session

- `id`: ID
- `device`: text 0-120 chars
- `lastUsedAt`: time
- `current`: yes/no

### PushToken

- `token`: text 10-500 chars
- `platform`: `ANDROID` `IOS`

### Access

- `roadType`: `ASPHALT` `COBBLESTONE` `GRAVEL` `DIRT`
- `maxVehicleClass`: `PICKUP` `LIGHT` `MEDIUM` `HEAVY`
- `unloadingHelp`: yes/no

### AddressInput

- `label`: text 1-40 chars
- `city`: text 1-80 chars
- `landmark`: text 2-200 chars
- `phone`: mobile phone
- `pin`: [Pin](#pin)
- `region` (optional): text 1-80 chars
- `subCity` (optional): text 1-80 chars
- `woreda` (optional): text 1-40 chars
- `kebele` (optional): text 1-40 chars
- `street` (optional): text 1-120 chars
- `houseNo` (optional): text 1-40 chars
- `directions` (optional): text 1-500 chars
- `access` (optional): [Access](#access)

### Address

- `id`: ID
- `address`: [AddressInput](#addressinput)

### Licence

- `number`: text 3-60 chars
- `categories`: list of text 1-80 chars (1-30)
- `expiresAt`: date

### SupplierInput

- `legalName`: text 2-150 chars
- `tradeName`: text 2-150 chars
- `tin`: 10 digits
- `vatRegistered`: yes/no
- `licence`: [Licence](#licence)
- `paymentAccounts` (optional): list of [PaymentAccount](#paymentaccount) (0-10)

### PaymentAccount

- `method`: `BANK_TRANSFER` `TELEBIRR`
- `provider`: text 1-80 chars
- `accountName`: text 1-120 chars
- `accountNumber`: text 4-40 chars

### Supplier

- `id`: ID
- `profile`: [SupplierInput](#supplierinput)
- `status`: `DRAFT` `SUBMITTED` `UNDER_REVIEW` `CHANGES_NEEDED` `APPROVED` `REJECTED` `SUSPENDED`
- `documents`: list of [Document](#document)
- `lastReason` (optional): text 1-1000 chars

### Document

- `id`: ID
- `type`: `TRADE_LICENCE` `TIN_CERTIFICATE` `SHOP_PHOTO` `OTHER`
- `uploadedAt`: time

### DocumentInput

- `type`: `TRADE_LICENCE` `TIN_CERTIFICATE` `SHOP_PHOTO` `OTHER`
- `uploadId`: ID

### PublicSupplier

- `id`: ID
- `tradeName`: text 1-150 chars
- `verifiedAt`: time
- `ratingAverageBp`: whole number
- `ratingCount`: whole number
- `locations`: list of [PublicLocation](#publiclocation)

### PublicLocation

- `id`: ID
- `supplierId`: ID
- `supplierName`: text 1-150 chars
- `name`: text 1-120 chars
- `pin`: [Pin](#pin)
- `openNow`: yes/no
- `hours`: list of [OpenHours](#openhours)
- `distanceKm` (optional): whole number

### OpenHours

- `weekday`: whole number 0-6
- `from`: whole number 0-1440
- `to`: whole number 0-1440

### FeeClass

- `vehicleClass`: `PICKUP` `LIGHT` `MEDIUM` `HEAVY`
- `base`: santim, 0 or more
- `perKm`: santim, 0 or more
- `unloading`: santim, 0 or more
- `capacityKg`: whole number 1-60000
- `capacityLitres`: whole number 1-60000

### LocationInput

- `name`: text 1-120 chars
- `phone`: text 7-20 chars
- `address`: [BranchAddress](#branchaddress)
- `pin`: [Pin](#pin)
- `hours`: list of [OpenHours](#openhours) (1-21)
- `deliveryEnabled`: yes/no
- `maxKm`: whole number 0-1000
- `feeClasses`: list of [FeeClass](#feeclass) (0-4)

### BranchAddress

- `city`: text 1-80 chars
- `landmark`: text 2-200 chars
- `subCity` (optional): text 1-80 chars
- `woreda` (optional): text 1-40 chars
- `directions` (optional): text 1-500 chars

### Location

- `id`: ID
- `location`: [LocationInput](#locationinput)
- `pinVerified`: yes/no
- `active`: yes/no

### StaffInvite

- `phone`: mobile phone
- `role`: `supplier_staff` `driver`
- `locationIds` (optional): list of ID

### Member

- `id`: ID
- `name` (optional): text 1-80 chars
- `phone`: text 1-20 chars
- `roles`: list of `supplier_staff` `driver` (1-2)
- `locationIds`: list of ID
- `status`: `INVITED` `ACTIVE`

### Invitation

- `id`: ID
- `supplierName`: text 1-150 chars
- `role`: `supplier_staff` `driver`
- `expiresAt`: time

### InvitationAnswer

- `accept`: yes/no

### VehicleInput

- `plate`: text 3-20 chars
- `vehicleClass`: `PICKUP` `LIGHT` `MEDIUM` `HEAVY`
- `capacityKg`: whole number 1-60000
- `capacityLitres`: whole number 1-60000

### Vehicle

- `id`: ID
- `vehicle`: [VehicleInput](#vehicleinput)
- `active`: yes/no

### CategoryInput

- `name`: [Text](#text)
- `parentId` (optional): ID
- `comparisonUnit`: `QUINTAL` `BAG_50KG` `KG` `BAR` `M3` `TRUCKLOAD` `PIECE` `SHEET` `METRE` `M2` `LITRE` `ROLL`
- `sellingUnits`: list of `QUINTAL` `BAG_50KG` `KG` `BAR` `M3` `TRUCKLOAD` `PIECE` `SHEET` `METRE` `M2` `LITRE` `ROLL` (1-12)
- `priceValidHours`: whole number 1-720
- `nonCashOnly`: yes/no
- `requiredLicence` (optional): list of text 1-60 chars (0-10)
- `sortOrder`: whole number 0-10000
- `active`: yes/no

### Category

- `id`: ID
- `slug`: text 1-80 chars
- `category`: [CategoryInput](#categoryinput)

### ProductInput

- `categoryId`: ID
- `name`: [Text](#text)
- `description` (optional): [Text](#text)
- `brand` (optional): text 1-80 chars
- `attributes`: object
- `searchWords` (optional): list of text 1-60 chars (0-30)
- `imageUploadIds` (optional): list of ID (0-6)

### Product

- `id`: ID
- `product`: [ProductInput](#productinput)
- `status`: `ACTIVE` `PROPOSED` `RETIRED`
- `imageUrls`: list of link
- `reason` (optional): text 1-500 chars
- `mergedIntoId` (optional): ID

### ProductCard

- `id`: ID
- `name`: [Text](#text)
- `imageUrl` (optional): link
- `offerCount`: whole number
- `fromPrice` (optional): santim, above 0
- `unit`: `QUINTAL` `BAG_50KG` `KG` `BAR` `M3` `TRUCKLOAD` `PIECE` `SHEET` `METRE` `M2` `LITRE` `ROLL`

### ProductDecision

- `decision`: `APPROVE` `REJECT` `MERGE`
- `mergeIntoId` (optional): ID
- `reason` (optional): text 1-500 chars

### OfferInput

- `productId`: ID
- `locationId`: ID
- `unit`: `QUINTAL` `BAG_50KG` `KG` `BAR` `M3` `TRUCKLOAD` `PIECE` `SHEET` `METRE` `M2` `LITRE` `ROLL`
- `comparisonFactor`: thousandths, above 0
- `price`: santim, above 0
- `vatRateBp`: 0 or 1500
- `minQty`: thousandths, above 0
- `stepQty`: thousandths, above 0
- `weightGramsPerUnit`: whole number 1-60000000
- `volumeLitresPerUnit`: whole number 0-60000
- `stockMode`: `COUNTED` `CONFIRM_ON_ORDER`
- `openingStock` (optional): thousandths, 0 or more
- `lowStock` (optional): thousandths, 0 or more

### OfferPatch

- `price` (optional): santim, above 0
- `vatRateBp` (optional): 0 or 1500
- `minQty` (optional): thousandths, above 0
- `stepQty` (optional): thousandths, above 0
- `comparisonFactor` (optional): thousandths, above 0
- `weightGramsPerUnit` (optional): whole number 1-60000000
- `volumeLitresPerUnit` (optional): whole number 0-60000
- `stockMode` (optional): `COUNTED` `CONFIRM_ON_ORDER`
- `lowStock` (optional): thousandths, 0 or more
- `active` (optional): yes/no

### Offer

- `id`: ID
- `offer`: [OfferInput](#offerinput)
- `productName`: [Text](#text)
- `comparisonUnit`: `QUINTAL` `BAG_50KG` `KG` `BAR` `M3` `TRUCKLOAD` `PIECE` `SHEET` `METRE` `M2` `LITRE` `ROLL`
- `confirmedAt`: time
- `validUntil`: time
- `active`: yes/no
- `hidden`: yes/no
- `hiddenReason` (optional): text 1-500 chars
- `stock` (optional): [StockCount](#stockcount)

### ConfirmPrices

- `locationId`: ID
- `offerIds` (optional): list of ID (1-500)

### ConfirmResult

- `confirmed`: whole number
- `validUntilEarliest` (optional): time

### OfferComparison

- `offerId`: ID
- `supplierId`: ID
- `supplierName`: text 1-150 chars
- `locationId`: ID
- `locationName`: text 1-120 chars
- `distanceKm` (optional): whole number
- `ratingAverageBp`: whole number
- `ratingCount`: whole number
- `qty`: thousandths, above 0
- `minQty`: thousandths, above 0
- `stepQty`: thousandths, above 0
- `unit`: `QUINTAL` `BAG_50KG` `KG` `BAR` `M3` `TRUCKLOAD` `PIECE` `SHEET` `METRE` `M2` `LITRE` `ROLL`
- `unitPrice`: santim, above 0
- `comparisonPrice`: santim, above 0
- `vatRateBp`: 0 or 1500
- `deliveryFee` (optional): santim, 0 or more
- `deliveredTotal` (optional): santim, 0 or more
- `deliveryIsEstimate`: yes/no
- `confirmedAt`: time
- `orderable`: yes/no
- `reason` (optional): `PRICE_EXPIRED` `OUT_OF_STOCK` `NO_DELIVERY` `BELOW_MINIMUM`

### StockCount

- `onHand`: thousandths, 0 or more
- `reserved`: thousandths, 0 or more
- `available`: thousandths, 0 or more
- `lowStock`: thousandths, 0 or more

### Stock

- `offerId`: ID
- `productName`: [Text](#text)
- `unit`: `QUINTAL` `BAG_50KG` `KG` `BAR` `M3` `TRUCKLOAD` `PIECE` `SHEET` `METRE` `M2` `LITRE` `ROLL`
- `count`: [StockCount](#stockcount)

### StockAdjust

- `onHandDelta`: thousandths, may be negative
- `reason`: text 2-200 chars

### StockChange

- `id`: ID
- `type`: `OPENING` `ADJUST` `RESERVE` `RELEASE` `DISPATCH` `RETURN`
- `onHandDelta`: thousandths, may be negative
- `reservedDelta`: thousandths, may be negative
- `reason` (optional): text 1-200 chars
- `byName` (optional): text 1-120 chars
- `at`: time

### CartItemInput

- `offerId`: ID
- `qty`: thousandths, above 0

### CartQty

- `qty`: thousandths, above 0

### CartLine

- `itemId`: ID
- `offerId`: ID
- `name`: [Text](#text)
- `qty`: thousandths, above 0
- `unit`: `QUINTAL` `BAG_50KG` `KG` `BAR` `M3` `TRUCKLOAD` `PIECE` `SHEET` `METRE` `M2` `LITRE` `ROLL`
- `unitPrice`: santim, above 0
- `lineTotal`: santim, 0 or more
- `minQty`: thousandths, above 0
- `stepQty`: thousandths, above 0
- `problem` (optional): `PRICE_EXPIRED` `OUT_OF_STOCK` `BELOW_MINIMUM` `UNAVAILABLE`

### CartGroup

- `locationId`: ID
- `supplierId`: ID
- `supplierName`: text 1-150 chars
- `locationName`: text 1-120 chars
- `deliveryOffered`: yes/no
- `hours`: list of [OpenHours](#openhours)
- `lines`: list of [CartLine](#cartline)
- `subtotal`: santim, 0 or more

### Cart

- `groups`: list of [CartGroup](#cartgroup)
- `total`: santim, 0 or more

### GroupChoice

- `locationId`: ID
- `method`: `DELIVERY` `PICKUP`
- `windowStart`: time
- `windowEnd`: time
- `paymentMethod`: `CASH` `BANK_TRANSFER` `TELEBIRR`
- `plannedCash` (optional): santim, 0 or more

### QuoteRequest

- `addressId` (optional): ID
- `groups`: list of [GroupChoice](#groupchoice) (1-20)

### QuoteGroup

- `locationId`: ID
- `supplierName`: text 1-150 chars
- `method`: `DELIVERY` `PICKUP`
- `lines`: list of [CartLine](#cartline)
- `distanceKm` (optional): whole number
- `vehicleClass` (optional): `PICKUP` `LIGHT` `MEDIUM` `HEAVY`
- `trips`: whole number 0-100
- `deliveryFee`: santim, 0 or more
- `deliveryIsEstimate`: yes/no
- `items`: santim, 0 or more
- `vat`: santim, 0 or more
- `total`: santim, 0 or more
- `cashAllowed`: santim, 0 or more

### Quote

- `quoteHash`: text 64-64 chars
- `groups`: list of [QuoteGroup](#quotegroup)
- `total`: santim, 0 or more
- `warnings`: list of text 1-200 chars

### CheckoutRequest

- `quoteHash`: text 64-64 chars
- `request`: [QuoteRequest](#quoterequest)

### Order

- `id`: ID
- `number`: text 1-40 chars
- `status`: `AWAITING_CONFIRMATION` `IN_PROGRESS` `PARTLY_DELIVERED` `COMPLETED` `CANCELLED`
- `total`: santim, 0 or more
- `address` (optional): [AddressInput](#addressinput)
- `supplierOrders`: list of [SupplierOrder](#supplierorder)
- `createdAt`: time
- `customerName` (optional): text 1-80 chars
- `customerPhone` (optional): text 1-20 chars
- `assisted` (optional): yes/no

### OrderItem

- `offerId`: ID
- `name`: [Text](#text)
- `unit`: `QUINTAL` `BAG_50KG` `KG` `BAR` `M3` `TRUCKLOAD` `PIECE` `SHEET` `METRE` `M2` `LITRE` `ROLL`
- `qty`: thousandths, above 0
- `unitPrice`: santim, above 0
- `vatRateBp`: 0 or 1500
- `lineTotal`: santim, 0 or more
- `deliveredQty` (optional): thousandths, 0 or more

### SupplierOrder

- `id`: ID
- `orderId`: ID
- `number`: text 1-40 chars
- `status`: `PENDING_SUPPLIER` `REVISED` `ACCEPTED` `PREPARING` `READY` `IN_DELIVERY` `DELIVERED` `COMPLETED` `REJECTED` `EXPIRED` `CANCELLED` `DELIVERY_FAILED`
- `version`: whole number
- `supplierId`: ID
- `supplierName`: text 1-150 chars
- `pickup`: [PublicLocation](#publiclocation)
- `pickupPhone` (optional): text 7-20 chars
- `customerName` (optional): text 1-80 chars
- `customerPhone` (optional): text 1-20 chars
- `items`: list of [OrderItem](#orderitem)
- `itemsTotal`: santim, 0 or more
- `vat`: santim, 0 or more
- `deliveryFee`: santim, 0 or more
- `total`: santim, 0 or more
- `amountDue`: santim, 0 or more
- `paid`: santim, 0 or more
- `method`: `DELIVERY` `PICKUP`
- `vehicleClass` (optional): `PICKUP` `LIGHT` `MEDIUM` `HEAVY`
- `trips`: whole number 0-100
- `deliveryIsEstimate`: yes/no
- `windowStart`: time
- `windowEnd`: time
- `paymentMethod`: `CASH` `BANK_TRANSFER` `TELEBIRR`
- `plannedCash`: santim, 0 or more
- `createdAt`: time
- `needsCustomerConfirmation`: yes/no
- `reviewed`: yes/no
- `respondBy` (optional): time
- `revision` (optional): [Revision](#revision)
- `disputed`: yes/no
- `cancelRequested`: yes/no
- `dropArea`: text 1-120 chars
- `dropOff` (optional): [AddressInput](#addressinput)
- `distanceKm` (optional): whole number
- `deliveryId` (optional): ID
- `deliveryCode` (optional): text 6-6 chars
- `driverPhone` (optional): mobile phone
- `paymentAccounts` (optional): list of [PaymentAccount](#paymentaccount)
- `history`: list of [HistoryEntry](#historyentry)

### HistoryEntry

- `from` (optional): `PENDING_SUPPLIER` `REVISED` `ACCEPTED` `PREPARING` `READY` `IN_DELIVERY` `DELIVERED` `COMPLETED` `REJECTED` `EXPIRED` `CANCELLED` `DELIVERY_FAILED`
- `to`: `PENDING_SUPPLIER` `REVISED` `ACCEPTED` `PREPARING` `READY` `IN_DELIVERY` `DELIVERED` `COMPLETED` `REJECTED` `EXPIRED` `CANCELLED` `DELIVERY_FAILED`
- `role`: text 1-40 chars
- `reason` (optional): text 1-500 chars
- `at`: time

### RevisionItem

- `offerId`: ID
- `qty`: thousandths, above 0
- `unitPrice`: santim, above 0

### RevisionInput

- `version`: whole number
- `items`: list of [RevisionItem](#revisionitem) (1-100)
- `deliveryFee`: santim, 0 or more
- `reason`: text 2-500 chars

### Revision

- `items`: list of [RevisionItem](#revisionitem)
- `deliveryFee`: santim, 0 or more
- `reason`: text 2-500 chars
- `answerBy`: time

### VersionOnly

- `version`: whole number

### VersionReason

- `version`: whole number
- `reason`: text 2-500 chars

### RevisionAnswer

- `version`: whole number
- `accept`: yes/no

### PickupDone

- `version`: whole number
- `code`: text 6-6 chars
- `items`: list of [CountedItem](#counteditem) (1-100)

### CountedItem

- `offerId`: ID
- `deliveredQty`: thousandths, 0 or more

### ReturnInput

- `version`: whole number
- `action`: `RETRY` `CANCEL`
- `items`: list of [ReturnedItem](#returneditem) (1-100)
- `windowStart` (optional): time
- `windowEnd` (optional): time

### ReturnedItem

- `offerId`: ID
- `goodQty`: thousandths, 0 or more

### PaymentInput

- `amount`: santim, above 0
- `method`: `CASH` `BANK_TRANSFER` `TELEBIRR`
- `reference` (optional): text 3-80 chars

### Payment

- `id`: ID
- `supplierOrderId`: ID
- `payment`: [PaymentInput](#paymentinput)
- `status`: `RECORDED` `CONFIRMED` `DISPUTED` `VOID`
- `flags`: list of `OVER_CASH_LIMIT`
- `recordedAt`: time

### PaymentAnswer

- `received`: yes/no
- `note` (optional): text 1-500 chars

### PaymentDecision

- `decision`: `CONFIRM` `VOID`
- `reason`: text 2-500 chars

### RefundInput

- `paymentId`: ID
- `amount`: santim, above 0
- `reason`: text 2-500 chars
- `complaintId` (optional): ID

### Refund

- `id`: ID
- `refund`: [RefundInput](#refundinput)
- `status`: `REQUESTED` `APPROVED` `DECLINED` `PAID` `CONFIRMED`
- `supplierOrderId`: ID
- `orderNumber`: text 1-40 chars
- `reference` (optional): text 3-80 chars
- `proofUrl` (optional): link
- `dueAt` (optional): time

### Decision

- `approve`: yes/no
- `reason`: text 2-500 chars

### RefundProof

- `reference`: text 3-80 chars
- `uploadId` (optional): ID

### AssignInput

- `driverId`: ID
- `vehicleId`: ID

### Delivery

- `id`: ID
- `supplierOrderId`: ID
- `status`: `ASSIGNED` `LOADED` `ON_THE_WAY` `ARRIVED` `DELIVERED` `FAILED`
- `pickup`: [PublicLocation](#publiclocation)
- `dropOff`: [AddressInput](#addressinput)
- `items`: list of [OrderItem](#orderitem)
- `amountDue`: santim, 0 or more
- `cashAllowed`: santim, 0 or more
- `windowStart`: time
- `windowEnd`: time
- `needsCustomerConfirmation`: yes/no
- `orderNumber`: text 1-40 chars
- `attempt`: whole number 1-100
- `trips`: whole number 0-100
- `driverId`: ID
- `driverName`: text 1-80 chars
- `vehicleId`: ID
- `vehiclePlate`: text 1-20 chars
- `codeBlocked`: yes/no
- `recipientName` (optional): text 1-80 chars
- `failureReason` (optional): text 1-40 chars
- `note` (optional): text 1-500 chars
- `photoUrls` (optional): list of link

### DeliveryEvent

- `clientEventId`: text 36-36 chars
- `status`: `LOADED` `ON_THE_WAY` `ARRIVED`
- `happenedAt`: time
- `pin` (optional): [Pin](#pin)

### DeliveryComplete

- `clientEventId`: text 36-36 chars
- `happenedAt`: time
- `capturedOffline`: yes/no
- `items`: list of [CountedItem](#counteditem) (1-100)
- `code` (optional): text 6-6 chars
- `photoUploadIds` (optional): list of ID (1-5)
- `recipientName` (optional): text 2-80 chars
- `fallbackReason` (optional): text 2-300 chars
- `payments` (optional): list of [PaymentInput](#paymentinput) (0-5)

### DeliveryFail

- `clientEventId`: text 36-36 chars
- `happenedAt`: time
- `reason`: `NOBODY_THERE` `NO_ACCESS` `WRONG_ADDRESS` `REFUSED` `DAMAGED` `VEHICLE_FAULT`
- `note` (optional): text 1-500 chars
- `photoUploadIds`: list of ID (1-5)

### DeliveryAnswer

- `agree`: yes/no
- `note` (optional): text 1-500 chars

### ReviewInput

- `rating`: whole number 1-5
- `text` (optional): text 1-1000 chars

### Review

- `id`: ID
- `review`: [ReviewInput](#reviewinput)
- `authorName`: text 1-80 chars
- `reply` (optional): text 1-1000 chars
- `hidden` (optional): yes/no
- `supplierName` (optional): text 1-150 chars
- `at`: time

### Reply

- `text`: text 1-1000 chars

### HideInput

- `hidden`: yes/no
- `reason`: text 2-500 chars

### ComplaintInput

- `supplierOrderId`: ID
- `type`: `SHORTAGE` `DAMAGE` `QUALITY` `WRONG_ITEM` `NOT_DELIVERED` `PAYMENT` `OTHER`
- `text`: text 5-2000 chars
- `photoUploadIds` (optional): list of ID (0-8)

### Complaint

- `id`: ID
- `complaint`: [ComplaintInput](#complaintinput)
- `status`: `OPEN` `AWAITING_SUPPLIER` `UNDER_REVIEW` `RESOLVED`
- `messages`: list of [Message](#message)
- `orderNumber`: text 1-40 chars
- `supplierName`: text 1-150 chars
- `createdAt`: time
- `answerBy` (optional): time
- `decision` (optional): `NO_ACTION` `REPLACEMENT` `PARTIAL_REFUND` `FULL_REFUND` `WARNING` `SUSPENSION`
- `outcome` (optional): text 1-1000 chars

### Message

- `role`: text 1-40 chars
- `text`: text 1-2000 chars
- `at`: time
- `photoUrls` (optional): list of link

### Driver

- `id`: ID
- `name`: text 1-80 chars

### MessageInput

- `text`: text 1-2000 chars
- `photoUploadIds` (optional): list of ID (0-8)

### ComplaintDecision

- `outcome`: `NO_ACTION` `REPLACEMENT` `PARTIAL_REFUND` `FULL_REFUND` `WARNING` `SUSPENSION`
- `reason`: text 5-1000 chars
- `refundPaymentId` (optional): ID
- `refundAmount` (optional): santim, above 0

### Notification

- `id`: ID
- `title`: text 1-120 chars
- `text`: text 1-500 chars
- `link` (optional): text 1-200 chars
- `read`: yes/no
- `at`: time

### UploadRequest

- `purpose`: `DOCUMENT` `PRODUCT` `PROOF` `COMPLAINT` `REFUND`
- `contentType`: `image/jpeg` `image/png` `image/webp` `application/pdf`
- `sizeBytes`: whole number 1-10485760

### UploadTicket

- `uploadId`: ID
- `url`: link
- `expiresAt`: time

### Link

- `url`: link
- `expiresAt`: time

### SupplierDecision

- `decision`: `START_REVIEW` `APPROVE` `REJECT` `REQUEST_CHANGES` `SUSPEND` `RESTORE`
- `reason` (optional): text 2-1000 chars
- `checks` (optional): [VerificationChecks](#verificationchecks)

### VerificationChecks

- `licenceValid`: yes/no
- `tinValid`: yes/no
- `categoryMatches`: yes/no
- `phoneConfirmed`: yes/no
- `locationConfirmed`: yes/no
- `evidence`: text 2-1000 chars

### Evidence

- `evidence`: text 2-1000 chars

### ReviewEntry

- `decision`: `START_REVIEW` `APPROVE` `REJECT` `REQUEST_CHANGES` `SUSPEND` `RESTORE`
- `reason` (optional): text 1-1000 chars
- `checks` (optional): [VerificationChecks](#verificationchecks)
- `adminId` (optional): ID
- `at`: time

### SupplierFile

- `supplier`: [Supplier](#supplier)
- `ownerName`: text 1-80 chars
- `ownerPhone`: text 1-40 chars
- `locations`: list of [Location](#location)
- `reviews`: list of [ReviewEntry](#reviewentry)

### UserAdminPatch

- `status`: `ACTIVE` `BLOCKED`
- `reason`: text 2-500 chars

### StaffAccount

- `phone`: mobile phone
- `name`: text 2-80 chars
- `role`: `support` `admin`

### StaffCreated

- `user`: [User](#user)
- `password`: text 12-128 chars
- `otpauthUrl`: text 10-500 chars

### AssistedQuote

- `address`: [AddressInput](#addressinput)
- `items`: list of [CartItemInput](#cartiteminput) (1-100)
- `groups`: list of [GroupChoice](#groupchoice) (1-20)

### AssistedStart

- `phone`: mobile phone

### AssistedOrder

- `phone`: mobile phone
- `code`: text 6-6 chars
- `address`: [AddressInput](#addressinput)
- `items`: list of [CartItemInput](#cartiteminput) (1-100)
- `groups`: list of [GroupChoice](#groupchoice) (1-20)
- `quoteHash` (optional): text 64-64 chars
- `name` (optional): text 2-80 chars

### Setting

- `key`: text 1-80 chars
- `value`: whole number 0-1000000000
- `defaultValue`: whole number 0-1000000000
- `updatedAt` (optional): time

### SettingInput

- `value`: whole number 0-1000000000
- `reason`: text 2-500 chars

### TruckRuleInput

- `city`: text 1-80 chars
- `minKg`: whole number 0-100000
- `maxKg`: whole number 1-100000
- `weekdays`: list of whole number 0-6 (1-7)
- `blockedFrom`: whole number 0-1440
- `blockedTo`: whole number 0-1440
- `source`: text 2-300 chars
- `verifiedAt`: date

### TruckRule

- `id`: ID
- `rule`: [TruckRuleInput](#truckruleinput)

### AuditEntry

- `id`: ID
- `actorId` (optional): ID
- `role`: text 1-40 chars
- `action`: text 1-80 chars
- `targetType`: text 1-40 chars
- `targetId`: text 1-40 chars
- `before` (optional): object
- `after` (optional): object
- `requestId` (optional): text 1-60 chars
- `at`: time

### Report

- `from`: date
- `to`: date
- `rows`: list of object

### Dashboard

- `lateResponses`: whole number
- `waitingApprovals`: whole number
- `openComplaints`: whole number
- `unconfirmedPayments`: whole number
- `overdueRefunds`: whole number
- `stalePrices`: whole number
- `failedDeliveries`: whole number

### Health

- `status`: `ok` `degraded`
- `database`: yes/no
- `worker` (optional): yes/no
