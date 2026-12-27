# Stage G: Technical architecture

## 1. Overview

```mermaid
flowchart LR
    M["Mobile app<br/>Expo, one app, all roles"] --> A
    W["Admin website<br/>React + Vite"] --> A
    A["API<br/>Express"] --> D[("MongoDB<br/>replica set")]
    K["Worker<br/>jobs and messages"] --> D
    A --> S["Private file storage<br/>S3-compatible"]
    A --> G["Google Routes"]
    M --> GM["Google Maps SDK"]
    K --> F["Firebase Cloud Messaging"]
    K --> T["SMS provider"]
```

The API and worker share one codebase but run as two processes. A slow SMS provider therefore cannot slow down the app.

One backend application with clear modules is the right size for a pilot. Separate microservices would add cost without benefit.

## 2. Project structure

```
apps/
  api/src/
    modules/<name>/   routes, controller, service, model, validators, tests
    platform/         database, auth, errors, logging, storage, sms, push, maps
    jobs/             scheduled tasks and message sending
    server.ts  worker.ts
  mobile/src/
    navigation/  features/<name>/  components/  api/  stores/  i18n/
  admin/src/
    pages/  features/<name>/  components/  api/
packages/
  shared/src/         money, units, phone, calendar, statuses, request schemas, translations
docs/
```

**API modules:** auth, users, suppliers, locations, categories, products, offers, inventory, addresses, cart, checkout, orders, payments, refunds, deliveries, reviews, complaints, notifications, settings, audit, reports.

### Who may do what in the code

| Layer | Does | Must not |
|---|---|---|
| Route | URL, role check, validation | Contain logic |
| Controller | Turn a request into a service call | Touch the database |
| Service | Business rules and transactions | Know about HTTP |
| Model | Schema and indexes | Contain business decisions |
| Adapter | Talk to SMS, maps, storage, payments | Leak provider details |

Each outside service sits behind an interface with a fake version for tests, so providers can be changed (NFR-12).

## 3. Versions

Checked against the npm registry and official documentation on 26 December 2026.

| Part | Version | Note |
|---|---|---|
| Node.js | 22.13 or later | 22.22 is installed here |
| Expo SDK | 58 | Android 7+, iOS 16.4+ |
| React Native / React | 0.88 / 19.3 | Set by Expo 58. **Do not install 0.89**, the newest on npm |
| TypeScript, mobile | 6.0 | Version in Expo's own template |
| NativeWind | 4.2 with **Tailwind 3.4** | NativeWind's guide pins Tailwind 3.4; version 5 is still a release candidate |
| Tailwind, admin website | 4.3 | Separate from mobile |
| react-native-maps | 1.29 | Pinned by Expo 58 |
| Express / Mongoose / Zod | 5.3 / 9.13 / 4.6 | |
| TanStack Query / Zustand / React Hook Form | 5 / 5 / 7 | |
| Vite / Vitest | 8 / 5 | |
| MongoDB | 8.0 | Installed here |

Packages are managed with **pnpm workspaces** in "hoisted" mode, which React Native tools handle best.

## 4. Mobile app

- **One app, several roles** (D-14). After login the app opens the section for the active role.
- **Server data** lives in TanStack Query. **Zustand** holds only local state: language, active role, unfinished forms.
- **Tokens** are kept in SecureStore only.
- **Offline:** recent data is saved in SQLite. Driver updates go into a queue and are sent in order when connected. Checkout is never queued, because prices could change.
- **Images** are resized on the phone to at most 1,280 px before upload, and shown as small thumbnails in lists.
- **Expo Go is not enough.** Android push notifications need a development build.

### Building on your computer

| Finding | Recommendation |
|---|---|
| No Android SDK installed; 7.3 GB of memory | Use Expo's cloud builds (EAS) and test on a real Android phone. An emulator would be very slow |
| The project folder name contains a **space** | Android build tools can fail on such paths. Move the project to `C:\dev\home-materials` before coding |
| Git Bash does not start | Use PowerShell; project scripts will be written in Node, so they work anywhere |

iPhone builds need a paid Apple developer account.

## 5. Security design

