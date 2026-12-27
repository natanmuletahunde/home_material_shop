# Progress report

Last updated: 27 December 2026

| Stage | Status |
|---|---|
| A. Market research | Desk research done; interviews and legal review open |
| B. Competitor analysis | Desk research done; interviews open |
| C. Requirements | Decisions D-01 to D-18 **approved** |
| D-J. Detailed design | **Approved** 27 December 2026 |
| K. Implementation | **All 20 steps built**; what still needs the project owner is in the [task list](TASKS.md) |
| L. Testing | 667 automated tests pass; see the [testing report](TESTING.md) |
| Deployment | Ready and tried on this computer. **Not online yet**: it needs accounts in the owner's name, see the [deployment guide](DEPLOYMENT.md) |

## Files

| File | Content |
|---|---|
| [decisions.md](requirements/decisions.md) | Approved decisions |
| [SRS.md](requirements/SRS.md) | Requirements |
| [01-roles-and-permissions.md](design/01-roles-and-permissions.md) | Stage D |
| [02-business-logic.md](design/02-business-logic.md) | Stage E |
| [03-database.md](design/03-database.md) | Stage F |
| [04-architecture.md](design/04-architecture.md) | Stage G |
| [05-localisation.md](design/05-localisation.md) | Stage H |
| [06-screens.md](design/06-screens.md) | Stage I |
| [07-api.md](design/07-api.md), [openapi.yaml](design/openapi.yaml) | Stage J |
| [TASKS.md](TASKS.md) | Stage K steps and outside work |
| [TESTING.md](TESTING.md) | Stage L results |
| [DEPLOYMENT.md](DEPLOYMENT.md) | Step 20: hosting, Android app, settings, backup and restore |
| [01-market-research.md](research/01-market-research.md), [02-competitor-analysis.md](research/02-competitor-analysis.md), [candidate-suppliers.csv](research/candidate-suppliers.csv) | Stages A and B |

## Design checks done

- Stock reservation, duplicate checkout, cash limit and accept-or-cancel conflicts were tested on a temporary MongoDB. All passed; results are in the database document.
- The API file passes an OpenAPI validator. The remaining warnings only concern missing group descriptions.
- References between requirements, design and tasks were checked by script.

## Known issues

- The project folder name contains a space, which can break Android builds made on this computer. Tests, the browser version and the Android bundle work here.
- This computer has no Android SDK and 7.3 GB of memory. The plan uses cloud builds and a real phone.
- Git Bash does not start here; PowerShell works.
- Enacted legal texts were not read.
- Truck hours, the official list of sub-cities, and the TIN format must be confirmed.
- Amharic text is a draft.
- The app uses the phone's own font instead of Noto Sans Ethiopic.
- **There are no real goods yet.** All goods, shops and people are made up and named TEST. The real categories, units and names must come from suppliers.
- Every category whose goods need a licence must be given the exact licence words. Nobody has confirmed them yet.
- **In the demonstration the login code is fixed**, also as the second factor of the administrator. Production refuses to start this way.
- **No SMS provider.** Real customers cannot log in until one is chosen and its adapter is written.
- Files are kept in the database. That is enough for a demonstration; a large service needs the S3 adapter (D-04).
- Files are not scanned for viruses. Type and size are checked, and only the people concerned can open them.
- The app sends photos only. The server also accepts PDF.
- Google Maps has not run with a real key. Without one, distances are estimated and marked as an estimate.
- Goods missing from a partial delivery are not put back into stock automatically. The shop must correct its count.
- The first visit in a browser takes about 15 seconds on slow 3G. The installed Android app does not have this wait.
- `pnpm audit` reports two moderate faults in `minimatch`, used by Expo's build tool. It is not part of the server or the app.
- Expo recommends Jest 30; the project uses 29. This concerns only the tests.
- The free server sleeps after 15 minutes without visitors and then needs about a minute to start.
- The app sets the same hours for every open day. The server already accepts different hours per day.
- Onboarding does not ask for a city, because only Addis Ababa and Sheger City are served.
- The app name, its icon and its permanent store identifier are provisional.

## Changes to the design made while building

| Change | Reason |
|---|---|
| A replaced refresh token still works for 30 seconds | A reply lost on a weak network would otherwise log people out |
| Staff accounts cannot log in with an SMS code | It would bypass the second factor |
| `POST /auth/admin/refresh` added | The website keeps its tokens in cookies |
| New errors `REGISTRATION_REQUIRED` and `ADMIN_LOGIN_REQUIRED` | The app must know when to ask for a name |
| Roles are read on every request instead of cached for 60 seconds | Blocking works at once |
| Invitations to staff and drivers must be accepted | Nobody is added to a business against their will, and an owner cannot find out who has an account |
| Changing the licence, TIN or legal name hides an approved shop until checked | Otherwise a shop could be approved and then change identity |
| New and moved branches need a confirmed location | Same reason; VER-04 |
| New endpoints: supplier file for reviewers, confirm location, own document, own invitations | Missing in the approved list |
| A TIN is reserved only from submission on, and freed by a rejection | Nobody can block a competitor's TIN with a draft |
| Categories list the units their goods may be sold in, and the server checks weight, volume and factor | A wrong factor would make an offer look cheaper |
| All prices expire when the VAT registration changes | The old price may contain the wrong tax |
| An offer shows its item name, comparison unit, stock and the reason for hiding | The app would need several requests for one line |
| New endpoints: all categories and items for administrators, item search and single offer for suppliers, removing an item | Missing in the approved list |
| New errors `LICENCE_NEEDED`, `BELOW_RESERVED`, `OUT_OF_STOCK`, `IDEMPOTENCY_MISMATCH` | The app must explain each case |
| Item attributes are not checked against the category | The real attributes are not known yet |
| The server refuses to start before `pnpm db:setup` | Without unique indexes one number could get two accounts |

| The dashboard follows a template chosen by the project owner, in the green of the app | Request of the project owner |
| A demonstration mode with a fixed code and made-up numbers | Clients can try the app before an SMS provider exists |
| Files can be kept in the database | The server works without a separate storage account |
| Logging out of the app no longer ends the administrator's session in the same browser | Found in the browser test |
| Backups leave out logins and counters | They are short-lived, and stolen copies must not open accounts |
