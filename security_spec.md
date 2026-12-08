# Security Specification for Invoice Processing Tool (IPT)

## 1. Data Invariants
1. Each invoice document in `/invoices/{invoiceId}` must be owned by an authenticated user (`userId == request.auth.uid`).
2. An invoice document must have `id`, `userId`, `invoiceNumber`, `supplierName`, `invoiceTotal`, and `itcStatus`.
3. The `itcStatus` must be strictly either `'Eligible'` or `'Blocked'`.
4. Invoice numbers and IDs must be bounded in length and not allow arbitrary large payloads.
5. Invoices can only be created, read, updated, and deleted by their owning user (`userId == request.auth.uid`).
6. Users cannot alter the `userId` of an existing invoice (immutability).
7. List queries must be restricted to records where `resource.data.userId == request.auth.uid`.

## 2. The "Dirty Dozen" Payloads (Attacks that MUST be rejected)
1. **Unauthenticated Read/Write**: Attempt to read `/invoices/inv_1` without authentication -> Rejected.
2. **Identity Spoofing on Create**: Authenticated user 'userA' creates an invoice with `userId: 'userB'` -> Rejected.
3. **Ghost / Shadow Field Injection**: Injecting unexpected administrative fields `isAdmin: true` -> Rejected.
4. **Invalid ITC Status**: Setting `itcStatus: 'UnknownState'` -> Rejected.
5. **Giant String / DoW Attack**: Providing a 1MB string for `invoiceNumber` or `supplierName` -> Rejected (max length enforced).
6. **Path Traversal / Malformed ID**: Injecting path characters in `invoiceId` -> Rejected by `isValidId`.
7. **Negative Total / Invalid Type**: Setting `invoiceTotal: "one thousand"` -> Rejected (type is number).
8. **Cross-User Update**: 'userA' attempts to modify 'userB's invoice -> Rejected (`existing().userId != request.auth.uid`).
9. **Cross-User Delete**: 'userA' attempts to delete 'userB's invoice -> Rejected.
10. **Ownership Hijack on Update**: 'userA' modifies their invoice to change `userId: 'userB'` -> Rejected.
11. **Blanket Query Scraping**: Executing `query(collection(db, 'invoices'))` without `where('userId', '==', uid)` -> Rejected.
12. **Unverified Email Attack**: Write attempt by a user whose `email_verified == false` -> Rejected.

## 3. Rules Implementation Strategy
Enforce:
- `rules_version = '2';`
- Master gate catch-all deny: `match /{document=**} { allow read, write: if false; }`
- Reusable helpers: `isSignedIn()`, `isVerifiedUser()`, `isValidId(id)`, `incoming()`, `existing()`
- Validation helper: `isValidInvoice(data)`
- Scoped get/list/create/update/delete on `/invoices/{invoiceId}`
