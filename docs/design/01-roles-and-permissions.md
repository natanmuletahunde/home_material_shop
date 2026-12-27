# Stage D: Roles and permissions

Implements SRS section 6, FR-AUTH-07, SEC-01.

## 1. How access is decided

Every request passes three checks on the backend, in this order:

1. **Signed in?** Valid access token and active account.
2. **Right role?** The active role is allowed to use the endpoint.
3. **Own record?** The record belongs to that customer, supplier, branch or driver. If not, the answer is `404`, so the existence of the record is not revealed.

The app hides what a role cannot use, but hiding is only for convenience. The backend decides.

## 2. Role assignment

| Role | How a person gets it | Scope stored with the role |
|---|---|---|
| `customer` | Automatically at registration | Own account |
| `supplier_owner` | By registering a business | One supplier |
| `supplier_staff` | Invited by the owner | One supplier, chosen branches |
| `driver` | Invited by the owner | One supplier |
| `support` | Created by an administrator | All orders and complaints |
| `admin` | Created by another administrator | Whole system |

- One account can hold several roles. The app sends the active one in the `X-Active-Role` header, and the backend checks that the account really holds it.
- `admin` and `support` accounts cannot also hold supplier or driver roles. This avoids a conflict of interest.
- The first administrator is created by a command run on the server, never through the API.

## 3. Permission matrix

**Own** = own records only. **Branch** = assigned branches only. **Read** = view only. **-** = no access.

| Area | Customer | Owner | Staff | Driver | Support | Admin |
|---|---|---|---|---|---|---|
| Own profile and sessions | Own | Own | Own | Own | Own | Own |
| Browse catalogue and suppliers | Read | Read | Read | Read | Read | Read |
| Addresses, cart, checkout | Own | - | - | - | On behalf, with SMS code | - |
| Main orders | Own | - | - | - | Read | Read |
| Supplier orders: view | Own | Own | Branch | - | Read | Read |
| Supplier orders: accept, reject, revise | - | Own | Branch | - | - | - |
| Supplier orders: cancel | Own, by rules | Own, by rules | Branch, by rules | - | - | Yes, with reason |
| Business profile and documents | - | Own | - | - | Read, no documents | Read |
| Supplier approval and suspension | - | - | - | - | - | Yes |
| Branches and delivery fees | - | Own | Read, branch | - | Read | Read |
| Offers and prices | - | Own | Branch | - | Read | Read, can hide |
| Stock | - | Own | Branch | - | Read | Read |
| Staff and drivers | - | Own | - | - | - | - |
| Vehicles | - | Own | Read | - | - | - |
| Invitations to work for a supplier | Own: accept or decline | - | - | - | - | - |
| Assign deliveries | - | Own | Branch | - | - | - |
| Delivery updates and proof | - | Own | Branch | Assigned | Read | Read |
| Record a payment | Own | Own | Branch | Assigned | - | - |
| Confirm a payment | - | Own | Branch | - | - | - |
| Reviews | Own | Reply | - | - | Read | Can hide, with reason |
| Complaints | Own | Answer own | Branch, answer | - | Manage | Manage |
| Approve refunds | - | - | - | - | - | Yes |
| Categories and master catalogue | - | Propose | Propose | - | - | Yes |
| Users | - | - | - | - | Read, phone masked | Yes |
| Settings, reports, audit log | - | Own sales report | - | - | - | Yes |

## 4. Sensitive data

| Data | Who sees it |
|---|---|
| Customer phone and full address | The supplier after accepting, the assigned driver until 24 h after delivery, support and admin |
| Licence and TIN documents | The owner and administrators, through links that expire in 5 minutes |
| Driver phone | The customer, only while the delivery is under way |
| Amount to collect | The assigned driver; other prices are hidden from drivers |

Before accepting, a supplier sees only the sub-city, distance and truck-access details. That is enough to decide, and it makes bypassing the platform harder (RSK-07).

## 5. Actions that always enter the audit log

Supplier approval, rejection, suspension and restoration; confirming a branch location; changes to an approved name, TIN or licence; changes to payment accounts; role changes; account blocking; an administrator opening a licence document; cancelling another party's order; refund decisions; hiding a review or offer; changing settings; assisted orders.
