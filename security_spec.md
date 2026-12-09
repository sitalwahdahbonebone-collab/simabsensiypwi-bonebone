# Firestore Security Specification

## 1. Data Invariants
1. **Verified Admin Governance**: Only verified admin accounts (`admins/{uid}` or verified bootstrap email `sitalwahdahbonebone@gmail.com`) may write `settings`, `employees`, `attendance`, and `payrollSlips`, or list all organizational PII records.
2. **Owner-Scoped Read Isolation**: Non-admin authenticated users may only `get` or `list` `employees`, `attendance`, or `payrollSlips` documents where `resource.data.ownerUid == request.auth.uid`.
3. **Referential Integrity**: An `attendance` or `payrollSlip` document cannot be created unless the referenced `/employees/{employeeId}` document exists in Firestore.
4. **Immutable Ownership & Temporal Integrity**: `createdAt`, `updatedAt` must match `request.time` on creation/update; `createdAt`, `employeeId`, and `ownerUid` cannot be modified after creation.
5. **Strict Schema & Size Bounds**: Every document enforces `hasAll` + `hasOnly` on creation, `affectedKeys().hasOnly(...)` on update, and `.size()` caps on every string and document ID (`isValidId`).

## 2. "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read/Write**: Read `/employees/emp_01` with `auth: null` -> `PERMISSION_DENIED`.
2. **Email Spoofing**: `auth.token.email = "sitalwahdahbonebone@gmail.com"`, `email_verified = false` -> `PERMISSION_DENIED`.
3. **Ghost / Shadow Field Injection**: Create `/employees/emp_99` with valid fields plus `isSuperAdmin: true` -> `PERMISSION_DENIED`.
4. **ID Poisoning**: Create `/employees/` with 200-char or invalid-char document ID (`../etc`) -> `PERMISSION_DENIED`.
5. **Privilege Escalation**: Non-admin user writes `/admins/{uid}` with `role: "admin"` -> `PERMISSION_DENIED`.
6. **Blanket List Scraping**: Non-admin executes `list` on `/employees` without `where('ownerUid', '==', uid)` -> `PERMISSION_DENIED`.
7. **PII Cross-Read**: Non-admin executes `get` on `/employees/emp_02` owned by another UID -> `PERMISSION_DENIED`.
8. **Orphan Attendance Write**: Create `/attendance/att_bad` referencing non-existent `employeeId: "emp_missing"` -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Create `/attendance/att_01` with backdated `createdAt` (`!= request.time`) -> `PERMISSION_DENIED`.
10. **Immutable Field Tampering**: Update `/payrollSlips/slip_01` changing `employeeId` or `ownerUid` -> `PERMISSION_DENIED`.
11. **Value Poisoning**: Update `/settings/yayasan` with `namaYayasan` > 160 chars or `tarifTepatWaktu: "1000"` (wrong type) -> `PERMISSION_DENIED`.
12. **Terminal Slip Mutation by Non-Admin**: Non-admin updates `/payrollSlips/slip_01` where `statusFinal == 'final'` -> `PERMISSION_DENIED`.
