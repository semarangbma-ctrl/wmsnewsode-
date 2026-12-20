# Security Specification — GudangPrima WMS FIFO

## 1. Data Invariants
1. **Strict Ownership & Verified Identity**: Every document across `workspaces`, `skus`, `locations`, `stockBatches`, `unloadSchedules`, `loadSchedules`, `dockQueues`, `inboundLogs`, `outboundLogs`, `inspectionAssets`, and `inspectionLogs` belongs to a verified `ownerId == request.auth.uid`. Unauthenticated or unverified-email requests are denied.
2. **No Shadow Fields**: Every `create` validates exact required and allowed keys via `hasAll` and `hasOnly`. Every `update` partitions mutations into explicit action branches using `affectedKeys().hasOnly(...)` and runs the standalone `isValid<Entity>(incoming())` helper first.
3. **Path Variable Hardening**: Every single-document `get`, `create`, `update`, and `delete` enforces `isValidId(docId)` matching `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
4. **Immutable Audit & Ownership Fields**: `ownerId` and `createdAt` cannot be modified after creation. `createdAt == request.time` on create; `updatedAt == request.time` on create and update.
5. **Terminal State Locking**: Once `unloadSchedules`, `loadSchedules`, or `dockQueues` reach `status == 'Selesai'`, non-admin updates are blocked. Once `stockBatches` reach `sisaZak == 0` / `status == 'Habis'`, non-admin updates are blocked.
6. **Atomic FIFO Dispatch**: Outbound processing (`loadSchedules` -> `Selesai` + `outboundLogs` + `stockBatches` decrement) runs atomically via Firestore `writeBatch`/`runTransaction` and verifies relational document references via `exists()`.

## 2. The "Dirty Dozen" Payloads (Adversarial Tests)
1. **Unauthenticated Read/List**: Anonymous or null `request.auth` attempting `list` on `stockBatches` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoofing**: Token with `email: 'bukitsolo15@gmail.com'` and `email_verified: false` attempting `create` on `skus` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: User A creating a `skus` document with `ownerId: 'user-B'` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: Creating `locations` with extra ghost key `isApproved: true` -> `PERMISSION_DENIED`.
5. **ID Poisoning**: Creating `skus/invalid$id!with_1500_chars...` -> `PERMISSION_DENIED` by `isValidId`.
6. **Client Timestamp Forgery**: Creating `inboundLogs` with backdated `createdAt` (`!= request.time`) -> `PERMISSION_DENIED`.
7. **Owner Reassignment Update**: Updating `skus` to change `ownerId` -> `PERMISSION_DENIED`.
8. **Type Poisoning on Update**: Updating `stockBatches.sisaZak` to a negative number (`-50`) or string (`"50"`) -> `PERMISSION_DENIED` by `isValidStockBatch`.
9. **Terminal State Bypass**: Attempting to revert a `Selesai` `loadSchedules` document back to `Terjadwal` -> `PERMISSION_DENIED`.
10. **Blanket List Scraping**: Listing `outboundLogs` without `where('ownerId', '==', uid)` where another user's docs exist -> `PERMISSION_DENIED`.
11. **Oversized String Exhaustion**: Setting `catatan` on `inboundLogs` to 5,000 characters (`> 300`) -> `PERMISSION_DENIED`.
12. **Orphaned Inspection Log**: Creating an `inspectionLogs` record referencing a non-existent `assetId` -> `PERMISSION_DENIED` by `exists()`.
