# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

NestJS (v11) REST API backend for "Bulmar" — a wedding planner platform with customer and vendor roles. TypeScript, TypeORM, PostgreSQL. Swagger docs served at `/api` (only outside production, or when `SWAGGER_ENABLED=true`).

## Commands

```bash
npm run start:dev      # run with watch mode (primary dev loop)
npm run start:debug     # watch mode with --inspect-brk
npm run build           # nest build
npm run lint            # eslint --fix on src, apps, libs, test

npm run test            # jest unit tests (*.spec.ts, colocated with source)
npm run test:watch
npm run test:cov
npm run test:e2e        # uses test/jest-e2e.json config (fully mocked, never touches a database)

# run a single test file
npx jest src/modules/master/roles/roles.service.spec.ts
# run tests matching a name
npx jest -t "should create a role"
```

Jest root is `src/` (see `jest` key in `package.json`); unit tests are `*.spec.ts` colocated next to the code they test. `test/` holds the e2e suites (`*.e2e-spec.ts`, supertest + mocked repositories, `FakeJwtGuard`): `feedback-flow`, and `test/security/*` — the security regression suites (auth/OTP/reset password, access control & data exposure, rate limiting/headers). E2E and unit tests must stay fully mocked: never import `AppModule` (it opens a real TypeORM connection to the `.env` database).

Requires a `.env` file (not committed) with DB, JWT, mail, crypto, and OTP settings. `ConfigModule` validates it at startup (`src/common/config/env.validation.ts`): required keys missing = startup error; secrets (`JWT_SECRET`, `CRYPTO_SECRET_KEY`) shorter than 32 chars = warning in dev, **startup error when `NODE_ENV=production`**.

| Key | Purpose |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_USERNAME`, `DB_PASSWORD`, `DB_DATABASE` | Postgres connection |
| `DB_SSL` | `true` enables TLS to Postgres (default off); `DB_SSL_REJECT_UNAUTHORIZED=false` only for self-signed server certs |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Access-token signing (HS256 only). Also keys the OTP digest and (suffixed `:pwd-reset`) the reset token |
| `CRYPTO_SECRET_KEY` | AES key for the *transport* cipherText of passwords (see Auth) |
| `PASSWORD_ESCROW_PUBLIC_KEY` | RSA public key (PEM, base64 one-liner) used to write `users.password_encrypted`. Required in production. Generate with `scripts/generate-escrow-keypair.ts` |
| `RESEND_API_KEY`, `MAIL_FROM_NAME`, `MAIL_FROM_ADDRESS` | OTP email |
| `OTP_EXPIRES_IN_MINUTES`, `OTP_RESET_SESSION_MINUTES` | OTP lifetime / reset-token lifetime |
| `TRUST_PROXY` | Express `trust proxy` (default `loopback`). The frontend reaches the API through a Next.js proxy (`/backend-api`), so `req.ip` (used for rate limiting and the S&K acceptance IP) is only correct when this matches your real proxy topology (number of hops, or subnet list). Never set `true` on a directly exposed server |
| `SWAGGER_ENABLED` | `true`/`false` forces Swagger on/off; unset = on unless `NODE_ENV=production` |
| `NODE_ENV` | Set `production` in production (disables Swagger, enforces strict env validation) |

`TypeOrmModule` runs with `synchronize: false`, so schema changes are not applied automatically from entities — there is currently no migrations folder, so schema is managed externally (hand-written SQL in `sql/`, run before deploy).

## Architecture

### Module layout

All feature modules live under `src/modules/master/<feature>/`, each following the same Nest convention:

```
<feature>/
  <feature>.module.ts
  <feature>.controller.ts       # HTTP layer, decorated with @ApiTags/@ApiBearerAuth/@UseGuards(JwtAuthGuard)
  <feature>.service.ts          # business logic + TypeORM repository access
  dto/                          # class-validator DTOs (create/update/find-all)
  entities/                     # TypeORM entities, table schema `master`
  decorators/<feature>-swagger.decorator.ts   # composed @ApiOperation/@ApiResponse decorators, kept out of the controller
