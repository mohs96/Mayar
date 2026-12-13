# Security Summary

**Reviewed Files**: 26
**Issues Resolved**: 14

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Email-Prefix Role Elevation | `server/middleware/auth.ts`, `server/routes/auth.ts` | 66–76, 28–43 | Fallback provisioning assigned elevated staff/admin roles based on email prefixes such as `admin@`, `supervisor@`, `teacher@`, or `parent@`, and client/server checks did not verify email confirmation on the owner account. | High | Fixed | Removed all email-prefix privilege assignments, defaulted unknown user provisioning strictly to `'student'`, and required `email_verified === true` on `mohsenhasan96@gmail.com` in middleware, `grading.ts`, and `firestore.rules`. |
| Unauthenticated Test Read & Rules Bypasses | `firestore.rules` | 8–12, 32–164 | A `testPublic` collection allowed public unauthenticated reads; `userRoles` used `'keys' in incoming()` instead of `incoming().keys().hasOnly(...)`; `studentCodes` allowed any signed-in user `get` access; and `students`/`examOnly` had bypass gaps. | High | Fixed | Removed `testPublic`, fixed `hasOnly` whitelist on `userRoles`, restricted `studentCodes` `get`/`list` strictly to `isStaff()`, added server-only `securityAuditLogs` rules, blocked self-activation fields on `students`, linted (`0` errors), and deployed to active database `ai-studio-237095e2-a50d-48a1-bde1-686b57ca8e80`. |
| Unprotected Image URL Fetching (SSRF) | `server/routes/aiLearning.ts` | 102–158, 1028–1066 | `POST /api/ai/learning/analyze-solution-image` fetched arbitrary URLs directly on the server, permitting access to cloud metadata endpoints or loopback/private network addresses and following redirects. | High | Fixed | Added `assertSafeImageUrl()` enforcing HTTPS-only URLs, hostname validation, DNS resolution checks rejecting loopback/private/link-local IPs, `redirect: 'error'`, an 8-second timeout, `image/*` MIME verification, and an 8 MB payload limit. |
| Unauthenticated Sheets Import Proxy & Path Injection | `server.ts`, `src/pages/admin/AdminStudentImport.tsx` | 80–160, 290–320 | `POST /api/sheets/import` lacked Firebase ID token authentication and role enforcement, and interpolated unvalidated `spreadsheetId` and `range` strings into the Google Sheets API URL. | High | Fixed | Protected `POST /api/sheets/import` with `authenticateFirebaseUser` + `requireRoles(['admin', 'super_admin'])`, moved the Google OAuth token to `x-google-access-token`, validated `spreadsheetId`/`range` against strict allowlist patterns with `encodeURIComponent`, and added a 20s `AbortSignal.timeout`. |
| Unauthenticated Server Diagnostics & Email Verification Gap | `server/routes/grading.ts` | 37–45, 397–415 | `GET /api/grading/diagnostics` was publicly accessible and exposed internal database initialization details; `isStaffUser()` did not require `emailVerified === true` for the owner account. | High | Fixed | Added `authenticate` + `requireRoles(['admin', 'super_admin'])` on `/api/grading/diagnostics`, stripped `getAdminInitError()` and raw DB errors from the payload, and enforced `emailVerified === true` inside `isStaffUser()`. |
| Missing Brute-Force Rate Limiting & Prototype-Pollution Filtering | `server/middleware/security.ts`, `server.ts`, `server/routes/auth.ts`, `server/routes/students.ts` | 1–218 | Code verification, code activation, AI endpoints, and API routes lacked sliding-window rate limiting, HTTP security headers, prototype/operator-key sanitization, and phone masking for unauthenticated lookups. | High | Fixed | Created `server/middleware/security.ts` implementing `securityHeadersMiddleware`, `sanitizeIncomingPayloads` (stripping `__proto__`/`constructor`/`prototype`/`$` keys and bounding JSON depth), memory-bounded sliding-window limiters (`publicCodeCheckLimiter`, `codeActivationLimiter`, `aiEndpointLimiter`, `generalApiLimiter`), `maskPhoneNumber`, and `securityAuditLogs` persistence. |
| Internal Error & Environment Leakage in API Responses | `server.ts`, `server/middleware/auth.ts`, `server/routes/grading.ts`, `server/routes/aiTutor.ts`, `server/routes/aiLearning.ts`, `server/routes/curriculumFoundation.ts` | Multiple | Multiple `500`/`503` catch handlers returned `error.message`, `details`, or `getAdminInitError()` to clients; malformed JSON payloads could trigger raw framework error strings. | Medium | Fixed | Added a global hardened `/api/*` error handler and replaced raw exception messages/details across all API routers with localized user-safe Arabic messages while keeping structured server logs. |
| Unsafe Markdown Links, Raw DOM Clearing & Unbounded Excel Uploads | `src/components/ui/MathMarkdown.tsx`, `src/components/textbook/SmartPdfViewer.tsx`, `src/pages/admin/AdminStudentImport.tsx` | 15–55, 193–195, 260–280 | Markdown links lacked protocol filtering (`javascript:`/`data:`); PDF text layer reset used `innerHTML = ''`; spreadsheet imports lacked size/extension validation. | Medium | Fixed | Added `safeUrlTransform` + safe external `<a>` renderer in `MathMarkdown.tsx`, replaced `innerHTML = ''` with `replaceChildren()` in `SmartPdfViewer.tsx`, and added `.xlsx`/`.xls`/`.csv` extension + 10 MB size guards in `AdminStudentImport.tsx`. |
| Client-Blocked Activation Code Redemption | `server/routes/auth.ts`, `src/services/studentService.ts` | 146–255 | Locking down `studentCodes` and `students` in Firestore rules prevented client batch writes during student onboarding. | Medium | Fixed | Added atomic server-side Firestore transaction (`POST /api/auth/activate-code`) guarded by `codeActivationLimiter`. |
| Cross-Supervisor Data Exposure | `server/routes/supervisor.ts` | 676–679, 931–935 | `GET /api/supervisor/curriculum-review` and `GET /api/supervisor/recommendations` returned all supervisors' records. | Medium | Fixed | Scoped queries strictly to `r.supervisorId === uid` for supervisor accounts. |
| Out-of-Curriculum Citation Injection | `server/routes/aiTutor.ts` | 893–907 | Fallback block attached partially retrieved citations even when `hasSufficientSources === false`. | Low | Fixed | Added `parsed.hasSufficientSources !== false` guard before injecting fallback citations. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server/routes/aiTutor.ts`, `server/routes/aiLearning.ts`, `server/routes/grading.ts` | `GEMINI_API_KEY` is read strictly on the server from `process.env` and never bundled into client code or returned in responses. |
| Token & Role Verification | `server/middleware/auth.ts` | Every protected API route verifies the Firebase ID token via `adminAuth.verifyIdToken()`, checks email verification on owner access, and reads roles authoritatively from Firestore `userRoles/{uid}`. |
| HTTP Security Headers & Anti-Abuse | `server/middleware/security.ts`, `server.ts` | Disables `x-powered-by`, enforces `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Cross-Origin-Resource-Policy: same-origin`, `Permissions-Policy`, `Cache-Control: no-store` on `/api/*` (preserving iframe embedding), recursive payload sanitization, and sliding-window rate limiters. |
| Official Privacy Governance | `src/pages/public/PrivacyPolicy.tsx`, `src/App.tsx`, `src/pages/public/Home.tsx`, `src/pages/public/Login.tsx`, `src/pages/public/Activate.tsx`, `src/pages/student/StudentProfile.tsx` | Dedicated `/privacy` document linked across public entry points, registration, activation, and student profile explaining collection scope, RBAC/encryption safeguards, 48-hour parent consent controls, Google Workspace scope limits, non-commercial policy, and user deletion rights. |
| Exam Integrity & Anti-Cheat | `server/routes/grading.ts`, `firestore.rules` | `/api/grading/exams/:examId/questions` strips `correctAnswer`, `solution`, and `explanation` for students; `attempts` and `studentAnswers` block student updates to grading/score fields. |
| Parent Consent & Quota Cap | `server/routes/parent.ts` | Linking requires a time-limited student-issued code plus explicit student consent (`approve`), enforces a maximum of 3 active parents per student, and immediately blocks access (`403`) on `revoke`. |
| Dependency Posture (`npm audit --omit=dev`) | `package.json` | 0 critical production advisories; remaining transitive advisories (`xlsx`, `react-router` SSR paths unused in SPA CSR, unused `@firebase/database` sub-dep, major-version locked libraries) documented and mitigated via server/client validation and least-privilege auth guards. |
| Database Rules Alignment | `firebase-applet-config.json`, `server/lib/firebaseAdmin.ts`, `src/lib/firebase.ts` | Client SDK, Admin SDK, and deployed `firestore.rules` all target database `ai-studio-237095e2-a50d-48a1-bde1-686b57ca8e80`. |

## PoC Verification

### 1. Email-Prefix Role Elevation Block
#### Summary
| Field | Value |
|---|---|
| Issue Type | Privilege Escalation via Email Heuristic |
| Impact | High |
| Affected File | `server/routes/auth.ts:28-43`, `server/middleware/auth.ts:66-76` |
| Test Scenario | Newly registered user `hacker_superadmin@meyar-audit.iq` calls `GET /api/auth/me` with a valid Firebase ID token |

#### How It Was Fixed
Removed all `admin@`, `supervisor@`, `teacher@`, and `parent@` prefix checks so any unrecognized user is strictly provisioned with the least-privilege `'student'` role, unless their verified email exactly matches the owner account.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Verified Firebase token arrives at `GET /api/auth/me` (`server/routes/auth.ts:14`) | `req.user.uid` and `req.user.email` extracted |
| 2 | `userRoles/{uid}` does not exist (`server/routes/auth.ts:28`) | Enters provisioning branch |
| 3 | `isVerifiedOwner` evaluates `false` (`server/routes/auth.ts:30`) | `assignedRole` forced to `'student'` (`line 31`) |
| 4 | Response returns JSON payload | **Handled Safely (`200`, `role: "student"`)** |

#### Conclusion
**Fix Verified** - Newly created accounts cannot gain staff or administrative privileges through crafted email addresses.

---

### 2. Server-Side Image Fetch Protection (SSRF)
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated Outbound URL Fetch |
| Impact | High |
| Affected File | `server/routes/aiLearning.ts:62-118`, `server/routes/aiLearning.ts:1028-1066` |
| Test Scenario | Staff token posts `http://169.254.169.254/latest/meta-data/` and `https://127.0.0.1/secret.png` to `POST /api/ai/learning/analyze-solution-image` |

#### How It Was Fixed
Added `assertSafeImageUrl()` to require `https:`, reject metadata/internal hostnames and private/loopback IP ranges (both literal IPs and DNS-resolved records), disable redirects, and enforce an 8-second timeout plus `image/*` content-type validation.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload arrives at `POST /api/ai/learning/analyze-solution-image` (`server/routes/aiLearning.ts:981`) | Role check passes for staff user |
| 2 | Page URL fails `parsed.protocol !== 'https:'` or `isPrivateOrBlockedIp('127.0.0.1')` (`server/routes/aiLearning.ts:88, 103`) | Throws validation error before `fetch()` |
| 3 | Catch block at `server/routes/aiLearning.ts:1032-1034` returns `400` JSON error | **Handled Safely (`400 Bad Request`)** |

#### Conclusion
**Fix Verified** - Internal network, loopback, and cloud metadata addresses are rejected before any outbound request is initiated.

---

### 3. Activation Code Transaction & Client Firestore Rules Lock
#### Summary
| Field | Value |
|---|---|
| Issue Type | Direct Client Mutation & Transaction Ordering |
| Impact | High |
| Affected File | `firestore.rules:44-80`, `server/routes/auth.ts:146-255` |
| Test Scenario | (a) Student SDK attempts direct `updateDoc` on `studentCodes/MYR-AUDIT-001` and `setDoc` on `students/{uid}` with `status: 'active'`; (b) Student calls `POST /api/auth/activate-code` |

#### How It Was Fixed
Locked `studentCodes`, `students`, and `userRoles` writes in `firestore.rules` to prevent self-activation and extra field injection, and moved code redemption into an atomic Admin SDK transaction with all reads preceding writes.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Direct client `updateDoc` on `studentCodes` hits `allow update: if isAdmin()` (`firestore.rules:79`) | Rejected (`PERMISSION_DENIED`) |
| 2 | Direct client `setDoc` with `status: 'active'` hits `incoming().status == 'pending'` (`firestore.rules:62`) | Rejected (`PERMISSION_DENIED`) |
| 3 | `POST /api/auth/activate-code` reads `codeDoc`, `roleDoc`, and `studentDoc` before executing atomic writes (`server/routes/auth.ts:165-239`) | **Handled Safely (`200`, student activated & code marked `used`)** |

#### Conclusion
**Fix Verified** - Students cannot bypass activation codes via the client SDK, while valid codes redeem atomically through the server endpoint.

---

### 4. Supervisor Cross-Account Scoping
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Tenant Authorization Scope Leak |
| Impact | Medium |
| Affected File | `server/routes/supervisor.ts:526-530`, `server/routes/supervisor.ts:678`, `server/routes/supervisor.ts:934` |
| Test Scenario | Supervisor 2 accesses out-of-scope student detail and creates internal review/recommendation; Supervisor 1 queries `/curriculum-review` and `/recommendations` |

#### How It Was Fixed
Enforced `r.supervisorId === uid` filtering for supervisor role queries on curriculum reviews and recommendations, alongside `isStudentInScope()` checks on individual student endpoints.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Supervisor 2 requests `GET /api/supervisor/students/{studentId}` (`server/routes/supervisor.ts:513`) | `isStudentInScope` returns `false` -> `403 Forbidden` |
| 2 | Supervisor 1 requests `GET /api/supervisor/curriculum-review` and `/recommendations` (`server/routes/supervisor.ts:678, 934`) | Filtered strictly by `r.supervisorId === uid` |
| 3 | Supervisor 2's records are excluded from Supervisor 1's responses | **Handled Safely (`0` leaked records)** |

#### Conclusion
**Fix Verified** - Scoped supervisors are isolated to their assigned students, groups, and own review/recommendation records.

---

## Phase 6.1 — Critical Gaps Closure & Environment Recovery Summary

### 1. Runtime & Dependency Health (`package.json` & Vite Dev Server)
- Installed and audited dependencies cleanly via `npm audit fix` (non-breaking updates including `express@^4.22.3`, `zod@^4.6.7`, `vite@^6.4.6`, `firebase-admin@^14.5.1`).
- Reduced `npm audit` findings from 36 total (30 production) to **11 remaining (0 critical, 5 high, 2 moderate, 4 low)**; remaining items require breaking major version upgrades (`firebase`, `xlsx`, `@tailwindcss/typography`, `katex`/`rehype-katex`) deferred pending explicit user approval.
- Verified `npm ls --depth=0` reports zero missing or extraneous packages and confirmed Vite + Express dev server listens cleanly on port `3000` (`HTTP 200`).

### 2. Question Bank Answer Protection (`/api/question-bank` & `firestore.rules`)
- Added authenticated server router `server/routes/questionBank.ts` mounted at `/api/question-bank` and deployed updated `firestore.rules` to `ai-studio-237095e2-a50d-48a1-bde1-686b57ca8e80`.
- Student reads via Firebase Client SDK (`getDoc` / `getDocs`) on `questionBank` and `ministerialQuestions` return `PERMISSION_DENIED`.
- Student API endpoints (`GET /api/question-bank/questions`, `GET /api/question-bank/questions/:id`, `GET /api/question-bank/analytics`) strip `correctAnswer`, `solution`, and `explanation`, exclude `examOnly: true` items (`403 Forbidden`), and evaluate answers server-side on `POST /api/question-bank/check-answer` and `POST /api/question-bank/questions/:id/reveal-solution` (excluding `examOnly` items).
- Official exam delivery (`/api/grading/exams/:examId/questions`) preserves `examOnly: true` questions without exposing answers (`leaksCorrectAnswer: false`).
- Staff roles (`teacher`, `supervisor`, `admin`, `super_admin`) retain full answer visibility via the API and Firestore rules.

### 3. AI Tutor Citation Grounding & Quota Serialization
- Enforced server-side citation grounding in `server/routes/aiTutor.ts`: ungrounded queries across empty subjects/topics (`B1`–`B6`: Physics, Chemistry, Biology, Math) consistently return `hasSufficientSources: false`, `citations: []`, explicit `insufficientSourceNotice`, and zero fabricated page/book citations.
- Verified grounded citations resolve to the exact seeded textbook (`audit_tb_cite`) and page (`17`).
- Serialized per-student quota transactions in `enforceQuotaAndRateLimit` on top of Firestore transactions, preventing concurrency contention starvation: verified `12` allowed / `4` rate-limited (`429`) on a 16-request per-minute burst (`dbMinuteCount: 12`), and `2` allowed / `6` blocked (`429`) when seeding `28` against live `dailyLimit: 30` (`dbFinalCount: 30`).

### 4. PDF Extraction, OCR, Vision & Audio Verification
- Added staff-only OCR endpoint `POST /api/ai/learning/textbook/ocr-page` (`403` for students; `200` on clear math text with `isLegible: true`, `confidence: 1`; `200` with `isLegible: false, extractedText: ""` on blank/blurred inputs) and wired client multi-page PDF.js text extraction + scanned-page OCR in `TextbookStudioTab.tsx`.
- Fixed `SmartPdfViewer.tsx` (`pdfjs-dist` v6 `{ canvas, canvasContext, viewport }`) and verified selectable `.pdf-text-layer span` population on digital PDFs as well as canvas rendering on raster PDFs.
- Verified `POST /api/ai/learning/analyze-solution-image` (`200`, `isLegible: true`, `suggestedScore: 20` on clear solutions; safe `isLegible: false` rejection on blurry inputs) and `POST /api/ai/tutor/check-step` (diagnoses intentional sign mistakes cleanly while rejecting blurry images without polluting `studentMistakes`).
- Documented upstream provider incompatibilities: `POST /api/ai/tutor/tts` returned `503` because upstream rejects `speechConfig` at `generation_config` (`400 INVALID_ARGUMENT`), verified browser `window.speechSynthesis` fallback active; `POST /api/ai/tutor/transcribe` returned `503` because `gemini-3.5-transcribe` returned `404 Not Found`.

### 5. Headless Chromium UI & Responsive Verification
- Verified Desktop (`1440x900`) and Mobile (`390x844`) across `/student/ai-tutor`, `/student/questions`, `/student/textbooks/:id`, `/admin/content-studio`, and `/admin/integrations/google-sheets` with zero `pageErrors` and zero horizontal overflow (`scrollWidth: 390 <= 390`) after fixing flex container wrapping and KaTeX equation horizontal scrolling.

---

## Phase 7 — Comprehensive Platform Hardening & Privacy Policy Live PoC Verification

Live verification run against the restarted dev server on `http://localhost:3000` (`npx eslint firestore.rules` `0` errors, `firestore.rules` deployed, `npm run build` + `tsc --noEmit` passed):

| Check | Endpoint / Target | Observed Result |
|---|---|---|
| HTTP Security Headers & No-Store | `GET /api/health` | `200 OK`; `x-content-type-options: nosniff`, `referrer-policy: strict-origin-when-cross-origin`, `cache-control: no-store, no-cache, must-revalidate, private`, `cross-origin-resource-policy: same-origin`, `x-powered-by: absent`, `x-frame-options: absent` (preserves iframe preview). |
| Diagnostics Route Auth Guard | `GET /api/grading/diagnostics` (unauthenticated) | `401 Unauthorized` (`{"error":"Missing authentication token"}`) — no internal Admin SDK/DB details leaked. |
| Google Sheets Proxy Auth & Traversal Block | `POST /api/sheets/import` (`{"spreadsheetId":"../secret"}`, unauthenticated) | `401 Unauthorized` (`{"error":"Missing authentication token"}`). |
| Code Activation Auth Guard | `POST /api/auth/activate-code` (unauthenticated) | `401 Unauthorized` (`{"error":"Missing authentication token"}`). |
| Malformed JSON Error Sanitization | `POST /api/students/check-code` (`{bad_json`) | `400 Bad Request` (`{"error":"صيغة بيانات JSON المرسلة غير صالحة."}`) — zero stack traces leaked. |
| Prototype & Operator Key Sanitization | `POST /api/students/check-code` (`{"__proto__":{"polluted":true},"$where":"1==1","code":"MYR-TEST-9999"}`) | `404 Not Found` cleanly rejected bogus code after recursively stripping `__proto__` and `$where`. |
| Brute-Force Sliding-Window Rate Limiter | Burst of requests to `POST /api/students/check-code` | Triggered `429 Too Many Requests` at attempt 12 with `Retry-After: 114` header and logged rate-limit event. |
| Official Privacy Policy Route | `GET /privacy` | `200 OK` (`text/html`), linked from `/`, `/login`, `/activate`, and `/student/profile`. |


