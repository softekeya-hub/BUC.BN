# Security Specification — Banana Uniform Centre (Online + Walk-In POS & eTIMS)

## 1. Data Invariants
1. A parent `users/{userId}` document can only be created or updated by its email-verified owner or an authorized administrator.
2. An `orders/{orderId}` document must belong to `request.auth.uid` on creation and follow valid status transitions (`pending_payment`, `paid`).
3. An `mpesa_transactions/{transactionId}` document must reference an existing parent `orders/{orderId}` owned by `request.auth.uid`, and its `amountKes` is immutable once written.
4. A `fiscal_sales/{saleId}` record (Walk-In POS or Online eTIMS invoice) can only be created or updated in Firestore by verified shop admins (`softekeya@gmail.com` or `admins/{uid}`), with immutable `saleId`, `receiptNumber`, `totalAmountKes`, and `createdAt`.
5. An `inventory/{sku}` document can only be created, read, or modified in Firestore by verified shop admins.
6. Walk-in POS API routes (`/api/pos/*`, `/api/etims/*`) require a server-verified `Authorization: Bearer` token obtained either via verified Google Firebase ID token (`softekeya@gmail.com`) or a server-hashed (`scrypt`) staff counter passcode.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read on `/fiscal_sales/sale_1`
2. Unverified email admin spoof (`email: softekeya@gmail.com`, `email_verified: false`) writing `/fiscal_sales/sale_1`
3. Non-admin customer creating `/fiscal_sales/sale_1`
4. Admin attempting shadow field injection (`etimsBypass: true`) on `/fiscal_sales/sale_1`
5. Non-admin customer reading `/inventory/BUC-KARU-B-SHRT-30`
6. Client injecting tampered `totalAmountKes` on `/fiscal_sales/sale_1` update
7. Client injecting oversized `itemsSummary` (> 2000 chars) on `/fiscal_sales/sale_1`
8. Unauthenticated `list` query on `/fiscal_sales`
9. Client forging `createdAt` timestamp instead of `request.time` on `/fiscal_sales`
10. Customer creating `/inventory/sku_bad` with negative `stockQty`
11. Unprivileged user adding themselves to `/admins/{uid}`
12. Customer creating `/mpesa_transactions/tx_orphan` without parent `/orders/{orderId}`