```

`src/modules/public/` holds the order/payment/review/notification/dashboard modules. `src/common/` holds shared pieces: `auth/` (CallerContextService, AdminGuard), `errors/` (AppException + `AppErrorCode`), `response/`, `upload/` (validation + multer limits), `throttler/` (rate limiting), `http/` (trust-proxy / helmet / swagger flag), `config/` (env validation). `src/config/`, `src/database/`, `src/common/request/` are empty scaffolding. `scripts/` holds local-only operator scripts (excluded from `nest build` via `tsconfig.build.json`).

### Cross-cutting response envelope

Every controller response is wrapped by a global interceptor, not built manually in controllers:

- `ResponseInterceptor` (`src/common/response/interceptor/response.interceptor.ts`) wraps all handler returns as `{ status, message, data }`. If the returned value has a `meta` key (pagination), it's reshaped to `{ status, message, data: data.data, meta: data.meta }` instead — services that paginate should return `{ data, meta }`-shaped (or `{ data, total, pageNumber, pageSize }`, see below) objects.
- The message comes from the `@ResponseMessage('...')` decorator (`src/common/response/decorators/response-message.decorator.ts`) applied per-route handler; defaults to `'Success'` if omitted.
- Registered globally in `src/main.ts` alongside `ClassSerializerInterceptor` (which enforces `@Exclude()` fields on entities, e.g. `User.passwordHash`) and a global `ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true })`.

Note: list endpoints currently return `{ data, total, pageNumber, pageSize }` from services (see `RolesService.findAll`) rather than `{ data, meta }` — the interceptor's `meta` check only special-cases the latter shape, so as written these list responses get double-wrapped into `data: { data, total, pageNumber, pageSize }`. Be aware of this when touching pagination — don't assume the interceptor already normalizes it.

### Auth & security model

- JWT auth via `@nestjs/passport` + `passport-jwt`. `JwtStrategy` (`src/modules/master/auth/strategies/jwt.strategy.ts`) validates the bearer token (algorithm pinned to HS256, `jti` required and checked against the revocation table) and then loads the user's auth state on **every request**: inactive/deleted accounts get 401, and tokens issued before `users.password_changed_at` are rejected (changing/resetting a password logs out all other sessions). `JwtAuthGuard` is applied per-controller with `@UseGuards(JwtAuthGuard)` (opt-in per controller, not global).
- Login (`AuthService.validateUser`): the password is verified **first**, only then account status — `401 ACCOUNT_INACTIVE` (inactive/deleted) and `403 EMAIL_NOT_VERIFIED` — so those messages are not an enumeration oracle. Unknown emails still burn a bcrypt compare.
- Roles are many-to-many via the `UserRole` join entity (`src/modules/master/user-roles/`), with an `isPrimary` flag marking a user's primary role. `AuthService.getUserRoles()` is the canonical way to resolve a user's primary role + full role list — reuse it rather than re-querying `UserRole` directly.
- **Password scheme** (`PasswordService`, `src/modules/master/cryptography/password.service.ts` — the only place that handles passwords; never touch `passwordHash` elsewhere):
  - *Transport*: the frontend calls `POST /cryptography/encrypt` and sends the returned cipherText as `password` to login / register / change-password. The plaintext inside is `v1:<epoch-ms>:<password>` (AES-256-CBC, `<iv>:<cipher>` base64), accepted for **10 minutes** only. This is transport wrapping, not storage. There is deliberately **no `/cryptography/decrypt` endpoint** (it used to make every stored password readable); do not add one.
  - *Storage*: `users.password_hash` = **bcrypt cost 12** (max 72 bytes, rejected above that). Because login only accepts fresh `v1:` cipherTexts, a leaked database value can never be replayed as a credential. `users.password_encrypted` = **RSA-OAEP-SHA256 escrow** of the password with `PASSWORD_ESCROW_PUBLIC_KEY` (column is `select: false` + `@Exclude`). The private key lives only with the system owner, **never on the server or in git**; `scripts/decrypt-password.ts` (run locally) opens it. Residual risk, by design: the escrow private key is a master key to every password — keep it in a password manager/offline, treat access as a UU PDP-relevant control, and rotate the keypair + re-escrow if it is ever exposed.
  - *Legacy hashes* (AES `iv:cipher`, no `$2` prefix) are still verified, then **lazily upgraded on successful login** (`needsUpgrade`; the upgrade does not touch `password_changed_at`). `scripts/migrate-passwords.ts` upgrades everyone at once; afterwards rotate `CRYPTO_SECRET_KEY` so old cipherTexts (and any leaked legacy DB values) die.
  - Policy (`assertStrength`): ≥8 chars, 1 uppercase, 1 digit, 1 symbol, ≤72 bytes — applied on register, reset, and admin create/update of users. `PUT /users/:id` by a non-admin cannot send `password` or change `email` (403); users change passwords via forgot-password.
- OTP flow (`src/modules/master/auth/otp/otp.service.ts`) backs email verification, resend, and forgot-password. `OtpPurpose` distinguishes `REGISTER` vs `FORGOT_PASSWORD`. Hardening rules: the newest OTP per `(userId, purpose)` is the active one; stored as an **HMAC-SHA256 digest** (key derived from `JWT_SECRET`), never plaintext, and the code is never logged; each guess atomically consumes one of 5 attempts (`UPDATE … WHERE attempt_count < 5`) before the code is compared, and marking it used is atomic too; **60 s cooldown** per `(user, purpose)` (`429 OTP_COOLDOWN`) and **max 5 sends/hour** (`429 OTP_QUOTA_EXCEEDED`). `resend-otp`/`forgot-password` always answer a generic `sent: true` (also for unknown emails, and for `register` on an already verified email) to avoid user enumeration.
- **Reset token**: `POST /auth/verify-otp` with purpose `forgot_password` returns `resetToken` (JWT signed with `JWT_SECRET + ':pwd-reset'`, claims `sub`, `otpId`, `typ: pwd-reset`, lifetime `OTP_RESET_SESSION_MINUTES`). It can never validate as an access token and vice-versa. `POST /auth/change-password` takes `resetToken` (no `email` field anymore); the user comes from the token, the session is single-use (`consumeForgotPasswordSession` atomically clears `verified_at`), and changing the password stamps `password_changed_at`. Invalid token → `400 RESET_TOKEN_INVALID`.
- **Rate limiting** (`@nestjs/throttler`, in-memory storage — switch to a Redis storage if you ever run more than one instance): a global per-IP limit (100/min, `ThrottlerGuard` registered as `APP_GUARD` in `AppModule`) plus `@StrictThrottle(limit, ttlMs)` (`src/common/throttler/`) on login, verify-otp, resend-otp, forgot-password, change-password, register/*, and cryptography/encrypt, tracked per **IP + lower-cased body email**. Exceeding → HTTP 429. `req.ip` depends on `TRUST_PROXY` (see env table); `getRequestMeta` (terms acceptance IP) uses `req.ip` and never reads `X-Forwarded-For` directly.
- **HTTP hardening**: `configureSecurity` (`src/common/http/security-setup.ts`, called in `main.ts`) sets `trust proxy` and `helmet` (CSP disabled only while Swagger is on). Attachments are served with `X-Content-Type-Options: nosniff` and a sanitized `Content-Disposition`. Stored upload extensions come from the validated mimetype, not `originalname`.
- **Uploads**: every multer interceptor must pass `{ limits: uploadLimits(maxFiles) }` (`src/common/upload/upload-validation.ts`: 5 MB per file, bounded files/fields/field size) so oversize requests are rejected with 413 while streaming; content is still validated with magic bytes via `assertValidUpload(s)`.
- **Pagination**: every list DTO caps `pageSize` with `@Max(100)` (parameter list: 1000). Add `@Max` to any new list DTO. String DTO fields carry `@MaxLength`; user-supplied URLs (`logoUrl`, `avatarUrl`) must be `@IsUrl({ protocols: ['https'], require_protocol: true })`.
- **Admin detection** (`isAdminRoleName` in `CallerContextService`): a role is admin only if its name is exactly `admin` or `administrator` (case-insensitive) — *not* a substring match. The admin notification query uses the same list. Make sure the seeded admin role is named one of those.
- **Public data**: reviews and product listings visible to any logged-in user expose only public fields (`toPublicVendor` in `vendor-profile/vendor-public.mapper.ts`; review `customer → {id, fullName}`, `order → {id, orderNumber}`, `vendorProduct → {id, name}`). Never return raw `order`/`customer`/`vendor` relations from endpoints readable by other users.
- **Vendor verification integrity**: `POST /vendor-profile` ignores `status`/`isVerified`/`active` for non-admins (always DRAFT, unverified); `active` can only be changed by admins; a VERIFIED vendor who changes the primary bank account, business name, or adds verification documents is moved back to `PENDING_VERIFICATION` (`isVerified=false`) and admins are notified.
- Emails are sent via the Resend SDK (HTTP API, `RESEND_API_KEY`) in `MailService` (`src/modules/master/auth/mail/mail.service.ts`); send failures are logged, not thrown.
- `OtpService` is exported from `AuthModule` for reuse by other modules (e.g. `RegisterModule` uses it directly to send the post-registration verification email) — don't duplicate OTP logic in new modules, import `AuthModule`/inject `OtpService` instead.
- New error codes in `AppErrorCode` for the frontend: `ACCOUNT_INACTIVE` (401), `EMAIL_NOT_VERIFIED` (403), `OTP_COOLDOWN` / `OTP_QUOTA_EXCEEDED` (429), `RESET_TOKEN_INVALID` (400). Plain 429 from the throttler has no `code`.

### Operator scripts (`scripts/`, local only)

Run with `npx ts-node --transpile-only scripts/<name>.ts`. They are **never** run by build/test and the ones that use a database read `.env`, so point `.env` at the intended database first.
- `generate-escrow-keypair.ts --out <path outside repo> [--passphrase-env VAR]` — creates the RSA-4096 escrow keypair, prints `PASSWORD_ESCROW_PUBLIC_KEY=...` for the server env.
- `migrate-passwords.ts [--apply]` — dry-run by default; upgrades legacy AES hashes to bcrypt + escrow (idempotent).
- `decrypt-password.ts --key <private.pem> --email <email>` — opens one user's escrow with the local private key.

### Registration flow

`RegisterModule`/`RegisterService` orchestrates creating a `User` + primary `UserRole` + profile (`CustomerProfile` or `VendorProfile`) inside a single TypeORM transaction (`DataSource.transaction`), keyed off hardcoded role IDs (`ROLE_ID_CUSTOMER = 2`, `ROLE_ID_VENDOR = 3` — these assume seed data, not dynamic lookup by name). The password (transport cipherText) is decrypted, checked against the policy and hashed with `PasswordService` *before* the transaction starts. Sending the post-registration OTP happens *after* the transaction commits and its failure is swallowed (logged, not thrown) so a flaky mail server never rolls back a successful registration.

### Entities

Entities use snake_case DB columns via explicit `name:` mappings on `@Column`, camelCase TS properties, and all live in the Postgres `master` schema (`@Entity({ name: '...', schema: 'master' })`). Soft-delete-style `deletedAt`/`active` flags and `createdAt/createdBy/modifiedAt/modifiedBy` (or `updatedAt/updatedBy` — naming is inconsistent between entities, check the specific entity) audit columns are set manually in service code, not via TypeORM subscribers/decorators.

### Swagger

Swagger decorators are factored out of controllers into `decorators/<feature>-swagger.decorator.ts` files as composed decorator functions (e.g. `ApiFindAllRole()`), applied above each controller method. Follow this pattern for new endpoints rather than inlining `@ApiOperation`/`@ApiResponse` in the controller.