| Topic | Design |
|---|---|
| Access token | JWT, 15 minutes, holds user ID and session ID only |
| Refresh token | Random, 30 days, replaced on every use, stored as a hash. Reusing an old one ends that session. The token just replaced stays valid for 30 s, because replies can get lost on weak networks |
| Login code | 6 digits, 5 minutes, 5 attempts, stored as a keyed hash |
| Code limits | 3 per phone per 15 minutes, 10 per day; also limited per network address |
| Admin login | Password (Argon2id) plus authenticator app; tokens kept in secure cookies with CSRF protection, for at most 12 hours. The website and API must share one domain. Staff accounts cannot log in by SMS code |
| Role changes | Roles are read from the database on every request, so blocking takes effect immediately |
| Uploads | Direct to private storage through a 5-minute link; real size and first bytes checked before a file is attached; a sent file cannot be replaced; at most 10 MB |
| Push messages | Carry only an ID and a general text, because they pass through servers abroad |
| Secrets | Checked at startup; the server refuses to start if one is missing |

## 6. External services

| Service | Choice | Reason |
|---|---|---|
| Maps | Google Maps Platform | As required; SDK in the app, Routes from the server |
| Files | S3-compatible storage | You listed Cloudinary as one option. S3-compatible storage can also run inside Ethiopia, which keeps D-04 open |
| Push | Firebase Cloud Messaging | As required |
| SMS | Adapter; provider to be chosen | AfroMessage is one candidate. Compare price, delivery on both networks and sender ID |
| Payment | Adapter only | No online payment in release 1 |

**If a service fails:**

| Service down | What users notice |
|---|---|
| Google Routes | Estimated delivery fee, confirmed by the supplier |
| Push | Nothing critical; SMS still arrives |
| SMS | Login fails for new sessions; an alert goes to administrators and a second provider can be switched on |
| File storage | Photos wait on the phone; delivery can still be completed |

## 7. Environments and configuration

| Environment | Data | Services |
|---|---|---|
| Local | Generated test data | All fakes |
| Staging | Generated test data | Real maps, test SMS numbers |
| Production | Real | Real. **Location waits for legal advice** (D-04) |

| Variable | Used by | Purpose |
|---|---|---|
| `NODE_ENV`, `PORT`, `LOG_LEVEL` | API | Basics |
| `MONGODB_URI` | API, worker | Must include a replica set |
| `JWT_SECRET`, `OTP_PEPPER`, `DELIVERY_CODE_SECRET` | API, worker | At least 32 random bytes each |
| `FIELD_ENCRYPTION_KEY` | API | Encrypts admin two-factor secrets |
| `CORS_ORIGINS` | API | Admin website address |
| `TRUST_PROXY` | API | Number of proxies in front of the server; a wrong value lets callers fake their address |
| `STORAGE_PROVIDER` | API, worker | `local` for development only. `database` keeps files in MongoDB, which suits a demonstration and a small pilot. The S3 adapter is written once hosting is chosen (D-04) |
| `PUBLIC_URL` | API, worker | Address of the API as phones see it; used in local file links |
| `S3_ENDPOINT`, `S3_BUCKET`, `S3_KEY`, `S3_SECRET` | API, worker | File storage, with the S3 adapter |
| `GOOGLE_ROUTES_KEY` | API | Server key, restricted to Routes |
| `GOOGLE_MAPS_ANDROID_KEY`, `GOOGLE_MAPS_IOS_KEY` | Mobile build | Restricted to the app |
| `FCM_CREDENTIALS_FILE` | Worker | Path to the credentials file |
| `SMS_PROVIDER`, `SMS_API_KEY`, `SMS_SENDER_ID` | Worker | SMS |
| `EXPO_PUBLIC_API_URL`, `VITE_API_URL` | Mobile, admin | API address; public by design |

An `.env.example` with empty values will be committed. Real `.env` files never will.

## 8. Quality checks

| Level | Tool | Covers |
|---|---|---|
| Unit | Vitest | Money, units, deadlines, status rules |
| Integration | Vitest with a real local MongoDB replica set | Services, permissions, simultaneous orders |
| API contract | OpenAPI file | Responses match the specification |
| Mobile components | Jest with React Native Testing Library | Forms and states |
| End to end | Maestro on a real phone | Main workflows, slow network |

Tests, type checks and linting must pass before each stage is reported as finished.

## 9. Monitoring

Structured logs with request IDs, a health endpoint for the API, a heartbeat for the worker, and alerts for: failed SMS above 10%, unsent messages older than 5 minutes, stock differences, and error rate above 2%.
