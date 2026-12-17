# Security Specification & Invariants

## 1. Data Invariants
1. **Admin-Only Account Provisioning**: Only verified Admin accounts (`astohuwawei@gmail.com` or active admins in `staffAccounts`/`admins`) can create, update, or delete `staffAccounts` and `admins`. Self-registration and role escalation by Guru Pengampu are strictly forbidden.
2. **Verified Identity Gate**: Every read and write operation requires `request.auth != null` and `request.auth.token.email_verified == true`.
3. **Class-Subject Hierarchy**: Subjects (`subjects`) and Students (`students`) cannot exist without an existing parent `classes/{classId}` document. Chapters, Activities, ActivityDocs, StudentGrades, AttendanceSessions, and ExcelPresets cannot exist without an existing parent `subjects/{subjectId}` document.
4. **Class Access Scoping**: Guru Pengampu can only read/write classes and subcollections if `canAccessAllClasses == true` or `classId in allowedClassIds` on their active `staffAccounts` document.
5. **PII Isolation**: `staffAccounts` contains personal email and NIP; `list` access is restricted exclusively to Admins, while `get` is restricted to Admins or the account owner (`request.auth.token.email == emailId`).
6. **Temporal & Creator Integrity**: `createdAt` and `createdBy` are immutable after creation; `createdAt == request.time` on create and `updatedAt == request.time` on create/update.
7. **Strict Schema & Bounds**: All strings enforce `.size()` bounds, all maps/arrays enforce `.size()` limits, and ghost fields are blocked via `keys().hasAll(...)` + `keys().hasOnly(...)` + `affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Read `/classes/c1` with `auth: null`.
2. **Unverified Email Admin Spoof**: Write `/staffAccounts/attacker@gmail.com` with `auth.token.email = 'astohuwawei@gmail.com'`, `email_verified: false`.
3. **Self-Registration by Stranger**: Create `/staffAccounts/stranger@gmail.com` by `stranger@gmail.com` (not admin).
4. **Privilege Escalation by Guru**: Guru updates `/staffAccounts/guru@gmail.com` setting `role: 'admin'` or `canAccessAllClasses: true`.
5. **PII Directory Scraping**: Guru runs `list` query on `/staffAccounts`.
6. **Cross-Class Unauthorized Read/Write**: Guru with `allowedClassIds: ['classA']` attempts to read or write `/classes/classB/students/s1`.
7. **Orphaned Subject Creation**: Admin creates `/classes/nonexistent/subjects/sub1` where `/classes/nonexistent` does not exist.
8. **Shadow/Ghost Field Injection**: Staff creates `/classes/c1` including extra field `isAdminApproved: true`.
9. **Path Variable Poisoning**: Staff writes `/classes/${'a'.repeat(200)}` (ID > 128 chars or invalid characters).
10. **Timestamp Spoofing**: Staff creates `/classes/c1` with `createdAt` set to a past client timestamp instead of `request.time`.
11. **Immutable Field Tampering**: Staff updates `/classes/c1` attempting to overwrite `createdBy` or `createdAt`.
12. **Oversized Payload / Type Poisoning**: Staff writes `/classes/c1/subjects/sub1/chapters/ch1` with `title` > 120 chars or `orderIndex: "not-a-number"`.
13. **Audit & Login Log Integrity**: Staff can only create `/loginLogs/{logId}` and `/changeLogs/{logId}` attributed to their own `request.auth.uid`. Non-admin staff can only read their own logs and only flip `undone` from `false` to `true` (never forging actor fields or re-opening undone logs).
14. **Operator Master-Data Isolation**: Active staff with `role == 'operator'` can manage Master Data (`masterMajors`, `masterSubjects`, `masterClasses`, `masterStudents`, `masterStudentMergeRules`) and their own classes/subjects, but CANNOT read/write `staffAccounts` lists, `admins`, `schoolExcelFormats`, `excelPresets`, `excelTemplates`, or other teachers' classes, logs, and login history.
15. **Public Shortlink Isolation**: Unauthenticated reads on `sharedAcademicLinks/{shareId}` are strictly `get`-only for exact 12-char `[a-z0-9]{12}` IDs where `enabled == true`; unauthenticated `list` queries and reads of disabled links or core `/classes/**` PII collections are denied.
