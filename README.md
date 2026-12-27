# Home Construction Materials Marketplace (Ethiopia)

A mobile marketplace where customers compare the **full delivered price** of building materials from verified suppliers, order them, and pay the supplier on delivery.

**Status:** all 20 steps are built and tested, ready for a demonstration with made-up data. It is not ready for real customers: see [what is missing](docs/DEPLOYMENT.md#before-real-use).

## Show it to somebody

Leave the first command running, and enter the second one in another window. It prints the address for phones in the same Wi-Fi, and the logins:

```powershell
pnpm db:dev
```

```powershell
pnpm demo
```

For the internet and an Android app, follow the [deployment guide](docs/DEPLOYMENT.md).

## Start here

1. [Progress report](docs/PROGRESS.md)
2. [Approved decisions](docs/requirements/decisions.md)
3. [Requirements](docs/requirements/SRS.md)
4. [Business logic](docs/design/02-business-logic.md)
5. [Task list](docs/TASKS.md)
6. [Testing report](docs/TESTING.md)
7. [Deployment guide](docs/DEPLOYMENT.md), with all settings, backup and restore

## Folders

| Folder            | Content                                                            |
| ----------------- | ------------------------------------------------------------------ |
| `apps/api`        | Server: Express and MongoDB, one folder per topic in `src/modules` |
| `apps/mobile`     | Expo app for customers, suppliers and drivers                      |
| `apps/admin`      | Administration website: React and Vite                             |
| `packages/shared` | Money, units, calendars, translations and input rules used by both |
| `docs`            | Requirements, design and reports                                   |

## Run it on this computer

You need Node 22.13 or newer, pnpm 10 and MongoDB 8. Set up once:

```powershell
pnpm install
```

Copy `apps/api/.env.example` to `apps/api/.env` and fill in the three secrets as described there. Then start the database and leave it running. It is separate from any MongoDB service you already have.

```powershell
pnpm db:dev
```

In a second window, prepare the database and add made-up test people and goods. The goods all have names beginning with TEST:

```powershell
pnpm db:setup
```

```powershell
pnpm db:seed
```

Start the server, and in a third window the app. Press `w` for the browser, or scan the code with Expo Go on a phone.

```powershell
pnpm dev:api
```

```powershell
pnpm dev:mobile
```

- **Other messages**, such as approvals, are sent by the worker. Start it in its own window with `pnpm dev:worker`; its messages go to the same file as the login codes.
- **Documents** are kept in `.dev/files`.
- **Login codes** are not sent by SMS. They are written to `.dev/sms.log`.
- **On a real phone**, copy `apps/mobile/.env.example` to `apps/mobile/.env` and enter this computer's network address. Put the same address in `PUBLIC_URL` in `apps/api/.env`, or documents cannot be sent. Both must use the same Wi-Fi.
- **Administrators** are created with `pnpm admin:create`.

## Check everything

```powershell
pnpm check
```

## Technology

Expo and React Native, Node.js and Express, MongoDB, and a React administration website, all in TypeScript. Details are in the [architecture](docs/design/04-architecture.md).

## Rules for this project

- Never commit passwords, keys or `.env` files.
- Never use real customer payments or production data in tests.
- Suppliers in the research file are only _discovered_. None has agreed to join.
