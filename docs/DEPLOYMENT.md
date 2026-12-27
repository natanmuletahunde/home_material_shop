# Deployment guide

One server delivers everything under one address: the app at `/`, the administration at `/admin` and the API at `/api/v1`. It needs only Node 22 and a MongoDB replica set, so it can move to another host at any time (D-04).

**This guide sets up a demonstration with made-up data.** It is not ready for real customers. See [Before real use](#before-real-use).

## A. On this computer, without any account

Works at once, for phones in the same Wi-Fi. Leave the first command running, and enter the second one in another window:

```powershell
pnpm db:dev
```

```powershell
pnpm demo
```

It prints an address such as `http://192.168.1.10:4100`. Open it in Chrome on the phone, then choose **Add to Home screen** in the menu. Windows may ask whether Node may use the network: allow it for private networks.

"Use my place" and the camera need an https address, so they only work fully with part B.

## B. On the internet

### Accounts

Only you can create these, in your name. Use a strong password and two-step verification for each.

| Account | For | Plan |
|---|---|---|
| [GitHub](https://github.com/signup) | Keeps the code. Choose a **private** repository | Free |
| [MongoDB Atlas](https://www.mongodb.com/cloud/atlas/register) | Database | Free cluster |
| [Render](https://dashboard.render.com/register) | Runs the server | Free: 512 MB, stops after 15 minutes without visitors, then needs about a minute to start |
| [Expo](https://expo.dev/signup) | Builds the Android app | Free: up to 15 Android builds |

### 1. Database

1. Create a free cluster in Atlas, in a region near Frankfurt.
2. Under **Database Access**, add a user with a generated password and the role *Read and write to any database*.
3. Under **Network Access**, allow `0.0.0.0/0`, because the free server has no fixed address. The password is then the only protection, so it must be a long, generated one.
4. Copy the connection address. Put the password and a database name into it: `mongodb+srv://USER:PASSWORD@CLUSTER/home_materials_demo?retryWrites=true&w=majority`

### 2. Server

1. The code must be in the GitHub repository.
2. In Render choose **New**, then **Blueprint**, and select the repository. Render reads [render.yaml](../render.yaml).
3. Paste the connection address when Render asks for `MONGODB_URI`. All other secrets are created by Render.
4. Wait until the service is **Live**. The first start fills the database with made-up shops and orders.
5. Open `https://NAME.onrender.com/api/v1/health`. It must show `"status":"ok"`, `"database":true` and `"worker":true`.
6. The password of the administrator is in Render under **Environment**, `DEMO_ADMIN_PASSWORD`.

Open the address a few minutes before a presentation, so that the server is awake.

### 3. Android app

1. Enter the address of the server in [eas.json](../apps/mobile/eas.json) as `EXPO_PUBLIC_API_URL`.
2. Run these commands. The first asks for your Expo login, the second connects the project to your account:

```powershell
cd apps/mobile
```

```powershell
npx eas-cli login
```

```powershell
npx eas-cli init
```

```powershell
npx eas-cli build --platform android --profile demo
```

3. At the end it shows a link. Open it on the phone and install the app. Android asks once for permission to install apps from the browser.

A new app is only needed when the app itself changes. An iPhone app needs a paid Apple developer account; until then iPhones can use the browser version.

## Logins of the demonstration

| Who | Number | Code |
|---|---|---|
| Customer | 0900000001 | 123456 |
| Shop A, B, C | 0900000002, 0900000003, 0900000004 | 123456 |
| Driver of shop A, B, C | 0900000022, 0900000023, 0900000024 | 123456 |
| New shop that waits for approval | 0900000006 | 123456 |
| Administrator at `/admin` | 0900000009 | password and 123456 |

Only numbers from 0900000000 to 0900000099 are accepted, and no SMS is sent. Everybody who knows the address can log in as these made-up people, so **never enter real personal data**. The server refuses this mode when `NODE_ENV` is `production`.

A good sequence to show: compare cement prices as a customer, order from two shops, accept as the shop, deliver as the driver with the customer's code, then show the dashboard and approve the new shop as the administrator.

## Settings

| Name | Meaning |
|---|---|
| `NODE_ENV` | `development`, `staging` for demonstrations, or `production` |
| `PORT` | Port of the server |
| `PUBLIC_URL` | The https address that people open. Without it, links to files are wrong |
| `MONGODB_URI` | Database. Must be a replica set |
| `JWT_SECRET`, `OTP_PEPPER` | Two different random texts of at least 32 characters |
| `FIELD_ENCRYPTION_KEY` | 32 random bytes. **If it is lost, administrators must be set up again** |
| `SMS_PROVIDER`, `DEMO_CODE`, `DEMO_ADMIN_PASSWORD` | `demo` and its fixed code. `fake` is for this computer only |
| `STORAGE_PROVIDER` | `database` keeps files in MongoDB; `local` is for this computer only |
| `PUSH_PROVIDER` | `none` or `expo` |
| `GOOGLE_MAPS_API_KEY` | Optional. Without it distances are estimated and shown as an estimate |
| `RUN_JOBS` | `true` when the server also does the timed work. Otherwise run `node dist/worker.js` as a second process |
| `WEB_FOLDER` | Folder with the built websites |
| `TRUST_PROXY` | Number of proxies in front of the server. If all visitors share one address in the logs, limits per visitor hit everybody: correct this number |
| `CORS_ORIGINS` | Only needed when a website runs under another address |
| `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_DEMO` | Built into the app. Never put a secret here |

## Backup and restore

The free Atlas plan makes no backups for you. With the address of the database in `apps/api/.env`:

```powershell
pnpm db:backup
```

This writes a new folder in `apps/api/backups`, which Git ignores. It holds personal data and documents, so keep a copy in a safe place away from this computer. Logins are not included.

To restore, create a **new, empty** database, enter its address in `apps/api/.env`, and name the folder:

```powershell
pnpm db:restore backups/2026-12-27T07-44-13
```

The files are compared with their fingerprints first. A database that is not empty is refused, so nothing can be overwritten. Keep the same `FIELD_ENCRYPTION_KEY`. Afterwards everybody logs in again.

Save the database before every update with changed data rules, and practise a restore every three months.

## Update and return to the last version

- Every push to the main branch updates the server. The database rules are updated at the start.
- To go back, choose an earlier version in Render under **Events**, **Rollback**.

## Before real use

- [ ] Lawyer review, privacy policy and terms
- [ ] An SMS provider, with its adapter in `apps/api/src/platform`
- [ ] A paid server and database with automatic backups, in a country the lawyer agrees to
- [ ] `NODE_ENV=production`, a new empty database, new secrets, a real administrator from `pnpm admin:create`
- [ ] A restricted Google Maps key
- [ ] Final app name and store identifier (`com.homematerials.demo` is only for the demonstration)
- [ ] Amharic checked by a native speaker, and a test on several real phones
- [ ] Real categories, units and licence words, confirmed by suppliers
