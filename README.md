[![CI/CD - Build and Publish Docker Image](https://github.com/ecotaxa/ecopart_front/actions/workflows/ci.yml/badge.svg)](https://github.com/ecotaxa/ecopart_front/actions/workflows/ci.yml)
[![codecov](https://codecov.io/github/ecotaxa/ecopart_front/graph/badge.svg?token=A5RXX8GAU2&branch=main)](https://codecov.io/github/ecotaxa/ecopart_front)

# Ecopart Frontend

Modern React frontend for the Ecopart platform.

This project is intentionally **strict**, **predictable**, and **scalable**.
All architectural choices are made to avoid long-term technical debt.

## 🚀 Getting started

```bash
cp .env.example .env     # VITE_BACKEND_URL — the backend the dev proxy forwards to (default http://localhost:4000)
npm ci
npm run dev              # http://localhost:5173, API calls proxied to VITE_BACKEND_URL (see vite.config.ts)
npm run build            # type-check (tsc -b, strict: tsconfig.app.json) + vite build
npm run lint
npm test
```

`.env` is git-ignored (local machine only); `.env.example` is the committed template.

| Variable | Default | Role |
|---|---|---|
| `VITE_BACKEND_URL` | `http://localhost:4000` (dev) | Backend URL; `/api` in the production image (build arg in `ci.yml`). |

---

## 🧱 Technology Stack

### Core

* **React 19** — UI library
* **TypeScript** — type safety, refactoring confidence
* **Vite** — fast dev server and build tool

### UI

* **MUI (Material UI)** — component library
* **Emotion** — styling engine used by MUI
* **Centralized theme** — no inline chaos

### State & Data

* **TanStack Query** — server state (API data, caching)
* **Zustand** — client state (auth, UI state)
* **Fetch API** — simple, explicit HTTP (Axios ready if needed)

### Routing & Auth

* **React Router v7** (`react-router-dom`, data router)
* **Cookie session** — httpOnly cookies set by the backend (see Authentication Strategy)
* **Protected routes**

### Tooling

* **ESLint** — code quality
* **Absolute imports (`@/...`)** — no relative path hell

---

## 🏗️ Architecture Overview

The project uses a **feature-based (vertical slice) architecture**.

### Why this architecture?

* High cohesion, low coupling
* Features are easy to add, remove, or refactor
* Scales to large codebases and teams
* Avoids “global folder spaghetti”

> **Rule of thumb**
> If you delete a feature, you should delete **one folder**.

---

## 📁 Project Structure

```txt
src/
├─ app/                # Application infrastructure
├─ config/             # api.ts: API_BASE_URL, read from the environment
├─ features/           # Business features (vertical slices): about, admin, auth, errors,
│                      #   explore, home, notifications, projects, userProfile
├─ shared/             # Truly reusable code
├─ theme/              # Design system & MUI theme
├─ main.tsx            # Application entry point
```

---

## 🧠 Dependency Direction (IMPORTANT)

```
app → features → shared
```

Forbidden:

```
features → app
shared → features
```

This prevents circular dependencies and architectural decay.

---

## 🔧 `app/` — Application Infrastructure

Contains **global wiring**, nothing business-specific.

```txt
app/
├─ App.tsx                 # Router root (waits for the auth bootstrap)
├─ router.tsx              # All routes, lazy-loaded pages, MainLayout as layout route
├─ providers.tsx           # MUI, React Query, ConfirmDialogHost, AuthBootstrap
├─ AuthBootstrap.tsx       # GET /auth/user/me at start-up; session-expired handler
├─ ProtectedRoute.tsx      # Auth guard (remembers the requested page)
├─ PublicOnlyRoute.tsx     # Login / register: bounce authenticated users
├─ AdminRoute.tsx          # Admin console guard
├─ RouteErrorPage.tsx      # errorElement of the route tree
├─ PageFallback.tsx        # Suspense fallback while a page chunk loads
└─ layouts/
   ├─ MainLayout.tsx       # App shell: TopBar + announcement banner + <Outlet />
   ├─ TopBar.tsx
   └─ GlobalAnnouncementBanner.tsx
```

### Example: Protected Route

```tsx
<ProtectedRoute>
  <ProjectsPage />
</ProtectedRoute>
```

Why:

* Centralized auth enforcement
* Features don’t care about auth logic

---

## 🧩 `features/` — Business Logic (Vertical Slices)

Each feature is a **self-contained vertical slice** of the application.

A feature may include **any code required to implement that business domain**, as long as it remains internal to the feature.

Typical structure:

### Example: `auth` feature

```txt
features/auth/
├─ pages/          # Route-level components
├─ components/     # Feature-specific UI components
├─ hooks/          # Feature-specific hooks
├─ api/            # API calls related to the feature
├─ store/          # Feature state (Zustand, local state)
├─ types/          # Feature-specific TypeScript types
└─ index.ts        # Public feature API (only when other features / app need more than the pages)
```

### What belongs in a feature

A feature **may contain**:

* Route-level pages
* Feature-specific components
* Feature-specific hooks
* API access related to the feature
* Local or global state related to the feature
* Feature-specific types and utilities

### What does **not** belong in a feature

* Cross-feature shared components
* Global layout or routing logic
* Generic utilities usable outside the feature
* Application-wide providers or configuration

Those belong in `shared/` or `app/`.

---

## Rule of ownership

> **If a component or hook is only used by one feature, it belongs to that feature.**

Only promote code to `shared/` when:

* It is reused by **multiple features**
* It is not tied to a specific business domain

This rule prevents premature abstraction and keeps features cohesive.

---

### Example: Auth API

```ts
// features/auth/api/auth.api.ts
import { http } from "@/shared/api/http";

export async function fetchMe(): Promise<User> {
  // The shared http() wrapper: cookies, 401 → refresh → retry, ApiError mapping
  return http<User>("/auth/user/me");
}
```

API helpers go through `http()` (see `shared/api/http.ts` below). The login and
logout calls are the exception: they use a plain `fetch(API_BASE_URL + …, { credentials: "include" })`,
since a wrong password (401) must surface as `InvalidCredentialsError` instead of
triggering a token refresh.

### Example: Feature export

```ts
// features/auth/index.ts
export { default as LoginPage } from "./pages/LoginPage";
export { useAuthStore } from "./store/auth.store";
```

**Pages are code-split**: `app/router.tsx` lazy-loads every page from its own
file (`React.lazy(() => import("@/features/<x>/pages/<Page>"))`) so each route
is a separate chunk. A feature `index.ts` is only needed for what *other* code
imports (e.g. `useAuthStore` from `features/auth`).

---

## ♻️ `shared/` — Reusable Utilities

Only put code here if it’s used by **multiple features**.

```txt
shared/
├─ api/
│  ├─ http.ts            # fetch wrapper: cookie session, 401 → refresh → retry, 204-safe
│  ├─ queryClient.ts     # the app-wide React Query client
│  ├─ ecotaxa.api.ts     # EcoTaxa instances and accounts: link, refresh, unlink, manageable projects
│  ├─ referenceData.api.ts
│  └─ referenceData.hooks.ts
├─ components/
│  ├─ ConfirmDialog.tsx  # ConfirmDialogHost — the one confirmation dialog of the app
│  ├─ PageSelectAllCheckbox.tsx, pageSelectionColumn.tsx  # Import tab: "select all" = the current page
│  ├─ countColumn.tsx    # numeric count columns of the grids
│  ├─ PrivacyStatusInfo.tsx  # the ⓘ defining the four privacy statuses
│  ├─ PopupLinks.tsx     # sample / project links of the map and graph popups
│  ├─ SectionCard.tsx, InfoTooltip.tsx, StatCard.tsx, PasswordInput.tsx, map/ (PolarMap; landTiles: the OpenStreetMap coast once zoomed in, GET /map/land), …
├─ confirm/
│  └─ confirm.store.ts   # confirmDialog(options): Promise<boolean>
├─ hooks/
│  ├─ useServerTable.ts  # search + pagination + sort + filters + selection + bulk actions for every DataGrid screen
│  ├─ useServerGridModels.ts  # column sort / filter menus → backend sort_by / filters (ServerFields)
│  ├─ useDebounce.ts, useElementSize.ts, useLeaveSignal.ts
├─ layout/
│  └─ pageLayout.ts      # page container and header styles (side margins)
├─ utils/
│  ├─ errorMessage.ts    # extractErrorMessage(error, fallback)
│  ├─ concurrency.ts     # allSettledWithConcurrency(items, limit, task)
│  ├─ safeHttpUrl.ts     # only http(s) URLs reach window.open / href
│  ├─ chartColors.ts, pageSizeOptions.ts, redirectPath.ts
│  └─ validation/
└─ types/
   ├─ api.ts             # SearchFilter, SearchInfo (the backend search contract)
   └─ apiError.ts
```

### The HTTP helper (`shared/api/http.ts`)

The session lives in httpOnly cookies set by the backend; nothing is stored in
`localStorage`. `http()`, `httpText()` and `httpBlob()` share one flow:

1. `fetch(API_BASE_URL + path, { credentials: "include" })`
2. on a `401`, call `POST /auth/refreshToken` **once** (concurrent 401s share the
   same refresh) and retry the original request once
3. if the refresh itself fails, notify the registered `setSessionExpiredHandler`
   (the app bootstrap clears the auth store → `ProtectedRoute` redirects to
   `/login`) and throw `"Session expired"`
4. a `204` / empty body resolves to `undefined` instead of failing on JSON parsing
5. errors are `ApiError`s: `status` plus every backend message (`{ message }` or `{ errors: [...] }`),
   `message` being the first one; `isAccessDenied(err)` (401 after the retry, or 403) and
   `isNotFound(err)` (404) let a page tell "no access" from "does not exist"

### Server-paginated grids (`shared/hooks/useServerTable.ts`)

Every DataGrid screen (projects, tasks, admin users / projects / tasks) is a thin
wrapper around `useServerTable`, which owns the debounced attribute search, the
pagination model, the column sort and filters, the checkbox selection, the fetch itself (React Query: cached,
deduplicated, immune to out-of-order responses) and the *confirm → run →
report → refetch* flow of bulk actions (`runBulkAction`). Feature hooks only
provide `fetchPage`, the searchable attributes, the `serverFields` and the actions.

A grid only holds the current page, so sorting or filtering it in the browser would
be wrong. `serverFields` says, per column, which backend field(s) it sorts and
filters on (`useServerGridModels` turns the MUI models into `sort_by` and `filters`);
a column left out loses its sort and filter menus. The column sort comes before the
grid's `defaultSort`, which breaks the ties; any sort or filter change returns to the
first page. The project Data tab, which keeps its own paging per sample list, uses
`useServerGridModels` directly. Every grid offers an **All** page size
(`pageSizeOptions`); on the Import tab, the header checkbox of the importable
sample grids selects the current page only (`PageSelectAllCheckbox`).

### Confirmations (`shared/confirm`)

Destructive actions call `await confirmDialog({ title, message, confirmLabel })`
— an awaitable replacement for `window.confirm` rendered by the single
`ConfirmDialogHost` mounted in `AppProviders`. In tests,
`answerConfirmDialogs(true | false)` auto-answers it.

### Why

* One place to manage the session, errors and empty bodies
* One table behaviour for every grid instead of one copy per grid

---

## 🎨 `theme/` — Design System

```txt
theme/
├─ index.ts        # createTheme()
├─ palette.ts
├─ typography.ts
└─ components.ts   # MUI component overrides
```

Why:

* Consistent UI
* One place to change colours and typography (the palette is light-only today)
* No duplicated styles

---

## 🧭 Routing Strategy

All routing lives in **one file**:

```ts
// app/router.tsx
const LoginPage = lazy(() => import("@/features/auth/pages/LoginPage"));
const ProjectsPage = lazy(() => import("@/features/projects/pages/ProjectsPage"));

export const router = createBrowserRouter([
  {
    element: <MainLayout />,          // layout route: header + banner + <Outlet />
    errorElement: <RouteErrorPage />, // render / chunk-load errors
    children: [
      { path: "/login", element: page(<PublicOnlyRoute><LoginPage /></PublicOnlyRoute>) },
      { path: "/projects", element: protectedPage(<ProjectsPage />) },
      { path: "*", element: page(<NotFoundPage />) },
    ],
  },
]);
```

`page()` wraps the lazy element in a `<Suspense>` with the page fallback;
`protectedPage()` adds the auth guard. Pages never wrap themselves in `MainLayout`.

Why:

* One source of truth
* Easy to reason about navigation
* No hidden routes inside features

---

## 📦 Absolute Imports (`@/...`)

Configured via Vite + TypeScript:

```ts
import MainLayout from "@/app/layouts/MainLayout";
import { LoginPage } from "@/features/auth";
```

Why:

* No `../../../../` paths
* Easy refactors
* Cleaner imports

---

## 🔐 Authentication Strategy

* Session in **httpOnly cookies** (access + refresh) set by the backend — nothing in `localStorage`
* `AuthBootstrap` calls `GET /auth/user/me` once at start-up to hydrate the Zustand auth store
* Route protection at router level (`ProtectedRoute` remembers the requested page and the
  login page sends the user back there; `AdminRoute` for the console)
* Access-token expiry is transparent (`http()` refreshes and retries); a refresh failure logs
  the user out client-side
* Project access (role on the project × privacy status) is mirrored from the backend policy in
  `features/projects/utils/projectAccess.ts`; pages read it through `useProjectAccess(project)`
  and pass the gates down to their tabs as props, so the UI only hides what the backend refuses

### Why Zustand?

* Minimal API
* No boilerplate
* Perfect for auth + UI state

---

## 🚫 What This Project Avoids (On Purpose)

* Redux (unnecessary here)
* CRA (deprecated)
* Atomic Design everywhere (overkill)
* Mixing CSS frameworks with MUI
* Global “components” dumping ground

---

## 🚀 How to Add a New Feature

1. Create a folder under `features/`
2. Add `pages/`, `api/`, `store/` as needed
3. Register the page as a lazy route in `app/router.tsx` (it renders inside `MainLayout`, no wrapper needed)
4. Export anything other features need via `index.ts`

Example:

```txt
features/reports/
├─ pages/ReportsPage.tsx
├─ api/reports.api.ts
└─ index.ts
```

---

## 🚢 Deployment (CI/CD)

Every pull request to `main` (and every push to `main`) runs [`.github/workflows/pr-check.yml`](.github/workflows/pr-check.yml): **`lint`** (`npm run lint`) and **`test`** (Vitest with coverage, uploaded to Codecov on pushes) in parallel, then **`build`** (`npm run build`) once both pass. It publishes nothing.

Pushing a `v*.*.*` git tag triggers [`.github/workflows/ci.yml`](.github/workflows/ci.yml), which runs four jobs in sequence:

1. **`test`** — runs the Vitest suite with coverage (uploaded to Codecov; a Codecov outage does not block the release).
2. **`build`** — a matrix job that builds the production Docker image natively per platform (`linux/amd64` on `ubuntu-latest`, `linux/arm64` on `ubuntu-24.04-arm`) and pushes each image to Docker Hub **by digest only**, untagged (login via the `DOCKERHUB_USERNAME` / `DOCKERHUB_TOKEN` repository secrets).
3. **`publish`** — combines the per-platform digests into one multi-arch image with `docker buildx imagetools create` and gives it **two tags** (no rebuild, registry-side).
4. **`deploy-test`** — deploys that `:latest` image to the test server.

### The git tag does not pick a target

A `v*.*.*` git tag **identifies a version, nothing more**. It does not encode a deployment target: pushing one always deploys to **test**, and never to preprod. Preprod only ever receives a version someone has explicitly promoted, so it only runs what has already been validated on test.

### Docker tags published

| Docker tag | Nature | Who follows it |
| --- | --- | --- |
| `ecotaxa/ecopart_front:<version>` (e.g. `v0.0.67`) | **Immutable**, one build, forever that build | Nobody directly; it is the promotable unit |
| `ecotaxa/ecopart_front:latest` | **Moving**, rewritten by every tag push | The **test** server |
| `ecotaxa/ecopart_front:preprod` | **Moving**, rewritten only by a manual promotion | The **preprod** server |

The immutable per-version tag is what makes preprod possible at all: with `:latest` alone, preprod would necessarily run the same version as test.

The version string keeps its leading `v` (the git tag `v0.0.67` produces the Docker tag `v0.0.67`).

### Test-server deploy

The test server is behind a firewall, so the deploy step does not run on a GitHub-hosted runner. It runs on a **self-hosted runner registered at the GitHub organization level** with the label **`ecopart-test`**. This is the **same runner used by the backend repo (`ecopart_back`)** — it is already installed on the server and shared, so this repo reuses it with no new installation needed (`runs-on: [self-hosted, ecopart-test]`).

The server runs both the frontend and backend from a **single, hand-maintained `docker-compose.yml`** (alongside its `.env`) at:

```
DEPLOY_DIR = /ecotaxadev2/ecopart/new_ecopart
```

That compose file declares two services: `api` (backend — `ecotaxa/ecopart_back:latest`) and `web` (this frontend — `ecotaxa/ecopart_front:latest`).

The `deploy-test` job is **strictly scoped to the `web` service**:

* It does **not** check out the repo into `$DEPLOY_DIR` and never copies or modifies the server's compose file (it is maintained by hand on the server).
* It restarts the frontend only:

  ```bash
  cd "$DEPLOY_DIR"
  docker compose pull web && docker compose up -d web
  ```

  The backend `api` service keeps running and is left completely untouched.
* For cleanup it removes **only the previous frontend image**: it captures the `web` image id (`docker compose images -q web`) before the pull and, afterwards, `docker image rm`s the old id only if it changed and is now unused. There is **no** host-wide `docker image prune`.

### Preprod deploy (manual promotion)

Preprod is driven by [`.github/workflows/preprod.yml`](.github/workflows/preprod.yml), which is **manual only** (`workflow_dispatch`).

**How to promote a version**

1. Go to the repo's **Actions** tab.
2. Pick **Deploy to preprod server** in the left-hand workflow list.
3. Click **Run workflow**, type the version to promote in the `version` field (e.g. `v0.0.67`, exactly as the git tag, leading `v` included), and confirm.

The workflow then runs two jobs:

1. **`promote`** (GitHub-hosted) checks that `ecotaxa/ecopart_front:<version>` really exists on Docker Hub, then retags it registry-side with `docker buildx imagetools create -t …:preprod`. No rebuild, no layer transfer, multi-arch manifest preserved. A typo fails the job with an explicit error instead of silently doing nothing.
2. **`deploy-preprod`** (self-hosted) pulls and restarts the frontend on the preprod server.

**Rollback is the same operation with an earlier version number.** There is no separate procedure: re-run the workflow with, say, `v0.0.66` and the `:preprod` tag moves back. Because every version tag is immutable, an old version is always still there to roll back to.

**Preprod server**

Like test, preprod is behind a firewall and runs on a **self-hosted runner registered at the GitHub organization level** (group `ecopart`, label **`ecopart-preprod`**, installed as a systemd service). It is shared with the backend repo and already online, so this repo just targets the label (`runs-on: [self-hosted, ecopart-preprod]`) with nothing to install.

```
DEPLOY_DIR = /home/ecopart/ecopart_pre_prod
```

Notes on that server, which the job is written around:

* Its compose file is named **`docker-compose.yaml`** (`.yaml`, not `.yml`). The job therefore validates it with `docker compose config --quiet` and lets Docker resolve the filename, rather than testing a hard-coded name.
* The `web` service must pin `image: 'ecotaxa/ecopart_front:preprod'`. This is a **one-off manual edit on the server**; afterwards CI only moves the tag in the registry and never touches the compose file again. If the pin is missing, the job fails with an explicit message instead of running a pull that would have no effect.
* As on test, only the `web` service is pulled and recreated, and only the previous frontend image is removed. The backend half of the stack is left untouched.

### Known issue: the test runner is offline

The **test** runner (label `ecopart-test`) lives on a different machine and was never installed as a service, so it is currently offline. Until it is fixed there (`./svc.sh install <user> && ./svc.sh start` in its installation directory), **pushing a tag deploys nothing to test**, for the frontend or the backend. Build and push still work; only the `deploy-test` job is affected. Preprod is unaffected, its runner is a service and is online.

## 🔮 Future Improvements (Planned)
* techno/architecture :
  * Backend aggregates for the manager / member counts of the admin user list — the
    front still derives them with two requests per user (`useAdminUsersTable`, 6
    requests in flight at most). The project sample totals (`nbr_sample`,
    `nbr_ctd_sample`) already come with the project search.
  * One documented response shape per backend endpoint, so the defensive
    normalisers in `projects.api.ts` can go
  * Automated accessibility checks (axe) on top of the keyboard-navigation tests
  * E2E tests (Playwright)
* features to come:
  * export page (`/explore/export`): the options shown greyed with a "Next version" tag
    (custom bin bounds, EcoTaxa classification per bin, CTD per bin) and the ODV format
    wait for the backend
  * the EcoTaxa graph of time series on the Explore page (shown as "coming soon")

---

## ✅ Bottom Line

This frontend is:

* Maintainable
* Scalable
* Strict by design
* Easy to reason about

The structure forces good decisions and prevents common React project decay.

---

# 🧪 Test Scenarios & Strategy

This section documents the testing architecture, tooling, and the full catalogue of
test cases that guard the application.

> **Suite at a glance:** **950+ tests** across **110+ files** (Vitest).
> Most functional tests embed their `TC-…` id in the test title, so a scenario in this
> table maps to a runnable test (`vitest -t "TC-A3"`). The Explore tests and the shared
> grid / EcoTaxa helpers (section AO) are the exception: they carry no id yet and are
> listed by title (run them by file). A few ids are used twice in different files
> (e.g. `TC-F9`, `TC-H9`, `TC-S11`); the rows below say which file each one is in.

## 🛠 Testing Tech Stack

| Tool | Purpose | Why? |
| --- | --- | --- |
| **Vitest** | Test runner | Ultra-fast runner with a Jest-compatible API for unit and integration testing. |
| **Vitest UI** | Visual interface | Web UI to run, filter, and inspect tests live via `vitest --ui`. |
| **Testing Library** | UI testing | Encourages testing from the user's perspective (roles, labels, visible text) rather than implementation details. |
| **MSW** | API mocking | Mock Service Worker intercepts HTTP at the network level, returning simulated success / error / latency responses that can be overridden per test. |
| **React Router** | Navigation | Uses `MemoryRouter` via a custom `renderWithRouter` helper to simulate URLs, navigation, and redirects. |
| **Zustand** | State management | The auth store is reset before each test to prevent "Zombie User" cross-test contamination. |

## ▶️ Running the tests

```bash
npm test              # watch mode (vitest)
npm run test:ui       # web UI (vitest --ui)
npm run test:coverage # single run with coverage report
npx vitest run -t "TC-A3"   # run one scenario by its id
```

## 🏗 Testing Architecture

We follow a modular strategy to keep the suite DRY (*Don't Repeat Yourself*) and maintainable:

* **Feature / page tests** (`src/features/*/pages/*.test.tsx`, `*/components/*.test.tsx`) — business logic, user flows, and error handling.
* **Hook unit tests** (`src/features/*/hooks/*.test.ts`) — logic isolated from the DOM via `renderHook`.
* **API-helper unit tests** (`src/features/*/api/*.test.ts`, `src/shared/api/*.test.ts`) — request shapes, response normalization, and error mapping (backed by MSW).
* **Accessibility tests** (`src/test/accessibility/*.a11y.test.tsx`) — technical compliance (tab order, ARIA labels, focus management).
* **Routing tests** (`src/test/routing/*.test.tsx`) — guard behaviour for protected / public-only routes.
* **Test helpers** (`src/test/helpers/*.ts`) — reusable user-action simulators (e.g. `fillAuthForm`, `submitAuthForm`).
* **Shared assertions** (`src/test/assertions/*.ts`) — reusable expectations (e.g. `expectSubmitDisabled`) for cross-app consistency.

> **Convention:** every `it(...)` embeds a globally-unique `TC-…` id; accessibility rows are
> tagged **♿**. Section letters run `A → Z`, then `AA`, `AB`, … The HTTP utility uses `TC-AC*`,
> routing guards use `TC-AD*`, and the Admin tabs use `TC-AE*` (Tasks) / `TC-AF*` (Users) /
> `TC-AG*` (Projects) / `TC-AH*` (Quick Access) / `TC-AP*` (Organisations) / `TC-AU*` (Updates — tab, hook, store & banner)
> / `TC-CU*` (Create user dialog).
> The project access policy uses `TC-AL*` and the sample details access gates `TC-AM*`.
> The pre-import QC review (section N2) uses `TC-QCI*` (Import tab, hook and dialog together),
> `TC-QCH*` (hook) and `TC-QCD*` (dialog).

---

## 📋 Test Scenarios

Each table uses the columns **ID · Title · Preconditions · Steps · Expected Result**, with
every field described explicitly. Multi-point expectations are listed as bullets inside the
cell. Accessibility scenarios are tagged **♿** in the ID column.

### A. Login Page

*`features/auth/pages/LoginPage.test.tsx` · `test/accessibility/LoginPage.a11y.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-A1** | Initial rendering & state | User is not authenticated. | Navigate to `/login`. | • The login form is displayed.<br>• The login button is disabled (this implicitly verifies that empty fields prevent submission).<br>• No error message is visible. |
| **TC-A2** | Validation logic (email) | User is on the Login page. | • Enter an invalid email format.<br>• Move focus away from the field (blur). | • The email validation error message is displayed.<br>• The login button remains disabled. |
| **TC-A3** | Successful login (happy path) | The backend login API is available. | • Enter a valid email and password.<br>• Click **LOG IN**. | • The login API is called with the correct credentials.<br>• The user is redirected to `/explore`. |
| **TC-A4** | Server error handling (500) | The backend returns a 500 Server Error. | • Enter valid credential formats.<br>• Click **LOG IN**. | • The app handles the error gracefully (no crash).<br>• The generic error message ("An unexpected error occurred…") is displayed — a backend outage is never reported as wrong credentials.<br>• The user remains on the login page. |
| **TC-A4b** | Wrong credentials (401) | The backend rejects the email / password pair. | • Enter a wrong password.<br>• Click **LOG IN**. | • "Invalid email or password" is displayed.<br>• The user remains on the login page. |
| **TC-A5** | Redirect authenticated user | The user is already authenticated (a session exists). | Navigate to `/login`. | The user is immediately redirected to `/explore`. |
| ♿ **TC-A6** | Keyboard navigation & labels | User is on the Login page. | • Fill the form (to enable the button).<br>• Navigate through the form using only the Tab key. | • All inputs have an associated `<label>`.<br>• Focus moves logically: Email → Password → Visibility toggle → Login button. |

### B. Register Page

*`features/auth/pages/RegisterPage.test.tsx` · `test/accessibility/RegisterPage.a11y.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-B1** | Register page initial state | User is not authenticated. | Navigate to `/register`. | • The registration form is displayed.<br>• The submit button is disabled (this implicitly verifies the required-fields check). |
| **TC-B2** | Password validation (strength & match) | User is on the Register page. | • Enter a weak password, OR<br>• Enter a confirmation password that does not match. | • A specific error message (strength or mismatch) is displayed.<br>• The submit button remains disabled. |
| **TC-B3** | Successful registration | All form fields are valid. | • Complete the registration form.<br>• Click **Sign up**. | • The registration API is called with the correct payload.<br>• A success message is displayed.<br>• The registration form is hidden. |
| **TC-B4** | API error handling (conflict or 500) | The backend returns a 409 with `EXIST_EMAIL` (email already exists). | Submit valid registration data. | • The backend error message is displayed.<br>• The registration form remains visible (the submit button is still present, so the user is not thrown off the form). |
| ♿ **TC-B5** | Keyboard navigation & autocomplete | User is on the Register page. | Navigate the form using Tab. | • Focus order is logical top-to-bottom.<br>• Autocomplete fields (Organisation, Country) are accessible via keyboard (arrows to select options).<br>• The Terms checkbox is checkable via Spacebar. |

### C. Reset Password — Request

*`features/auth/pages/ResetPasswordPage.test.tsx` · `test/accessibility/ResetPasswordPage.a11y.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-C1** | Initial rendering & validation | User is not authenticated. | Navigate to `/reset-password`. | • The email input is displayed.<br>• The submit button is disabled if the email is empty or invalid. |
| **TC-C2** | Request submission (success) | The backend is available. | • Enter a valid email.<br>• Click **Send password reset email**. | • The password-reset API is called.<br>• A generic success message is displayed (anti-enumeration policy: the message shows even if the email does not exist). |
| **TC-C3** | Server error handling (HTTP 500) | The reset endpoint returns a 500. | Submit the email form. | • Anti-enumeration: the component swallows the error and shows the **same success message** (`RESET_LINK_SENT`) — no white screen.<br>• No generic error message leaks. |
| ♿ **TC-C4** | Keyboard navigation | User is on the Reset Password page. | Tab through the page. | • The input has a proper label.<br>• Focus moves logically from the input to the button. |

### D. Reset Password — Confirmation

*`features/auth/pages/ResetPasswordConfirmPage.test.tsx` · `test/accessibility/ResetPasswordConfirmPage.a11y.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-D1 & D2** | Initial rendering (valid / present token) | A reset token is present in the URL. | Navigate to `/reset-password/:token`. | • The new-password and confirmation fields are displayed.<br>• The submit button is disabled. |
| **TC-D3** | Validation (strength & match) | User is on the page. | Enter weak passwords or a mismatching confirmation. | • A validation error is displayed.<br>• The submit button remains disabled. |
| **TC-D4** | Successful password reset | The token is valid and the passwords are valid. | Click **Reset password**. | • The reset-password API is called with the token.<br>• The user is redirected to `/login`.<br>• A success message is displayed on the Login page. |
| **TC-D5** | Invalid token / API error handling | The backend returns an error (e.g. token expired during the process) or the token is invalid. | Submit a valid form. | • An error message is displayed.<br>• The user remains on the page.<br>• Form submission is blocked for an invalid/missing token. |
| ♿ **TC-D6** | Keyboard navigation | User is on the page. | Verify labels and Tab navigation. | • Both password inputs have associated labels.<br>• Navigation is logical. |

### E. User Profile (Settings) — EcoPart Account

*`features/userProfile/pages/ProfilePage.test.tsx` · `test/accessibility/ProfilePage.a11y.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-E1** | Initial loading & display | User is authenticated. | Navigate to `/settings`. | • The profile page renders.<br>• Fields are populated with user data.<br>• *Planned usage* is editable.<br>• *Email* is disabled. |
| **TC-E2** | Update profile (Cancel) | User is on the settings page. | Modify fields and click **CANCEL**. | Form inputs revert to their original database values. |
| **TC-E3** | Update profile (validation) | User is on the settings page. | Clear required fields (e.g. First name, Country). | • Specific error messages are displayed (e.g. "Please select a country").<br>• The **SAVE** button is disabled. |
| **TC-E4** | Update profile (success) | User is on the settings page. | Modify fields and click **SAVE**. | • The API is called.<br>• A success message is displayed.<br>• The data persists. |
| **TC-E4b** | Organisation saved under its official name | `PATCH /users/:id` answers the organisation "Villefranche Sea Institute". | Type "villefranche sea institute" in **Organisation**, click **SAVE**. | • The typed text is sent.<br>• The field then shows "Villefranche Sea Institute", the name the backend saved (official EDMO or ROR name).<br>• The suggested organisations are reloaded. |
| **TC-E5** | Update profile (API error) | The backend returns HTTP 500. | Attempt to save valid changes. | • A specific error message is displayed.<br>• The data is not permanently saved. |
| **TC-E6** | Change password (validation) | User is on the settings page. | Enter weak passwords or a mismatching confirmation. | The **CHANGE** button remains disabled. |
| **TC-E7** | Change password (success) | User is on the settings page. | • Enter a valid current password.<br>• Enter a valid new password.<br>• Enter a matching confirmation.<br>• Click **CHANGE**. | • The API is called.<br>• A success message is displayed.<br>• The form is cleared. |
| **TC-E8** | Delete account (API error) | The backend returns HTTP 500. | Click **DELETE**, then confirm within the dialog. | • The dialog closes.<br>• An error message is displayed on the page.<br>• No redirection occurs. |
| **TC-E9** | Delete account (success) | User is authenticated. | Click **DELETE**, then confirm within the dialog. | • The API is called.<br>• The local session is cleared.<br>• The user is redirected to `/login`. |
| **TC-E10** | Admin navigation | User is authenticated and `is_admin` is `true`. | Click the **ADMIN DASHBOARD** button. | The user is successfully routed to `/admin`. |
| **TC-E9b** | Delete account behind the real route guards | User is authenticated; the real `ProtectedRoute` / `PublicOnlyRoute` are mounted. | Delete the account and confirm. | Clearing the session does not bounce the user elsewhere: the app lands on `/login` with the success message. |
| **TC-E9c** | Double click on the confirmation | User is authenticated. | Click **DELETE**, then double-click the confirm button. | A single `DELETE` request is sent. |
| **TC-E11** | Transfer-access note before delete | User is on the settings page. | Open the delete-account flow. | The note to transfer project access before deleting the account is shown. |
| **TC-E20** | Admin edits another user | Logged in as an admin. | Open `/settings/:id` for another user, edit and save. | The other user's profile is loaded and the update targets that user. |
| **TC-E21** | Non-admin cannot target another user | Logged in as a user who is not an admin. | Open `/settings/:id` with someone else's id. | The user is redirected to their own settings. |
| **TC-E22** | Switching account starts clean | An admin views one user's settings. | Navigate to another user's settings. | The page starts from that user's data, nothing of the previous page is kept. |
| ♿ **TC-E12** | Keyboard navigation | User is on the settings page. | Navigate completely through the form using Tab. | • Focus jumps sequentially through tabs, inputs and interactive buttons.<br>• It avoids naturally-disabled items (like the CHANGE password button before input). |

### F. User Profile (Settings) — EcoTaxa Link

*`features/userProfile/pages/ProfilePage.test.tsx` · `test/accessibility/ProfilePage.a11y.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-F1** | Initial loading & display (list view) | User is authenticated and has existing linked accounts. | Navigate to `/settings` with state `{ activeTab: 1 }`. | • The list of linked accounts is displayed.<br>• The *Connect to another account* button is visible. |
| **TC-F2** | Initial loading & display (form view) | User is authenticated but has NO linked accounts. | Navigate to `/settings` with state `{ activeTab: 1 }`. | • The EcoTaxa login form is displayed directly.<br>• The *Cancel* button is NOT visible. |
| **TC-F3** | Form validation & disabled state | User is on the EcoTaxa login form. | Leave email or password empty, or leave the consent checkbox unchecked. | The **LOG IN** button remains disabled. |
| **TC-F4** | Link account (success) | User is on the EcoTaxa login form. | Fill valid credentials, check consent, click **LOG IN**. | • The API (POST) is called.<br>• A success message appears.<br>• The view switches back to the list, displaying the new account. |
| **TC-F5** | Unlink account (API error) | User has a linked EcoTaxa account; the backend returns 500/4xx on unlink. | Click the disconnect icon on an account and confirm in the dialog. | • The app handles the error (no crash).<br>• An error message is displayed.<br>• The dialog closes or shows feedback.<br>• The account remains in the list. |
| **TC-F6** | Unlink account (success) | User is viewing the list of linked accounts. | Click the logout icon, then **Disconnect** in the dialog. | • The API (DELETE) is called.<br>• The account disappears from the list. |
| **TC-F7** | EcoTaxa form cancel behaviour | User is on the EcoTaxa form view (no account linked, or "Connect another"). | Type credentials and click **Cancel and go back to list**. | • The user returns to the list view.<br>• No API call is sent.<br>• The form state is reset upon reopening. |
| ♿ **TC-F8** | Keyboard navigation — accounts list | User is authenticated with linked accounts. | Navigate the linked-accounts list using Tab. | The linked-accounts list is fully navigable by keyboard. |
| ♿ **TC-F9** *(a11y)* | Keyboard navigation — login form | User is on the EcoTaxa login form. | Navigate the form using Tab. | The EcoTaxa login form is fully navigable by keyboard. |
| **TC-F9** *(page)* | Reconnect an expired account | A linked account is shown as **Expired**. | Click **Reconnect**. | • `POST /users/:userId/ecotaxa_account/:accountId/refresh` renews the session through the backend; no password form, no unlink.<br>• The account shows "… days left" instead of "Expired". |
| **TC-F10** | Reconnect when the session cannot be renewed | The refresh answers 409 ("Ecotaxa account session expired"). | Click **Reconnect** on the expired account. | Falls back to the former flow: the account is unlinked and the "Log in to EcoTaxa" form is shown. |
| **TC-F11** | Refresh a valid account | A valid account with "2 days left". | Click **Refresh** (no **Reconnect** on a valid account). | The refresh endpoint is called and the account shows a full session ("10 days left"). |
| **TC-F12** | Refresh refused on a valid account | The refresh answers 409. | Click **Refresh**. | The account stays linked; a message says it "cannot be renewed without the password"; no login form. |

### G. Projects List (Projects Page)

*`features/projects/pages/ProjectsPage.test.tsx` · `test/accessibility/ProjectsPage.a11y.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-G1** | Initial data loading | User is authenticated; the API returns a list of projects. | Navigate to `/projects`. | • The DataGrid renders the mocked projects (e.g. "Test Project 1").<br>• The total row count is visible. |
| **TC-G2** | Error handling (API failure) | The API returns HTTP 500 for `POST /projects/searches`. | Navigate to `/projects`. | An error Alert is displayed above the empty table. |
| **TC-G3** | Filtering & searching, Validated QC scope | User is on the projects page. | Type in the search box, open the scope menu and pick **Validated QC**. | • The filter button reads "Filter: Validated".<br>• The search carries `qc_state = ok`: the projects whose STATS tab raises no warning. |
| **TC-G4** | Row selection & Explore navigation | The table contains at least one project. | Check the checkbox for a project, then click **EXPLORE SELECTION**. | • The selection bar appears showing "1 items selected".<br>• The user navigates to `/explore?projects=ID`. |
| **TC-G4b** | Delete a managed project | The user manages the selected project; the confirm dialog is answered yes. | Select the row, click **DELETE**. | The project is deleted (its deletion task followed to DONE) and the list is refreshed. |
| **TC-G4c** | DELETE disabled for a member | The user is only a member of the selected project. | Select the row. | **DELETE** stays disabled. |
| **TC-G4d** | Failed deletion task | The deletion task ends in error. | Delete a selected managed project. | The failure is reported and the project stays selected for a retry. |
| **TC-G5** | Row-click navigation | The table contains at least one project. | Click a project row (not the checkbox). | The user navigates to `/projects/ID/stats`. |
| **TC-G6** | Pagination & query sync | The backend has more than one page of projects. | Click next page in the DataGrid pagination. | • A new search request is sent with the updated page parameter.<br>• New rows are rendered.<br>• Selection/filter state remains consistent. |
| **TC-G8** | Privacy & privilege columns | The search returns projects with `privacy_status` `open` / `visible` / none, managed, joined, and neither by the user. | Navigate to `/projects`. | • A **Privacy** column shows the chips "Open+", "Public" and "Private" (a missing status reads as private); its header carries the privacy info point (TC-AL9).<br>• The **Privilege** chip comes from `getProjectRole`: "Manager", "Member", nothing for a plain user. |
| **TC-G8b** | Admin privilege | Logged in as an admin; a project managed by someone else. | Select its row. | • The Privilege chip reads "Admin".<br>• **DELETE** is enabled (admins may delete any project). |
| **TC-G9** | "All projects" scope | User is on `/projects` (default scope "All My Projects"). | Open the filter menu and pick **All projects**. | • The first search carries `for_managing = true`; after the switch a search is sent without any filter.<br>• The button reads "All projects" and the header text becomes "Every project; data access depends on the privacy status and your privilege". |
| **TC-G10** | Privacy filter on every scope | User is on `/projects`. | Pick **Open+** in the **Privacy** select, switch to **All projects**, then pick **Any**. | • The options read Any, Private, Public, Open, Open+.<br>• The search carries `for_managing = true` and `privacy_status = open`; after the scope switch only `privacy_status = open`; with **Any** no filter at all. |
| **TC-G11** | QC state column | The search returns three projects; `POST /projects/qc-states` answers `ok`, `warning` (2 warnings) and `empty`. | Navigate to `/projects`, hover the warning cell. | • One `POST /projects/qc-states` carries the ids of the page.<br>• **QC state** shows a green check ("No QC warning"), "2 warnings" (a link to `/projects/202/stats`) and "-".<br>• The tooltip lists the warnings worded as on the STATS tab ("Missing 2 CTD files", "Classification uncompleted"). |
| ♿ **TC-G7** | Keyboard navigation (basic structure) | The page is loaded. | Use the Tab key. | Focus moves logically through the Search input, Attribute select, Privacy select, Filter button, **NEW PROJECT** button, and into the DataGrid. |

### H. Project Creation (New Project Page)

*`features/projects/pages/NewProjectPage.test.tsx` · `test/accessibility/NewProjectPage.a11y.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-H1** | Initial render & auto-fill | User is authenticated; `/users` and `/users/:id/ecotaxa_account` return data. | Navigate to `/new-project`. | • The page renders.<br>• The Privileges section automatically adds a row with the current user as Manager and Contact. |
| **TC-H1b** | EcoTaxa permissions note | User is on `/new-project`. | Inspect the Privileges section. | The EcoTaxa annotation & export permissions note is shown in Privileges. |
| **TC-H2** | Validation (empty submit) | User is on `/new-project`. | Click **CREATE** immediately without filling fields. | • The form does not submit.<br>• A warning snackbar appears (e.g. "Root folder path is required"). |
| **TC-H3** | Creation workflow & redirection | Valid data on the New Project page; the create API is mocked to succeed (MSW). | Submit the creation form and wait for the automatic redirect. | The app redirects to the details page on the STATS tab (ARIA `tab` role, selected), which offers **IMPORT DATA**; the tab keeps the test robust against dynamic titles. |
| **TC-H4** | Error handling (API failure) | The backend returns HTTP 500 for `POST /projects`. | Fill all mandatory fields, then click **CREATE**. | • The API fails.<br>• An error snackbar appears.<br>• The user remains on the page. |
| **TC-H5** | Complex sections interaction (coverage booster) | The backend returns a valid user list (John Doe, Jane Smith) and EcoTaxa instances. | Render the page, click **Add user** in Privileges, and select Jane Smith from the new dropdown. | • The initial manager John Doe is displayed.<br>• After the interaction, a second row correctly shows Jane Smith as selected. |
| **TC-H6** | Load-metadata failure resilience | Invalid `rootFolderPath` or a backend error. | Enter an invalid path and click **Load metadata**. | • An error snackbar is shown.<br>• Existing form values in `useNewProjectForm` are preserved.<br>• No app crash. |
| **TC-H7** | Metadata people deduplication in Privileges | The current user is present in Privileges; the metadata contains duplicate IDs and the current-user ID. | Click **Load metadata**. | • No duplicates are created.<br>• New valid IDs are added as Member.<br>• The current user remains unique. |
| **TC-H8** | Wait for active users | The active-users list is still loading when metadata is loaded. | Trigger **Load metadata** before the active users resolve. | Metadata privileges are appended only after the active-users list has loaded. |
| **TC-H8b** | Submission loading state | Valid data; the create API request is in flight. | Submit the creation form. | The **CREATE** button shows a loader and is disabled during submission. |
| **TC-H9** *(page)* | Linking and creating exclude each other | An EcoTaxa account is picked; its manageable projects are listed. | Pick an EcoTaxa project in the picker. | *Create a new EcoTaxa project* is turned off. |
| ♿ **TC-H9** *(a11y)* | Root-folder modal keyboard accessibility | The New Project page is loaded. | Navigate the tree and confirm a folder using only Tab, Enter and Escape. | • Focus is trapped in the modal.<br>• Escape closes it.<br>• The selection is applied to `rootFolderPath`.<br>• The focus order is logical. |
| ♿ **TC-H10** | Keyboard navigation (form) | User is on `/new-project`. | Use the Tab key. | Focus moves logically through the input fields of the different sections. |

### I. Project Details Page (`/projects/:id`)

*`features/projects/pages/ProjectDetailsPage.test.tsx` · `test/accessibility/ProjectDetailsPage.a11y.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-I1** | Invalid ID handling | None. | Navigate to `/projects/not-a-number`. | The page renders the "Invalid Project ID" error message instead of the main layout. |
| **TC-I2** | Initial render (default tab) | User is authenticated, with no privilege on project 101 (title "Test Project"). | Navigate to `/projects/101`. | • The header renders the project title ("Test Project").<br>• The STATS tab is selected by default (`aria-selected=true`) and shows the notice of the private project; the METADATA fields are not rendered. |
| **TC-I3** | Tab switching | User manages project 101 and is on `/projects/101`. | Click the SECURITY tab, then the STATS tab. | • The METADATA content unmounts.<br>• The SECURITY content mounts (verified by "Data privacy delays").<br>• STATS shows the import and EcoTaxa link cards. |
| **TC-I3c** | Stats tab call-to-actions | A manager on an empty project, STATS tab. | Click **IMPORT DATA**; back on STATS, click **LINK PROJECT**. | • **IMPORT DATA** selects the IMPORT tab.<br>• **LINK PROJECT** selects the METADATA tab (EcoTaxa link anchor). |
| **TC-I3b** | Deep-link a tab via URL | User is a member of the project; the URL includes a tab name. | Navigate to the details URL with the Backup tab name. | The Backup tab opens directly. |
| **TC-I4** | Explore navigation | User is on `/projects/101`. | Click the **EXPLORE** button. | The app navigates to `/explore?projects=101`. |
| **TC-I5** | API error handling | A valid project ID is in the URL; the project search answers 500. | Navigate to the page and wait for load. | • A page-level error "Failed to load project details. (message)" replaces the header and the tabs (no tab is rendered).<br>• A **BACK TO PROJECTS** button is offered. |
| **TC-I6** | Open tab via navigation state | User is a member of the project; `activeTab` (legacy index 3) is provided in the navigation state. | Navigate to the details page with that state. | The Import tab opens: the legacy indexes keep their order from before the QC tab. |
| ♿ **TC-I7** | Keyboard navigation (tabs) | A project member is on `/projects/101`. | Use Tab and Arrow keys to navigate the MUI `<Tabs>` component. | Focus lands on the active STATS tab, then moves logically through the tabs (METADATA, DATA, QC), demonstrating proper ARIA roles and keyboard support. |
| **TC-I8** | Delete then back to the list | A manager; the confirm dialog is answered yes; the deletion task reads DONE. | Click **DELETE**. | `DELETE /projects/101/` is sent, its task followed, and the app returns to the project list. |
| **TC-I9** | Tabs per role and privacy | Logged in as a user, member, manager or admin of project 101, whose `privacy_status` varies. | Navigate to `/projects/101`. | • user on private: STATS, METADATA.<br>• user on visible / open: STATS, METADATA, DATA, QC.<br>• member: every tab but SECURITY.<br>• manager, admin: all nine tabs.<br>• **DELETE** is offered to managers and admins only. |
| **TC-I10** | Privacy chip | Any role; the payload carries `privacy_status`. | Navigate to `/projects/101`. | A chip next to the title shows the status sent by the backend under its name (`private` "Private", `visible` "Public", `public` "Open", `open` "Open+"), followed by the privacy info point (TC-AL9); the front never recomputes it. |
| **TC-I11** | Deep link to a hidden tab | A user on a private project. | Open `/projects/101/security`, `/projects/101/data`, or pass `activeTab` 3 / `"backup"` in the navigation state. | STATS is selected and rendered instead (the notice of the private project). |
| **TC-I12** | Data hidden notice | A user on a private project. | Open the STATS tab. | • "Data hidden until the project becomes public" is shown, with the contact as a `mailto:` link.<br>• No **IMPORT DATA** or **LINK PROJECT** action. |
| **TC-I13** | Member: import yes, manage no | A project member. | Open STATS, then METADATA. | • **IMPORT DATA** is offered, **LINK PROJECT** is not, no privacy notice.<br>• The metadata fields are read-only and there is no **SAVE**. |
| **TC-I14** | Project not found | The project search returns no project. | Navigate to `/projects/101`. | "Project not found" is shown and no tab is rendered. |
| **TC-I15** | No access | The project search answers 401 (after the refresh retry) or 403. | Navigate to `/projects/101`. | "No access to this project" is shown and no tab is rendered. |
| **TC-I16** | Stats tab with data | A project member; `GET /projects/101/stats` answers a populated project. | Open `/projects/101/stats`. | The privacy timeline, the sample map and the EcoTaxa classification state are shown; no **IMPORT DATA** card. |

### I2. Project Stats Tab (`ProjectStatsTab`)

*`features/projects/components/ProjectStatsTab.test.tsx` · `features/projects/hooks/useProjectStats.test.tsx` · `features/projects/api/projectStats.api.test.ts` · `features/projects/components/stats/statsFormat.test.ts`*

The tab reads `GET /projects/:id/stats` (`useProjectStats`), one call for every section of the mockup: headline counters, privacy timeline, raw backup, sample map (sample and CTD positions), sample types and ranges with the maximum-pressure histogram, EcoTaxa categories and classification state, each with its orange warnings, each warning linking to the tab where to act on it.

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-S1** | Populated tab | The backend answers the mockup project (6 stations, 56 samples, every warning raised). | Render the tab. | • Counters Stations 6, Samples 56, Particles 1.3M, Vignettes 640, Exports 7.<br>• Timeline: Private is the current step; the oldest sample, public, open and open+ dates are shown as UTC days; the privacy info point (TC-AL9) follows the title.<br>• Raw backup "3 weeks ago" with the *samples imported without raw backup* warning.<br>• Map: a pin per sample position, a cross per CTD position, the *missing 1 CTD file*, *mismatch 1 sample GPS coordinates* and *1 sample on land*, *1 sample with latitude or longitude 0 (position probably wrong)* warnings, the legend.<br>• Samples: depth/time/total counts, "0m - 3056m", "42µm - 81mm", "May 1997 - June 2010", the histogram, the six range warnings (instrument parameters, instrument specification, time range, project longer than a year, pressure range, unfiltered UVP5HD).<br>• EcoTaxa: the category chips, the object and sample shares as rings, the *3 samples not imported in EcoTaxa* and *classification uncompleted* warnings.<br>• No call-to-action card. |
| **TC-S2** | Empty project | The backend answers a project without sample; the user may import and manage. | Render the tab, click **IMPORT DATA** then **LINK PROJECT**. | • Both callbacks fire.<br>• The counters and "No sample yet: the delays have not started." are shown, no map or backup section. |
| **TC-S3** | No action for a plain user | No import or link callback; a notice is given. | Render the tab. | The notice is shown first; no **IMPORT DATA** or **LINK PROJECT**. |
| **TC-S4** | Raw backup hidden | The backend answers `raw_backup: null` (user without privilege). | Render the tab. | The map is shown, the *Raw backup* section is not. |
| **TC-S5** | Unlinked project, clean data | `ecotaxa.linked` is false and no warning count is raised. | Render the tab. | No EcoTaxa section and no warning. |
| **TC-S6** | Partial EcoTaxa statistics | `ecotaxa.partial` is true with 4 samples pending. | Render the tab. | "EcoTaxa statistics are being read for 4 samples" is shown. |
| **TC-S7** | Load error | `GET /projects/101/stats` answers 500. | Render the tab with an import callback. | The backend message is shown in an alert; **IMPORT DATA** is still offered; no counter. |
| **TC-S8** | Polling while partial | The hook gets a partial answer, then a complete one. | Render `useProjectStats(101)`, advance the poll interval twice. | A second request is made after `PROJECT_STATS_POLL_MS`; none once the answer is complete. |
| **TC-S9** | API client | MSW serves the route. | Call `fetchProjectStats(77)`. | `GET /projects/77/stats` is read; a 404 surfaces as not found; the query key sits under the projects root. |
| **TC-S10** | Warning actions | The backend answers the mockup project; the EcoTaxa project page is known. | Render the tab. | Every warning is a link to the tab where to act (BACKUP, IMPORT, DATA, METADATA); *classification uncompleted* opens the EcoTaxa project in a new tab. |
| **TC-S11** *(stats)* | Map popups link to the sample | The user may see the figures. | Click a sample on the map. | The popup links to the sample page. |
| **TC-S11b** *(stats)* | No sample link without figures | The user may not see the figures. | Click a sample on the map. | The popup carries no sample link. |
| **TC-S12** *(stats)* | Data over time | The backend answers the mockup project: depth samples of a 1997 cruise, a 2009 one and a last one in June 2010. | Render the tab. | • The *Data over time* section gives the first (1997-05-02) and last (2010-06-15) sample dates.<br>• One row, Depth, with three blocks; hovering one gives its sample count and its dates (`Depth: 3 samples, 1997-05-02 to 1997-05-04`).<br>• The axis is labelled 2000, 2005, 2010. |
| **TC-S12b** *(stats)* | Time samples, older backend | `sampling_dates` holds a single time sample, then is missing. | Render the tab twice. | • A Time row only, its block `Time: 1 sample, 2024-06-12`; the subtitle says every sample was taken on 2024-06-12.<br>• Without `sampling_dates` the section is not shown, the rest of the tab is. |

### J. Project Metadata Tab (`ProjectMetadataTab`)

*`features/projects/hooks/ProjectMetadataTab.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-J1** | Initial data loading | The backend returns valid project data. | Render the component with `projectId=101`. | Form inputs are pre-filled with data from the API (e.g. Title, Acronym). |
| **TC-J2** | Update success (PATCH) | The form is loaded. | Change a value (e.g. Title) and click **SAVE**. | • `PATCH /projects/101` is called.<br>• A success snackbar appears. |
| **TC-J3** | Update error (PATCH) | The backend returns 500. | Click **SAVE**. | An error snackbar appears. |
| **TC-J4** | Linked EcoTaxa summary | The project is linked to an EcoTaxa project. | View the tab, then unlink. | • The linked EcoTaxa summary is shown.<br>• The fields switch back to editable after unlinking. |
| **TC-J5** | Loaded project title is locked | The component is connected to the API handlers. | Wait for the loaded title to display, then try to erase the field via a user action. | • The lock helper text is present.<br>• The original value stays intact in the input after the deletion attempt. |
| **TC-J6** | Plain save on a linked project | The project is linked to EcoTaxa. | Change the root folder path and click **SAVE**. | The PATCH carries the new `root_folder_path` and no EcoTaxa field (the backend reads any of them as a link request). |
| **TC-J6** *(people)* | People emails checked against EcoPart accounts | Only the data owner's email has an account. | Render the tab. | • One `email IN (…)` users search for the three loaded emails.<br>• One confirmed icon (data owner) and two unknown icons. |
| **TC-J7** | Instance alone is not a link request | The unlinked project carries an EcoTaxa instance but no account is picked. | Click **SAVE**. | • *Create a new EcoTaxa project* is off by default.<br>• The PATCH carries no EcoTaxa field. |
| **TC-J8** | Read-only mode | `readOnly` is set (the user may not manage the project); the project is linked to EcoTaxa. | Render the tab. | • Text fields are `readonly`, the descent filter switch is disabled, the title lock helper is hidden.<br>• No folder browser, **SAVE**, **CANCEL**, **UNLINK ECOTAXA PROJECT** or **ADD AN ECOTAXA ACCOUNT**.<br>• The linked EcoTaxa project stays visible and openable.<br>• The viewer's EcoTaxa accounts are never requested. |
| **TC-J9** | No root folder in the payload | The backend omits `root_folder_path` (user without privilege); the project is not linked. | Render the tab read-only. | • The *Root folder path* field is not rendered.<br>• "This project is not linked to an EcoTaxa project." replaces the link fields. |
| **TC-J10** | Editing a field clears its inline error | The loaded project has an empty acronym. | Click **SAVE**, then type an acronym. | • After the save the acronym field is invalid with "Project acronym is required".<br>• Once edited, the field is valid again and the message is gone. |
| **TC-J11** | Quality check options | The project is loaded with `filtered_project` true, `time_duration_check` false and `ctd_check` false. | Toggle **Filtered project**, **Time duration check** and **CTD check**, click **SAVE**. | • The switches reflect the project; the two checks sit in the **Quality control preferences** section.<br>• The PATCH carries `filtered_project: false`, `time_duration_check: true` and `ctd_check: true`. |
| **TC-J12** | Unsafe EcoTaxa instance URL | The linked project's instance URL is not http(s) (e.g. `javascript:`). | Render the tab. | No action opens the EcoTaxa project (the URL never reaches `window.open`). |
| **TC-J13** | Clearing the depth offset | The project is loaded with `override_depth_offset: 1.2`. | Clear **Override depth offset (m)**, leave the field, click **SAVE**. | • The field shows `1.2`, then stays empty after leaving it.<br>• The PATCH carries `override_depth_offset: null` (each sample keeps its own offset). |
| **TC-J14** | No project offset | The project is loaded with `override_depth_offset: null`. | Render the tab. | **Override depth offset (m)** is empty (not 0). |

### K. Project Security Tab (`ProjectSecurityTab`)

*`features/projects/hooks/ProjectSecurityTab.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-K1** | Initial data loading (privileges & privacy) | The backend returns privacy settings and privileges arrays. | Render the component. | • Privacy inputs show the correct months.<br>• The privileges list shows existing managers/members. |
| **TC-K2** | Validation (no contact) | The form is loaded. | Remove the Contact radio selection (or ensure none is selected) and click **SAVE**. | • Submission is blocked.<br>• A warning snackbar appears ("A contact is required.") — the same validator as project creation (a manager is required too). |
| **TC-K3** | Update success (PATCH) | Valid security data; `PATCH /projects/101` mocked OK. | Change a privacy delay (6 → 12) and click **SAVE**. | • `PATCH /projects/101` is called.<br>• The "Security settings updated successfully!" snackbar appears. |
| **TC-K4** | Timeline follows the privacy status | The tab receives `privacyStatus="public"`. | Render the tab. | • The steps read Private, Public, Open, Open+; the reached ones are ticked and Open (`public`) is the current step (`aria-current="step"`).<br>• The delays are described as counted in months from the acquisition date of the project's oldest sample. |
| **TC-K5** | Load error shows an alert, not the form | `POST /projects/searches` answers 500. | Render the tab. | • An error alert is shown.<br>• No **SAVE** button: a form of defaults is never offered (saving it would wipe the real settings). |
| **TC-K7** | Data license | The project's `data_license` is `CC0-1.0`; `PATCH /projects/101` mocked OK. | Render the tab, pick **CC BY-NC 4.0** in **Data license**, click **SAVE**. | • The select shows "CC0 1.0" and links to its Creative Commons page.<br>• The PATCH carries `data_license: "CC-BY-NC-4.0"` with the delays. |
| **TC-K6** | Start of the delays | The tab receives `oldestSampleDate` "2019-10-12T15:15:16Z", then `null`. | Render the tab. | • "Oldest sample: 2019-10-12 (UTC)".<br>• With no sample: "No sample yet: the delays have not started." |

### L. `useNewProjectForm` Hook (unit)

*`features/projects/hooks/useNewProjectForm.test.ts`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-L1** | Initial state | The hook is initialized without parameters. | Render the hook via `renderHook`. | The default privacy values are `private: 2`, `visible: 24`, `public: 36` and the duration check is enabled. |
| **TC-L2** | `updateField` logic | The hook is initialized with empty default metadata values. | Update `metadata.title` via `updateField`. | The title is updated, but other nested fields (like the acronym) keep their initial value without being overwritten. |
| **TC-L3** | `handleLoadMetadata` (success) | The root folder path is set in the form state. | Call `handleLoadMetadata` with a valid path (`/UVP5_sn123…`). | The model (UVP5HD), the SN and the acronym are extracted automatically. |
| **TC-L3.0** | Normalize relative server paths | The hook is initialized. | Update `rootFolderPath` with a relative server path, then trigger `handleLoadMetadata`. | Relative server paths are normalized before loading metadata. |
| **TC-L3.1** | Invalid folder-path format error | The hook is initialized. | Update `rootFolderPath` with an invalid format and trigger `handleLoadMetadata`. | • An error snackbar is displayed.<br>• The instrument model remains empty (no data loaded). |
| **TC-L3.2** | Preserve values on metadata failure | The form fields (instrument and metadata) are already populated with valid data. | Enter an invalid `rootFolderPath` and trigger `handleLoadMetadata`. | • An error snackbar is displayed.<br>• All existing form values are preserved and not reset by the failure. |
| **TC-L4** | Validation logic (frontend) | An empty form, or one containing invalid numeric values (e.g. months < 1). | Call `handleSubmit`. | The internal `errors` object is populated with messages: "Root folder path is required", "At least one user must be a manager", etc. |
| **TC-L4.1** | Delay minimum (≥ 1 month) | Delay fields below 1 month. | Call `handleSubmit`. | Validation rejects delays under 1 month. |
| **TC-L5** | API error mapping | The backend (MSW) is simulated to return a 400 with the message "Invalid manager assigned". | Fill the form to pass frontend validation and call `handleSubmit`. | The backend error is intercepted and mapped specifically onto `errors.privilegesManager`. |
| **TC-L6** | `handleLoadMetadata` locks the loaded title | The hook is initialized with a valid root folder path. | Call `handleLoadMetadata()`. | The `lockedTitlePrefix` property and the title value automatically take the extracted folder name. |
| **TC-L7** | Quality check options default | The hook is initialized. | Read `values.importSettings`. | `filteredProject` is false and `timeDurationCheck` is true, as the backend defaults. |
| **TC-L8** | Re-check people the metadata did not resolve | The import-folder metadata misses a person's account. | Call `handleLoadMetadata()`. | The front checks that person's email again against the EcoPart accounts. |
| **TC-L9** | Per-person "checking" flag | Several people are listed; one email is malformed. | Type emails. | Only the person whose email is actually being looked up is reported as checking. |
| **TC-L10** | Cleared email stops the lookup | An email lookup is in flight. | Clear the email. | No spinner is left behind for that person. |
| **TC-L11** | Linking an existing EcoTaxa project needs its ID | An EcoTaxa account is picked, *create a new EcoTaxa project* is off. | Call `handleSubmit` without a valid project ID. | Validation asks for a valid EcoTaxa project ID. |
| **TC-L12** | The picked EcoTaxa project is linked | An EcoTaxa account and an existing EcoTaxa project ID are set. | Call `handleSubmit`. | The POST carries that EcoTaxa project ID and does not ask for a new EcoTaxa project. |
| **TC-L13** | Depth offset follows the instrument | The hook is initialized. | Pick UVP5HD, then UVP6LP; set 0.5 and pick UVP5Z; clear it and change the serial number. | • Empty at start, 1.2 for the UVP5, empty again for the UVP6.<br>• Once set by the user, the offset no longer follows the instrument. |
| **TC-L14** | Empty depth offset sent as null | A valid form whose offset is empty. | Call `handleSubmit`. | The POST carries `override_depth_offset: null`. |
| **TC-L15** | Data license of a new project | A valid form. | Call `handleSubmit`; in a second form, pick CC0 1.0 and call it. | The license starts at CC BY 4.0; the POSTs carry `data_license` "CC-BY-4.0" then "CC0-1.0". |

### M. Project Metadata Section (`ProjectMetadataSection`)

*`features/projects/components/ProjectMetadataSection.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-M1** | Locked prefix prevents clearing the loaded title | Component rendered with an initial title and an identical `lockedTitlePrefix`. | Simulate deleting a character, or typing a value that does not contain the prefix. | The `onChange` callback is never triggered because the modification is rejected. |
| **TC-M2** | Locked prefix allows appending text after the title | Same locked-prefix configuration as TC-M1. | Type extra text after the initial title. | The `onChange` callback is called with the title augmented by the new input. |
| **TC-M3** | Locked prefix displays helper text | Component rendered with an active locked prefix. | Examine the helper area below the text field. | An explanatory message stating that the loaded title cannot be deleted is visible. |
| **TC-M4** | Title is freely editable without a prefix | Component rendered without any locked prefix defined. | Freely change the value of the text input. | The `onChange` callback returns the new value and no warning message is displayed. |

### N. Import Tab (`ProjectImportTab` & `useProjectImportTab`)

*`features/projects/components/ProjectImportTab.test.tsx` · `features/projects/hooks/useProjectImportTab.test.ts`*

The pre-import QC review (the dialog of the UVP imports) has its own section, N2. TC-N1b, TC-N3a, TC-N3b and TC-N3d below are QC review tests that kept their older ids.

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-N1** | Raw import (pending) success + cleanup (hook) | Hook APIs are mocked; the project and raw samples are loaded; the selection contains `raw-1`. | Open the hook, set the raw selection, run `handlePreImportRawSamples(false)`, then `confirmAndExecuteRawImport('none')` (what **IMPORT & PENDING** does). | • The preview of `raw-1` is asked for alone and its graphs arrive.<br>• `importRawSamples` is called with `samples=["raw-1"]`, `validated_samples=[]` and both backup options on.<br>• Then `selectedRawSamples` resets to `[]` and `isImporting` returns to false. |
| **TC-N1b** | IMPORT & VALIDATE (hook) | `raw-1` and `raw-3` are selected. | Open the QC review, then `confirmAndExecuteRawImport('all')` (what **IMPORT & VALIDATE** and **IMPORT & VALIDATE ALL** do). | Both samples are sent as validated, although no dialog reported them reviewed. |
| **TC-N1c** | REMOVE FROM IMPORT (hook) | A working set of previewed samples exists. | Remove one sample from the working set. | The sample is dropped from the working set. |
| **TC-N1d** | Partial importability (hook) | Some samples are importable and one is not. | Open the QC review. | • Each sample is previewed on its own request: the good ones get their graphs.<br>• The bad one is marked not importable and stays removable. |
| **TC-N2** | Select all UVP samples | `getImportableRawSamples` returns 3 samples; the table is displayed. | Check the "Select All" box in the "New UVP samples" DataGrid header. | • The selection bar shows "3 items selected".<br>• The **IMPORT SELECTION** button switches from disabled to enabled.<br>• The local `selectedRawSamples` state contains the 3 IDs. |
| **TC-N2b** | Select all = current page | More importable UVP samples than one page. | Check the header checkbox of "New UVP samples". | Only the samples of the current page are selected. |
| **TC-N3a** | QC modal cards (UI) | The default raw list: `raw-1` and `raw-3` importable, `raw-2` failed the level-1 QC. | **IMPORT ALL**, wait for the graphs, then **CANCEL IMPORT**. | • "You are about to import 2 samples : raw-1, raw-3": IMPORT ALL leaves `raw-2` out.<br>• One card per sample, each with **REMOVE FROM IMPORT**; one preview request per sample; each card is marked "Reviewed".<br>• Two samples are reviewed whole: no page size selector, no pagination.<br>• **CANCEL IMPORT** closes the review and imports nothing. |
| **TC-N3b** | Partial importability (UI) | The preview refuses `raw-3` as not importable. | **IMPORT ALL**, then **REMOVE FROM IMPORT** on the card of `raw-3`. | • `raw-3` shows a removable "not importable" card; every import is disabled with "Remove the non-importable sample (raw-3) to continue."<br>• Once it is removed, the review lists `raw-1` alone and **IMPORT & VALIDATE** is enabled. |
| **TC-N3d** | Catch-all preview failure explained (UI) | The preview answers the backend catch-all "Cannot preview sample QC graphs". | Open the QC modal. | • One "QC graphs unavailable" card per sample, with the likely cause (missing or unreadable raw particle data, `_Particule.zip`) instead of the raw message, and **RETRY** + **REMOVE FROM IMPORT**.<br>• Nothing can be validated: **IMPORT & PENDING** is the only import, enabled, with "2 samples have no QC graphs: import as pending, or remove them to validate." |
| **TC-N3** | EcoTaxa empty-state rendering | `getImportableEcoTaxaSamples` returns an empty array `[]`. | Navigate to the "New EcoTaxa samples" section of the Import tab. | • The DataGrid is not rendered.<br>• Instead, the fallback div shows "0 samples found." with a dashed border. |
| **TC-N6** | Imports selected raw samples & clears state on success (hook) | Hook APIs mocked; the project is loaded; `getImportableRawSamples` contains at least `raw-1`. | Init the hook, `setSelectedRawSamples` to include `raw-1`, `handlePreImportRawSamples(false)` (opens the QC modal), then `confirmAndExecuteRawImport('none')`. | • `importRawSamples(77, { samples: ['raw-1'], validated_samples: [], backup_project: true, backup_project_skip_already_imported: true })` is called.<br>• `selectedRawSamples.ids` resets to 0.<br>• `isImporting` returns to false. |
| **TC-N7** | Maps EcoTaxa `sample_id` to `sample_name` & clears importing on error (hook) | `getImportableEcoTaxaSamples` returns samples with `sample_id` and `sample_name`; `importEcoTaxaSamples` is mocked to reject. | Init the hook, `setSelectedEcoTaxaSamples` to include ID 2, then call `handleImportEcoTaxaSamples(false)`. | • `importEcoTaxaSamples` is called with the mapped names (e.g. `samples: ['eco-2']`).<br>• After the failure `isImporting` is false, the selection stays (`ids size = 1`) and the snackbar is open with `severity: 'error'`. |
| **TC-N8** | Empty raw import guarded (hook) | `getImportableRawSamples` returns `[]`. | Init the hook and call `handlePreImportRawSamples(false)`. | • The QC modal is not opened (`isQcModalOpen = false`).<br>• A warning snackbar is shown (`severity = 'warning'`).<br>• The selection is unchanged. |
| **TC-N9** | Imports EcoTaxa samples in exclude mode (hook) | `getImportableEcoTaxaSamples` returns ≥ 2 samples (eco-1, eco-2); `importEcoTaxaSamples` succeeds. | Mount `useProjectImportTab(77)`, set `selectedEcoTaxaSamples` with `type: "exclude"` and `ids: {2}`, then call `handleImportEcoTaxaSamples(false)`. | • `importEcoTaxaSamples` is called with `samples: ["eco-1"]`.<br>• Default backup options are respected.<br>• The EcoTaxa selection resets and a success snackbar is shown. |
| **TC-N10** | Imports all raw samples with backup options (hook) | `getImportableRawSamples` returns raw-1 and raw-2; `importRawSamples` succeeds. | Mount `useProjectImportTab(77)`, enable `enableAutoBackup`, set `skipAlreadyImported=false`, run `handlePreImportRawSamples(true)`, confirm via `confirmAndExecuteRawImport('none')`, then `closeSnackbar()`. | • `importRawSamples` is called with `samples: ["raw-1","raw-2"]`, `validated_samples: []`, `backup_project: true`, `backup_project_skip_already_imported: false`.<br>• The snackbar shows, then closes correctly after `closeSnackbar()`. |
| **TC-N11** | Fallback root path when project loading fails (hook) | `getProjectById` is mocked to reject. | Mount `useProjectImportTab(77)` and wait for init to settle. | • `rootFolderPath` becomes "Error loading data".<br>• `loadingRaw`, `loadingEcoTaxa` and `hasEcoTaxaProject` all reset to false. |
| **TC-N12** | Empty EcoTaxa "import all" guarded (hook) | The EcoTaxa importable list is empty. | Import all EcoTaxa samples. | • A warning is shown.<br>• The API call is skipped. |
| **TC-N13** | Imports selected CTD samples (hook) | CTD samples are importable; import succeeds. | Select a CTD sample and import. | • The selected CTD samples are imported.<br>• The selection clears on success. |
| **TC-N14** | Gateway timeout of the raw listing, then retry (hook) | `getImportableRawSamples` rejects once with a 504. | Mount the hook, then call `retryRawSamples()`. | • `rawError` says the server took too long (HTTP 504) and to retry; the CTD list still loads.<br>• The retry lists the 2 samples and clears `rawError`. |
| **TC-N15** | Other listing failure keeps the server message (hook) | `getImportableCtdSamples` rejects with a 500 "Cannot list importable CTD samples". | Mount the hook. | • `ctdError` is the server message.<br>• `rawError` stays null. |
| **TC-N16** | Listing failing after a queued import (hook) | The import succeeds; the listing that follows it rejects with a 504. | Import all raw samples. | • The snackbar stays a success (the import is queued).<br>• `rawError` explains the timeout. |
| **TC-N17** | Timed-out listing in the UI | `getImportableRawSamples` rejects once with a 504. | Open the Import tab, click RETRY. | • An alert explains the timeout in place of "0 samples found."<br>• RETRY lists the samples and the alert goes away. |
| **TC-N19** | Overlapping listings of one list (hook) | Two CTD imports in a row; the listing after each one is held. | Answer the second listing before the first, then two more in order. | • An older answer arriving last is dropped: the grid shows the last listing.<br>• An older answer arriving first does not end the loading. |
| **TC-N20** | Samples still being checked or counted (hook) | The raw listing answers a `qc_lvl1` and a `vignette_number` null, then fails once, then answers the QC, then the count. | Mount the hook, let the refresh delay pass. | • The list is asked again every 5 s while a QC or a count is null.<br>• A failed attempt keeps the rows, with no error nor loading state.<br>• Once nothing is null the list is not asked any more. |
| **TC-N21** | Images column of the raw list (UI) | Three samples with `vignette_number` 7, null and 0. | Open the Import tab. | • The column shows the vignette count of the back (7, 0), not last image minus first image.<br>• A spinner stands for a count not read yet. |
| **TC-N22** | Sample not checked yet (UI) | Two samples, one with `qc_lvl1` null. | Open the Import tab. | • A spinner stands for its QC and its checkbox is disabled.<br>• The checked sample stays selectable.<br>• The raw IMPORT ALL is disabled until every sample is checked. |
| ♿ **TC-N4** | Keyboard navigation (DataGrid) | The user is navigating by keyboard on the Import tab. | Use Tab to enter the "New UVP samples" table, then arrow keys to move between cells. | • Focus moves logically cell to cell.<br>• Non-interactive cells do not trap focus.<br>• A row can be checked/unchecked with Space. |
| ♿ **TC-N5** | Screen-reader announcement for empty states | A screen reader (NVDA/VoiceOver) is active; the EcoTaxa section has no data. | Navigate to the "New EcoTaxa samples" area. | The screen reader reads "0 samples found." and does not try to read a non-existent table structure. |

### N2. Pre-import QC review (`QcReviewDialog` & `useProjectImportTab`)

*`features/projects/components/ProjectImportTab.test.tsx` (TC-QCI) · `features/projects/hooks/useProjectImportTab.test.ts` (TC-QCH) · `features/projects/components/QcReviewDialog.test.tsx` (TC-QCD) · `features/projects/utils/qcReview.test.ts` (the pure rules of `qcReview.ts`: default page size, pages, order of the requests, look-ahead limit, samples validated; no id, run it by file)*

**IMPORT ALL** and **IMPORT SELECTION** of the UVP list open the dialog "Visual quality control and import", where the operator looks at the QC graphs of the samples before importing them. The hook asks for the graphs one sample per request, one request at a time: the samples on screen first, then the ones after them down to the end of the list, then the ones before. Every answer is kept for the whole review, and the look-ahead pauses once 500 samples wait to be reviewed. The page size is picked in the dialog (5, 10, 20, 50, 100 or All); a review of 20 samples or fewer opens on All, a longer one on 10 for UVP5 and 20 for UVP6 (50 above 200 samples). A sample is reviewed once its result is displayed and the bottom of its card has been on screen; JSDOM has no layout, so there every settled card of the page shown is reviewed at once, and a card still computing is not.

The review does not lock the import. The footer reads "R of N samples reviewed" above a progress bar, then offers **IMPORT & VALIDATE** and **IMPORT & PENDING** when every sample is reviewed with its graphs, **IMPORT & PENDING** alone when nothing can be validated yet, and otherwise **IMPORT : V VALIDATED, P PENDING** (the reviewed samples validated, the others pending), **IMPORT & VALIDATE ALL** and **IMPORT & PENDING**. While some samples are not reviewed, any import first asks for a confirmation (**KEEP REVIEWING** goes back to the graphs). A sample whose graphs failed can only go pending: **IMPORT & VALIDATE ALL** stays disabled while there is one. A not importable sample disables every import until it is removed. **KEEP PENDING** on a card with graphs keeps that sample pending whatever the import (a doubt to settle later, in its Quality checks tab): it counts as reviewed, the counts of the buttons follow, and **IMPORT & VALIDATE ALL** reads **IMPORT & VALIDATE ALL EXCEPT K KEPT PENDING** so that its label stays true.

For long reviews: only the cards in or near the visible area are mounted, the others hold their place. The bar of the page controls (page size, page line, top pagination) sticks to the top while the cards scroll under it. A new page starts at its first card, the bar staying where it was; a new page size brings back the card that was being looked at, in the page that now holds it. The card being read stays in place when cards above it change height: the dialog corrects the scroll itself (the scroll anchoring of the browser is switched off on it, Safari has none). A card reads "Computing QC graphs…" while the server computes it and "Waiting for its turn…" before. Escape or a click outside do not close the dialog, only **CANCEL IMPORT** does: closing forgets the graphs computed and the samples reviewed.

The TC-QCI tests render the whole Import tab, so the real hook and the real dialog run together; the TC-QCH tests run the hook alone and the TC-QCD tests the dialog alone. The queue of the graphs (`useQcGraphsQueue`) is shared with the QC tab of a project (section P2); these tests cover it for the import.

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-QCI1** | Every sample computed: IMPORT & VALIDATE (UI) | The default raw list: `raw-1` and `raw-3` importable (`raw-2` failed the level-1 QC); every preview answers. | **IMPORT ALL**, wait for the graphs, click **IMPORT & VALIDATE**. | • "2 of 2 samples reviewed"; the footer offers **IMPORT & VALIDATE**, **IMPORT & PENDING** and **CANCEL IMPORT**.<br>• No confirmation: `importRawSamples(77, { samples: ['raw-1', 'raw-3'], validated_samples: ['raw-1', 'raw-3'], backup_project: true, backup_project_skip_already_imported: true })`, and the dialog closes. |
| **TC-QCI2** | Partial review, mixed import (UI) | `raw-1` to `raw-4` importable; the previews of `raw-3` and `raw-4` are held back until the test answers them. | **IMPORT ALL**; click the mixed import, then **KEEP REVIEWING**; answer `raw-3`; click the mixed import again and confirm with **IMPORT**. | • "2 of 4 samples reviewed", the cards of `raw-3` and `raw-4` computing; the footer offers **IMPORT : 2 VALIDATED, 2 PENDING**, **IMPORT & VALIDATE ALL** and **IMPORT & PENDING**, all enabled.<br>• The confirmation says 2 of 4 samples have not been reviewed and the 2 reviewed ones will be validated; **KEEP REVIEWING** imports nothing and leaves the review open.<br>• Once `raw-3` is answered: "3 of 4 samples reviewed"; the confirmed import sends the 4 samples with `validated_samples: ['raw-1', 'raw-2', 'raw-3']`. |
| **TC-QCI3** | Nothing computed yet (UI) | The preview of `raw-1` never answers, so `raw-3` is not asked for either. | **IMPORT ALL**, click **IMPORT & PENDING**, confirm with **IMPORT AS PENDING**. | • "0 of 2 samples reviewed", both cards computing; **IMPORT & PENDING** is the only import.<br>• The confirmation says 2 of 2 samples have not been reviewed and all will be imported as pending; the import sends `['raw-1', 'raw-3']` with `validated_samples: []`. |
| **TC-QCI4** | Long list: default page size, pages, page size (UI) | 25 importable samples in a UVP5HD project; every preview answers. | **IMPORT ALL**; wait for page 1; go to page 2 in the top pagination; wait; pick 5 samples per page; click the mixed import and confirm. | • The selector shows 10, "Page 1 of 3, samples 1 to 10 of 25", the cards of `raw-01` to `raw-10`; "10 of 25 samples reviewed".<br>• Page 2: "Page 2 of 3, samples 11 to 20 of 25", the cards of `raw-11` to `raw-20`; "20 of 25 samples reviewed".<br>• 5 per page: "Page 3 of 5, samples 11 to 15 of 25", so `raw-11` stays in view; the selector shows 5.<br>• **IMPORT : 20 VALIDATED, 5 PENDING** sends the 25 samples, `raw-01` to `raw-20` validated. |
| **TC-QCI5** | Failed graphs: RETRY, pending, VALIDATE ALL disabled (UI) | `raw-1` to `raw-3` importable; the preview of `raw-1` fails once, the one of `raw-3` every time. | **IMPORT ALL**; **RETRY** on the card of `raw-1`; click the mixed import. | • "3 of 3 samples reviewed"; both failed cards say "QC graphs unavailable"; **IMPORT : 1 VALIDATED, 2 PENDING** and **IMPORT & PENDING** enabled, **IMPORT & VALIDATE ALL** disabled, with "2 samples have no QC graphs: import as pending, or remove them to validate."<br>• **RETRY** asks for `raw-1` a second time; its graphs show and the footer reads **IMPORT : 2 VALIDATED, 1 PENDING**; **IMPORT & VALIDATE ALL** stays disabled for `raw-3`.<br>• Every sample is reviewed, so no confirmation: the import sends the 3 samples with `['raw-1', 'raw-2']` validated. |
| **TC-QCI6** | Gateway timeout on a sample card (UI) | The preview of `raw-1` answers 504, the one of `raw-3` 502. | **IMPORT ALL**, wait until both samples are reviewed (both cards settled). | • The card of each sample says "The server took too long to compute the graphs of this sample. Retry; if it fails again, the sample can be imported as pending." and offers **RETRY**.<br>• The former "preview fewer samples" advice is gone. |
| **TC-QCI7** | Reviewed sample kept pending (UI) | 2 importable samples, both computed and reviewed. | **IMPORT ALL**; **KEEP PENDING** on `raw-3`; click the import button. | • The footer offers **IMPORT : 1 VALIDATED, 1 PENDING** and **IMPORT & PENDING**; the card offers **UNDO KEEP PENDING**.<br>• Still "2 of 2 samples reviewed", so no confirmation.<br>• The import sends both samples, `raw-1` alone validated. |
| **TC-QCH1** | Default page size by instrument and length (hook) | Project instrument UVP5HD, UVP6LP or UVP6HF; 12, 25, 200 or 201 importable samples. | **IMPORT ALL** once the project and the list have loaded. | • UVP5HD with 25 samples: pages of 10 (3 pages); UVP6LP with 25: 20 (2); UVP6HF with 200: 20 (10); UVP6HF with 201: 50 (5); 12 samples of either instrument: All (1 page).<br>• The review opens on page 1, holding the first samples of the list. |
| **TC-QCH1b** | Review opened before the project has loaded (hook) | `getProjectById` never answers; 25 importable samples. | **IMPORT ALL**. | • The root folder path still reads "Loading...".<br>• The page size is 10, the default of an unknown instrument. |
| **TC-QCH2** | One sample per request, in list order (hook) | 25 importable samples of a UVP5HD project (pages of 10); the previews are answered by hand. | Open the review, then answer the previews one by one. | • Only `s1` is asked for until it answers, then `s2`, and so on: never more than one request in flight.<br>• Each request carries project 77 and one name; the look-ahead goes past the next page down to `s25`: 25 requests, then none.<br>• Every sample ends with its graphs. |
| **TC-QCH3** | Graphs kept when going far and back (hook) | 25 samples; page 1 computed, `s11` in flight. | Show page 3, answer 6 previews, go back to page 1, answer the rest. | • Page 3 (`s21` to `s25`) is asked for right after `s11`, then the look-ahead goes on from `s12`.<br>• Back on page 1 its graphs are still there; nothing is asked twice: 25 requests for 25 samples. |
| **TC-QCH4** | A later page first, then after it, then before (hook) | 35 samples, pages of 10. | Show page 3 while `s1` is in flight, then answer every preview. | The requests follow `s1`, `s21` to `s30`, `s31` to `s35`, then `s2` to `s20`, one at a time. |
| **TC-QCH5** | Samples reported visible asked for first (hook) | 12 samples (one page, All). | Report `s8` and `s9` as visible, twice, then answer every preview. | • The second identical report changes nothing: no new render, the same callback.<br>• The requests follow `s1` (already in flight), `s8` to `s12`, then `s2` to `s7`. |
| **TC-QCH5b** | Visible names left from another page ignored (hook) | 25 samples, pages of 10. | Report `s3` and `s4` as visible, show page 2, answer 3 previews. | The requests are `s1`, then `s11`, `s12`, `s13`: page 2 from its top. |
| **TC-QCH6** | A new page size keeps the sample looked at (hook) | 25 samples, pages of 10. | Change the page size several times, with and without visible samples reported. | • On page 2 with nothing reported, 5 per page shows page 3 (`s11` to `s15`).<br>• Otherwise the first visible sample of the page shown decides the new page (`s17` with 5 per page: page 4; `s23` from All to 10: page 3).<br>• All gives one page; a visible name off the page shown is ignored and the first sample of the page is kept. |
| **TC-QCH7** | The three imports (hook) | 4 samples; the preview of `s2` fails, the others have graphs; `s1` to `s3` reported reviewed. | `confirmAndExecuteRawImport` with `'reviewed'`, `'all'`, then `'none'`. | • Each import sends the 4 samples.<br>• `validated_samples`: `['s1', 's3']` (not `s2`, reviewed as an error, nor `s4`, not reviewed), then the 4 samples, then none.<br>• The dialog is closed. |
| **TC-QCH8** | Closing stops the requests, a new review starts over (hook) | 25 samples; `s1` and `s2` answered; page 3, 5 per page, `s23` visible, `s1` and `s2` reviewed. | Close the dialog and answer what is in flight; then select 12 samples and open a new review. | • After closing, nothing is asked for beyond `s3`, which was in flight.<br>• The new review lists the 12 samples on All, page 1, nothing reviewed, only `s1` loading; it asks for `s1` to `s12` again. |
| **TC-QCH9** | An answer for the previous review is dropped (hook) | 3 samples; `s1` in flight. | Open a new review, then answer the request of the old one. | • The old answer is ignored: `s1` stays loading and nothing new is asked for.<br>• The new review then asks for `s2` and `s3`; all three end with their graphs. |
| **TC-QCH10** | Look-ahead paused at the limit (hook) | 505 samples of a UVP6HF project (pages of 50); the previews answer at once. | Open the review; mark 3 samples reviewed; then show the last page. | • 500 samples are asked for (`QC_LOOK_AHEAD_LIMIT`), then none.<br>• 3 reviewed samples let 3 more be asked for.<br>• The last page on screen is asked for although the look-ahead is paused: 505 samples, each asked for once. |
| **TC-QCH11** | Sample kept pending (hook) | 4 samples computed; `s1`, `s2`, `s3` reviewed. | Keep `s2` and `s4` pending, keep `s2` again, undo `s4`; import with "reviewed", "all", "none"; open a new review. | • The same choice again keeps the same set.<br>• `validated_samples`: [`s1`, `s3`], then [`s1`, `s3`, `s4`] (every sample but the one kept pending), then [].<br>• A new review starts with no sample kept pending. |
| **TC-QCD1** | Samples per page selector (dialog) | 6 samples, pages of 5. | Open the selector, pick 20, then All; render 5 samples. | • The selector shows 5 and lists 5, 10, 20, 50, 100, All.<br>• `onPageSizeChange` receives 20, then `'all'`.<br>• With 5 samples or fewer there is no selector. |
| **TC-QCD2** | Page line, pagination above and below the cards (dialog) | 30 samples, page 2 of 3 (10 per page). | Click page 3 in the top pagination and the previous page in the bottom one; rerender on page 3; rerender on All. | • "Page 2 of 3, samples 11 to 20 of 30"; `onPageChange` receives 2, then 0.<br>• A new page is scrolled back to its top, reads "Page 3 of 3, samples 21 to 30 of 30" and reports its cards as visible.<br>• One page (All): no pagination and no page line. |
| **TC-QCD3** | Everything reviewed with graphs (dialog) | 3 samples, all with graphs and reviewed. | Click **IMPORT & VALIDATE**, then **IMPORT & PENDING**. | • The footer offers **IMPORT & VALIDATE**, **IMPORT & PENDING** and **CANCEL IMPORT**.<br>• `onImport('all')`, then `onImport('none')`, with no confirmation. |
| **TC-QCD4** | Nothing reviewed (dialog) | 3 samples with graphs, none reviewed. | Click **IMPORT & PENDING** then **KEEP REVIEWING**; click it again and confirm with **IMPORT AS PENDING**. | • **IMPORT & PENDING** is the only import.<br>• The confirmation says 3 of 3 samples have not been reviewed and all 3 will be imported as pending, to be checked later in the Quality checks tab of each sample.<br>• **KEEP REVIEWING** imports nothing and leaves the review open; **IMPORT AS PENDING** calls `onImport('none')` once. |
| **TC-QCD5** | Partial review: three imports, each confirmed (dialog) | 5 samples with graphs, 2 reviewed. | Click each import and confirm it; then rerender with 4 reviewed and click the mixed import. | • The footer offers **IMPORT : 2 VALIDATED, 3 PENDING**, **IMPORT & VALIDATE ALL**, **IMPORT & PENDING** and **CANCEL IMPORT**.<br>• Each import asks for a confirmation with its own text and button (**IMPORT**, **VALIDATE ALL AND IMPORT**, **IMPORT AS PENDING**), then calls `onImport` with `'reviewed'`, `'all'` or `'none'`.<br>• With one sample left to review, the text is in the singular. |
| **TC-QCD6** | A sample without graphs goes pending (dialog) | 3 samples: one with graphs and reviewed, one failed and reviewed, one with graphs not reviewed. | Read the footer; click the mixed import and confirm. | • **IMPORT : 1 VALIDATED, 2 PENDING** and **IMPORT & PENDING** enabled, **IMPORT & VALIDATE ALL** disabled; "1 sample has no QC graphs: import as pending, or remove it to validate."<br>• The confirmation adds that the reviewed sample without graphs will be imported as pending too; `onImport('reviewed')`. |
| **TC-QCD7** | Not importable sample, import in flight (dialog) | One sample with graphs and one not importable; then every sample with graphs and reviewed, `isImporting` set. | Render, then rerender. | • "Remove the non-importable sample (s-02) to continue."; every import disabled, **CANCEL IMPORT** enabled.<br>• While importing: both imports and every **REMOVE FROM IMPORT** disabled. |
| **TC-QCD8** | Reviewed counter and progress bar (dialog) | 4 samples, 1 reviewed, then 4. | Render, then rerender. | • "1 of 4 samples reviewed", progress bar at 25.<br>• At 4 of 4 the bar is at 100. |
| **TC-QCD9** | Reviewed from the layout (dialog) | A fake layout: 6 cards of 400 px, 424 px apart, in a 600 px view; `s-03` still computing. | Scroll to 500 and 1000; give `s-03` its graphs; jump to 2200; scroll back to 500. | • A settled card is reviewed when its bottom edge comes on screen (24 px of slack): `s-01` and `s-02` at 500.<br>• `s-03` is reviewed when its graphs arrive while its bottom edge is on screen, without any scroll.<br>• The jump passes `s-04` without its bottom edge on screen: only `s-05` and `s-06` are reviewed; nothing is reported twice. |
| **TC-QCD10** | Without layout (dialog) | JSDOM; 4 samples: with graphs, failed, computing, with graphs. | Render; rerender with the reported samples reviewed. | • Every card is mounted; `s-01`, `s-02` and `s-04` are reported reviewed and all 4 visible, once each.<br>• A reviewed card shows "Reviewed", the computing one does not. |
| **TC-QCD11** | Only the cards near the view are mounted (dialog) | A fake layout: 8 cards 424 px apart, a 600 px view. | Render; scroll to 2000; scroll to 2010. | • At the top, `s-01` to `s-03` are mounted with their charts and only `s-01` is reported visible; the other wrappers are empty boxes of a height above 0.<br>• At 2000, `s-05` and `s-06` are reported (not `s-02` to `s-04`, mounted above the screen); `s-01` becomes an empty 424 px box; `s-08` is mounted.<br>• A scroll that keeps the same cards on screen reports nothing. |
| **TC-QCD12** | Long list of names (dialog) | 25 samples. | Click **SHOW ALL**, then **SHOW LESS**. | • "You are about to import 25 samples : s-01, …, s-20 and 5 more".<br>• **SHOW ALL** lists the 25 names, **SHOW LESS** goes back to the first 20. |
| **TC-QCD13** | Escape does not close the review (dialog) | 3 samples with graphs. | Press Escape; click **CANCEL IMPORT**. | • The dialog stays open after Escape and `onClose` is not called.<br>• **CANCEL IMPORT** calls `onClose` once. |
| **TC-QCD14** | Computing or waiting (dialog) | 3 samples: `s-01` with graphs, `s-02` being computed, `s-03` not asked for yet. | Render. | • `s-02` reads "Computing QC graphs…" with a spinner.<br>• `s-03` reads "Waiting for its turn…" without spinner. |
| **TC-QCD15** | A new page size keeps the card looked at (dialog) | A fake layout with the sticky bar of the page controls: 30 samples, page 2 of 3 at 10 per page. | Scroll until only the gap under `s-13` shows below the bar, then until 88 px of it do; switch to All; then to 5 per page (the page of `s-13`); show the next page; scroll near the top and show another page. | • A card of which only the gap shows is not the one looked at: `s-14` is reported first, then `s-13`.<br>• All: the scroll puts `s-13`, 13th card of the list, just under the bar.<br>• 5 per page: `s-13`, 3rd card of its page, is just under the bar.<br>• A change of page at the same size puts its first card under the bar, which stays stuck.<br>• Near the top, where the bar does not stick, a change of page does not scroll. |
| **TC-QCD16** | The card being read stays in place (dialog) | A fake layout with the sticky bar: 8 cards, scrolled to 2000 so that `s-05` is the first card under the bar. | `s-02`, above the screen, grows by 300 px; `s-03` grows by 200 px while the operator scrolls down by 50 px; then scroll back to the top and move the list down by 200 px. | • The scroll follows by 300 px and `s-05` keeps its position.<br>• With a scroll in the same frame, `s-05` moves by the 50 px of the scroll only.<br>• At the top, where the bar does not stick, the scroll stays at 0: what grows above the list pushes the cards. |
| **TC-QCD17** | KEEP PENDING on a card (dialog) | 5 samples: 4 with graphs (3 reviewed), 1 computing. | **KEEP PENDING** on `s-02`; show `s-02` and `s-04` kept pending; click **IMPORT & VALIDATE ALL EXCEPT 2 KEPT PENDING** and confirm; open the confirmation of the mixed import; **UNDO KEEP PENDING**; then every sample reviewed with one, then all, kept pending. | • No **KEEP PENDING** on the card still computing.<br>• A kept card shows "Kept pending" in place of "Reviewed" and counts as reviewed ("4 of 5").<br>• Buttons: **IMPORT : 2 VALIDATED, 3 PENDING**, **IMPORT & VALIDATE ALL EXCEPT 2 KEPT PENDING**, **IMPORT & PENDING**; both confirmations say the 2 samples kept pending stay pending.<br>• Everything dealt with, one kept: **IMPORT : 4 VALIDATED, 1 PENDING** and **IMPORT & PENDING** only, no confirmation.<br>• All kept: **IMPORT & PENDING** alone. |

### O. Backup Tab (`ProjectBackupTab` & `useProjectBackupTab`)

*`features/projects/components/ProjectBackupTab.test.tsx` · `features/projects/hooks/useProjectBackupTab.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-O1** | Dynamic last-backup date formatter | `getLastBackupDate` returns a valid date matching "30 days ago". | Open the Backup tab. | • "Backup of the raw project" shows "Last backup done on [formatted date] at [formatted time]".<br>• If the date is null, the default text "The project has never been backed up." is shown. |
| **TC-O2** | Export task launch & UI feedback | The project is loaded; the *Export to FTP* switch is on. | Click **START** in the Export section. | • The button switches to "STARTING…" and disables.<br>• `exportProjectBackup` is called.<br>• On return, a success snackbar shows the task number (e.g. "Export task #22 started successfully!").<br>• The button returns to **START**. |
| **TC-O3** | Backup task launch & UI feedback | The user clicks **START** in Backup; `runProjectBackup` returns task #99, still RUNNING when polled. | Click **START** in the Backup section. | • A success snackbar with the task link (#99) appears.<br>• "Backup task #99 in progress" is shown and the START button stays disabled while the task runs.<br>• The last-backup line is NOT replaced by an invented date (still "never been backed up"). |
| **TC-O6** | Initializes with project path & last backup date (hook) | `getProjectById` and `getLastBackupDate` mocked; `getLastBackupDate` returns an ISO date. | Mount `useProjectBackupTab(projectId)` and wait for init. | • `backupFolderPath` holds the project path.<br>• `lastBackupDate` holds the value returned by the API. |
| **TC-O7** | `handleStartExport` calls API & clears `isExporting` (hook) | The project is loaded; `exportProjectBackup` mocked and resolved. | Call `handleStartExport()` from the hook. | • `exportProjectBackup(77, …)` is called.<br>• `isExporting` returns to false after resolution. |
| **TC-O8** | `handleStartBackup` follows the task then refreshes `lastBackupDate` (hook) | `getLastBackupDate` is initially null; `getOneTask` reports RUNNING then DONE; `runProjectBackup` mocked. | Call `handleStartBackup()`. | • `runProjectBackup` is called; `isBackingUp` is false right after the launch and `runningBackupTaskId` is 99.<br>• `lastBackupDate` stays null until the task is DONE, then takes the server-reported date (`getOneTask` polled twice).<br>• `runningBackupTaskId` is null at the end. |
| **TC-O9** | A failed backup task never updates the date (hook) | `getOneTask` reports ERROR. | Call `handleStartBackup()`. | • `lastBackupDate` stays null and `getLastBackupDate` is only called by the initial load.<br>• An error snackbar is shown. |
| **TC-O10** | Cancelled backup task (hook) | `getOneTask` reports the backup task as cancelled. | Call `handleStartBackup()`. | The follow-up stops with a warning; `lastBackupDate` is unchanged. |
| **TC-O11** | Backup refused: another backup running (hook) | `runProjectBackup` answers 409. | Call `handleStartBackup()`. | The server message is shown and no task is followed. |
| ♿ **TC-O4** | Switch toggles (a11y) | The user navigates the Backup tab by keyboard. | Tab to the "Export also on FTP" and "Skip already imported" switches, then press Space. | • The switch state toggles correctly.<br>• The screen reader explicitly reads the "Checked"/"Not checked" state, correctly associating the `<label>` with the `<input type="checkbox">`. |
| ♿ **TC-O5** | Disabled read-only field contrast | The user views the "Backup of the raw project" section. | Inspect the disabled "Backup from root folder path" TextField. | Although disabled, the text stays legible thanks to the CSS override (`WebkitTextFillColor: 'rgba(0,0,0,0.6) !important'`), meeting the minimum WCAG AA contrast to prevent grey data from becoming invisible. |

### P. Data Tab (`ProjectDataTab` & `useProjectDataTab`)

*`features/projects/components/ProjectDataTab.test.tsx` · `features/projects/hooks/useProjectDataTab.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-P1** | Server-side pagination (UVP samples) | The API returns a total of 45 rows for UVP samples (`totalUvpRows = 45`). | Click the "Next page" button in the UVP DataGrid footer. | • `uvpPaginationModel` moves to page 1 (index 1).<br>• A new `searchProjectSamples` call fires with `{ page: 2, limit: 10 }`.<br>• A loading spinner appears briefly, then the new data displays. |
| **TC-P1b** | UVP sample name links to its page | UVP samples are loaded. | Inspect the sample name cell. | Each name links to its sample page. |
| **TC-P2b** | Deleting the last row of the last page | The last UVP page holds one sample. | Delete it. | The grid goes back to the previous page. |
| **TC-P2** | Delete UVP samples flow | The user has selected 2 UVP samples in the table. | Click **DELETE** in the UVP action bar, then confirm the dialog (`confirmDialog`). | • `deleteProjectSample` is called for each ID via `Promise.all`.<br>• On success, `selectedUvpSamples` resets, `fetchUvpSamples` re-fires to refresh the table, and a success snackbar is shown. |
| **TC-P3** | QC status icons mapping | The returned sample row has `visual_qc_status_label: "VALIDATED"` or `"TO_BE_CHECKED"`. | Inspect the "QC state" column. | • The success icon shows for "VALIDATED" (`<CheckCircleIcon color="success"/>`).<br>• The warning icon shows for any other value (`<WarningAmberIcon color="warning"/>`). |
| **TC-P3b** | EcoTaxa fetch error state | The EcoTaxa fetch fails. | Load the Data tab. | An error state is shown (not "No rows"). |
| **TC-P7** | Deep-link EcoTaxa row click when project is linked | `getProjectById` returns a linked project (`ecotaxa_project_id: 20092`, `ecotaxa_instance_id: 1`); `getEcoTaxaInstances` returns the URL `https://ecotaxa.example.fr`; `searchProjectEcoTaxaSamples` returns sample ETX-1 (`ecotaxa_sample_id: 5001`). | Render the component, wait for instance resolution, and click the ETX-1 sample cell. | `window.open` is called with `('https://ecotaxa.example.fr/prj/20092?samples=5001', '_blank', 'noopener,noreferrer')`. |
| **TC-P8** | EcoTaxa row click is inert when project is not linked | The returned project has its EcoTaxa identifiers set to null. | Render the component, wait for the ETX-1 row and click it. | The action stays inert and `window.open` is never called. |
| **TC-P9** | Fetches UVP samples & exposes pagination info (hook) | `searchProjectSamples` and `searchProjectEcoTaxaSamples` are mocked to return data and `search_info` (total/page/limit). | Mount `useProjectDataTab(projectId)` and wait for the initial load. | • `uvpSamples` is filled.<br>• `totalUvpRows` reflects `search_info.total`.<br>• The exposed pagination is correctly initialized. |
| **TC-P10** | Selected UVP samples deletion & refetch (hook) | `searchProjectSamples` returns rows then `[]`; `deleteProjectSample` resolves; the confirm dialog is answered yes. | Select IDs `{1,2}` and call `handleDeleteUvpSamples()`. | • `deleteProjectSample` is called twice, with `(77,1)` and `(77,2)`.<br>• `uvpSelectionCount` returns to 0. |
| **TC-P10b** | Failed deletion keeps the selection (hook) | The deletion task fails. | Select samples and call `handleDeleteUvpSamples()`. | The selection is kept, so a retry targets the same samples. |
| **TC-P11** | Exclude-selection mode counting (hook) | `searchProjectSamples` returns a global total of 2 samples. | Set the selection with `{ type: 'exclude', ids: ∅ }`. | `uvpSelectionCount === 2` (all rows of the project). |
| **TC-P12** | Selected CTD samples deletion & refetch (hook) | `searchProjectCtdSamples` returns a sample then `[]`; `deleteProjectCtdSamples` resolves. | Select sample `ctd-1` and call `handleDeleteCtdSamples()`. | • The API is called with `deleteProjectCtdSamples(77, ['ctd-1'])`.<br>• `ctdSelectionCount` resets. |
| **TC-P13** | EcoTaxa deletion message & refetch (hook) | `searchProjectEcoTaxaSamples` returns a sample then `[]`; `deleteProjectEcoTaxaSamples` resolves; the confirm dialog is answered yes. | Select sample `etx-1` and call `handleDeleteEcoTaxaSamples()`. | • The confirm box mentions "delete 1 samples" and "from EcoTaxa".<br>• The API is called with `(77, ['etx-1'])`.<br>• The snackbar shows success and the selection clears. |
| **TC-P14** | `buildEcoTaxaSampleUrl` returns null when unlinked (hook) | `getProjectById` returns an unlinked project (`ecotaxa_instance_id: null`). | Mount the hook and call `buildEcoTaxaSampleUrl(sample)`. | The method returns `null` and the call to `getEcoTaxaInstances` is short-circuited. |
| **TC-P15** | `buildEcoTaxaSampleUrl` constructs the URL when linked (hook) | `getProjectById` resolves with a linked project (20092/1); `getEcoTaxaInstances` returns `https://ecotaxa.example.fr/`. | Mount the hook, wait for resolution and run `buildEcoTaxaSampleUrl({ ecotaxa_sample_id: 42 })`. | The method deterministically returns `https://ecotaxa.example.fr/prj/20092?samples=42` (trailing slash cleaned). |
| **TC-P16** | Instance-resolution failure is non-blocking (hook) | `getProjectById` rejects with `Error('boom')`; the UVP/CTD data is valid. | Mount the hook and wait for the initial load. | • The hook loads the UVP/CTD lists normally (`uvpSamples.length === 1`) without crashing.<br>• `buildEcoTaxaSampleUrl` transparently returns `null`. |
| **TC-P17** | User without privilege | `canImport` and `canManage` are false. | Render the tab. | • Only the UVP samples are listed: no CTD or EcoTaxa section, no **DELETE**.<br>• The EcoTaxa / CTD lists and the EcoTaxa deep-link data are never requested. |
| **TC-P18** | Member | `canManage` is false. | Render the tab. | The CTD and EcoTaxa lists are shown, without any **DELETE** action. |
| **TC-P19** | Samples not visible yet | `canSeeFigures` is false, with a notice. | Render the tab. | The notice replaces the lists: no error box, no sample request. |
| **TC-P20** | No dead bulk button | Default rendering. | Render the tab. | The former **OPEN IN ECOTAXA** button is gone (a row click opens the sample in EcoTaxa). |
| **TC-P21** | Empty UVP page after a delete (hook) | The UVP page comes back empty after a delete. | Delete the samples of the last page. | The hook steps back to the last non-empty page and reloads it. |
| **TC-P22** | Empty EcoTaxa page (hook) | The EcoTaxa page comes back empty. | Load a page past the end. | The hook steps back to the last non-empty page. |
| **TC-P23** | REVIEW QC | A user without privilege (no DELETE); UVP samples 1 and 2 listed. | Select both, click **REVIEW QC (2)**. | • **REVIEW QC** is disabled while nothing is selected.<br>• The QC tab of the project opens with `{ qcSampleIds: [1, 2] }` in the navigation state. |
| **TC-P24** | CTD check off | UVP samples without CTD are listed. | Render the tab with the project CTD check on, then off. | **Linked CTD** shows **NO** in red only while the CTD check is on; off, it is shown in grey. |
| — | UVP sample search (hook) | — | Pick a search attribute and type. | The UVP samples are searched on that attribute, back on the first page with no selection. |
| — | CTD search (hook) | — | Type a sample name in the CTD search. | The CTD links are filtered on the sample name and their selection is dropped. |
| ♿ **TC-P4** | Tooltips a11y on icons | The user uses a screen reader. | Navigate the "QC state" column icons or the Actions column (`<OpenInNewIcon/>`). | Thanks to `<Tooltip title="…">`, an `aria-label` is generated on the element; the reader reads the description (e.g. "Data valid"/"Data invalid") instead of ignoring the SVG or reading raw code. |
| ♿ **TC-P5** | Action-bar focus management | UVP samples are loaded. | Select a UVP row, then focus its **DELETE** button. | • DELETE is disabled (and skipped by keyboard focus) until a row is selected.<br>• Once enabled it takes the keyboard focus. |
| ♿ **TC-P6** | Select-all activates UVP actions | The UVP grid is loaded. | Select all rows. | The UVP action buttons become enabled. |

### P2. QC Tab (`ProjectQcTab`, `ProjectQcItem` & `useProjectQcTab`)

*`features/projects/components/ProjectQcTab.test.tsx` (TC-QT) · `features/projects/hooks/useProjectQcTab.test.ts` (TC-QTH) · `features/projects/utils/qcStatus.test.ts` (TC-QTU)*

The QC tab (slug `qc`, after DATA, shown to whoever sees the Data tab) lists the imported samples of the project with their QC graphs and their visual QC status. Every sample is loaded once (`searchProjectSamples`, all rows, by name); the status filter (**Pending** by default, **Validated**, **Rejected**, **All**, each with its count), the name search and the selection brought from the Data tab (**REVIEW QC**, with **SHOW ALL SAMPLES** to leave it) pick the samples listed. The list is drawn up when a filter changes, not when a status does: a card just validated stays in place with its new status.

The graphs come from `GET /projects/:id/samples/:sample_id/qc-graphs`, one sample at a time, through `useQcGraphsQueue`, the queue of the pre-import review: the cards on screen first, the computed graphs kept across pages and filters, and the look-ahead paused once 20 samples (`QC_TAB_LOOK_AHEAD_LIMIT`) wait to be reviewed. The cards scroll in a panel of their own, mounted near the visible area and reviewed as in the pre-import review (`qcCardWindow`), with the same page sizes.

Members and admins change the status on each card: **VALIDATE** (graphs shown) and **REJECT** (a reason is required) on a pending sample, **BACK TO PENDING** on a validated or rejected one (confirmed; the confirmation warns when a validated sample is already in EcoTaxa, whose objects are not touched), **DELETE** on a rejected one for managers and admins (a `DELETE_SAMPLE` task). **VALIDATE N REVIEWED** in the bar of the page controls validates, after a confirmation, the pending samples whose graphs the operator went through during the visit, one request each; a refusal does not stop the others and is reported. The card shows who decided, when, and the reason of a rejection.

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-QT1** | Pending first, validate in place | Samples a and d pending, b validated, c rejected; a member. | Open the tab, click **VALIDATE** on a. | • **Pending (2)** is selected and a, d are listed.<br>• a reads Validated, "Validated by …, UTC …", offers **BACK TO PENDING**, and stays listed; the count becomes **Pending (1)**. |
| **TC-QT2** | Read only | `canChangeStatus` false. | Open the tab. | The graphs and the statuses are shown; no status button, no **VALIDATE N REVIEWED**. |
| **TC-QT3** | Reject with a reason | A member. | **REJECT** on a, type a reason, confirm. | • **REJECT** of the dialog stays disabled while the reason is blank.<br>• `setSampleVisualQc(7, 1, 'REJECTED', reason)`; the card shows Rejected and the reason. |
| **TC-QT4** | Buttons per status and role | **All** selected. | Look at b (validated) and c (rejected), as a member then as a manager. | • b: **BACK TO PENDING** only.<br>• c: its reason, **BACK TO PENDING**, and **DELETE** for a manager only. |
| **TC-QT5** | VALIDATE N REVIEWED | a and d pending, their graphs shown (JSDOM: every settled card of the page is reviewed). | Click **VALIDATE 2 REVIEWED**, confirm **VALIDATE 2**. | a then d are validated; the button reads **VALIDATE REVIEWED**, disabled. |
| **TC-QT6** | Graphs unavailable | The graphs of a fail. | Open the tab, then **RETRY**. | • "QC graphs unavailable"; **VALIDATE** disabled, **REJECT** enabled.<br>• After RETRY the graphs show and **VALIDATE** is enabled. |
| **TC-QT7** | Filters | — | Pick **Rejected**, then **All** and search "B", then "zzz". | c alone; then b alone with **All (1)**; then "No sample matches these filters." |
| **TC-QT8** | From the Data tab | `initialSampleIds` [2, 3]. | Open the tab, then **SHOW ALL SAMPLES**. | "Showing the 2 samples selected in the Data tab.", b and c listed (**All**); then every sample. |
| **TC-QTH1** | Load and graphs (hook) | — | Mount the hook. | One `searchProjectSamples` call (`page 1`, no filter, `asc(sample_name)`); a and d listed; the counts per status; the graphs asked for by sample id, one after the other. |
| **TC-QTH2** | Data tab selection (hook) | `initialSampleIds` [2, 3]. | Mount, then `clearDataSelection()`. | **All** filter with b, c; then every sample. |
| **TC-QTH3** | Status change and filters (hook) | — | Validate a, then filter **All**, then **Pending**. | a stays listed as validated; **All** asks only for the graphs not computed yet; **Pending** then lists d alone. |
| **TC-QTH4** | Reject and refusal (hook) | The second change is refused. | Reject a, then d. | a is rejected with its reason; d stays pending, the refusal is shown, nothing stays busy. |
| **TC-QTH5** | Back to pending (hook) | — | Refuse the confirmation for b, accept it for c. | Nothing sent for b; c is pending again, and the confirmation said the reason of its rejection is erased. |
| **TC-QTH6** | Batch validation (hook) | 4 pending samples, the graphs of c fail; a, b, c reviewed; the validation of a is refused. | `validateReviewed()`. | Only a and b are sent; b is validated, a stays pending and is reported in a warning. |
| **TC-QTH7** | Delete a rejected sample (hook) | The task ends DONE. | `deleteSample('c')`. | `deleteProjectSample(7, 3)`, the task is waited for, c leaves the list and the samples. |
| **TC-QTH8** | Look-ahead (hook) | 40 pending samples. | Mount, then review 2. | Pages of 10; 20 samples asked for, then 2 more. |
| **TC-QTU1-5** | Status rules | — | `visualQcStatusOf`, `filterQcSamples`, `countQcStatuses`, `qcSamplesToValidateInBatch`, `stripEmail`. | Unknown status = pending; the filters combine; the counts; only reviewed pending samples with graphs are batch-validated; the validator without the email. |

### Q. Tasks Page (`TasksPage` — `/tasks`)

*`features/projects/pages/TasksPage.test.tsx` · `test/accessibility/TasksPage.a11y.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-Q1** | Initial render & data loading | User authenticated; `POST /tasks/searches` returns 2 tasks + `search_info.total`. | Render `<TasksPage />` at `/tasks`. | • The "Tasks" and "Your tasks" headings render.<br>• Both task rows appear in the grid.<br>• The search request was issued. |
| **TC-Q2** | Empty state | `POST /tasks/searches` returns `{ tasks: [], search_info: { total: 0 } }`. | Render the page. | • The grid shows the "No rows" overlay.<br>• No row is rendered and the page does not crash. |
| **TC-Q3** | Server-side pagination | `search_info.total = 45`, page size 10. | Click the DataGrid "Next page" button. | • A new `POST /tasks/searches` fires with `page=2` (1-indexed) and `limit=10`.<br>• New page data renders. |
| **TC-Q4** | Search by status (debounced) | Page loaded, attribute = "Status". | Type "error" into Search and wait past the 500 ms debounce. | • The request body contains `{ field: "task_status", operator: "LIKE", value: "%error%" }`.<br>• Pagination resets to page 1. |
| **TC-Q5** | Search by Task id (exact / numeric guard) | Page loaded. | Switch attribute to "Task id", type "42". | • The request contains `{ field: "task_id", operator: "=", value: 42 }`.<br>• Non-numeric input prevents the `task_id` filter from being sent. |
| **TC-Q6** | Status icons mapping | Rows with statuses DONE, ERROR, RUNNING. | Inspect the Status column. | • DONE → success Check icon.<br>• ERROR → error PriorityHigh icon.<br>• Any other → warning MoreHoriz icon.<br>• The status label text is shown uppercased. |
| **TC-Q7** | Owner formatting | One row's `task_owner` is an object `{first_name, last_name, email}`, one is null. | Inspect the Owner column. | • Object → "First Last (email)".<br>• null → "System". |
| **TC-Q8** | Row action navigation | Row with `task_project_id = 7`, `task_id = 3`, plus a row with `task_project_id = null`. | Click a task row. | • Navigates to `/projects/7/tasks/3`.<br>• The action is disabled for the null-project row. |
| **TC-Q9** | Delete flow (confirm) | Logged in as an admin (task DELETE is admin-only); 2 tasks loaded; `DELETE /tasks/:id/` mocked OK; the confirm dialog is answered yes (`answerConfirmDialogs(true)`). | Select 2 rows via checkboxes, click **DELETE**, and confirm. | • DELETE is called once per ID.<br>• A success snackbar "Selected tasks removed successfully." is shown.<br>• The selection is cleared and the list is refetched. |
| **TC-Q9b** | DELETE disabled for an unfinished task | Logged in as an admin; the selection holds a RUNNING task. | Select it. | **DELETE** stays disabled (an unfinished task is cancelled, not deleted). |
| **TC-Q10** | API error handling | `POST /tasks/searches` returns 500. | Render the page and wait for load. | • An error Alert "Failed to load tasks…" is shown.<br>• The grid is empty and the page does not crash. |
| **TC-Q11** | No OpenInNew nav button | Rows are loaded. | Inspect the action cell. | The action cell no longer renders an OpenInNew navigation button. |
| **TC-Q14** | DELETE is admin-only | Logged in as a user who is not an admin; a finished task is loaded. | Select its row. | The row is selected ("1 items selected") but no **DELETE** button is offered. |
| ♿ **TC-Q12** | Action bar focus / disabled buttons | Logged in as an admin; no selection (DELETE disabled). | Tab toward the action bar. | • Disabled buttons are skipped by keyboard focus (native a11y).<br>• Once a row is selected, DELETE becomes focusable and enabled. |
| ♿ **TC-Q13** | Keyboard navigation (filters & DataGrid) | Page loaded with rows. | Tab through Search field → Attribute select → into the grid; toggle a row checkbox with Space. | • Focus moves logically through the controls.<br>• Row selection toggles on Space and the selection count updates. |

### R. `useTasksTable` Hook (unit)

*`features/projects/hooks/useTasksTable.test.ts`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-R1** | Initial fetch & pagination info | `searchProjectTasks` mocked to return tasks + `search_info`. | Mount the hook and wait for `loading=false`. | • `tasks` filled and `totalRows = search_info.total`.<br>• `searchProjectTasks` is called without a `projectId` and with `sort_by: "desc(task_id)"`. |
| **TC-R2** | Default state | Hook mounted. | Inspect the defaults. | • `searchAttribute === "task_status"`.<br>• `selectedTasks` is an empty include model.<br>• `paginationModel = {page:0, pageSize:10}`. |
| **TC-R3** | Debounced status search resets page | Hook mounted. | Call `setSearchText("done")` and advance the 500 ms debounce. | • Page resets to 0.<br>• The next API call carries `{field:"task_status", operator:"LIKE", value:"%done%"}`. |
| **TC-R4** | `task_id` exact match & numeric guard | Hook mounted. | Call `setSearchAttribute("task_id")`, then `setSearchText("42")` and later `"abc"`. | • "42" → `{field:"task_id", operator:"=", value:42}`.<br>• "abc" → no `task_id` filter is included in the request. |
| **TC-R5** | Pagination 1-indexed to backend | Hook mounted. | Call `setPaginationModel({page:2, pageSize:5})`. | `searchProjectTasks` is called with `page:3` and `limit:5`. |
| **TC-R6** | Delete success (batch + cleanup) | The confirm dialog is answered yes; `deleteProjectTask` mocked OK. | Set `selectedTasks` with IDs `{1,2}` and `await handleDeleteTasks()`. | • `deleteProjectTask(1)` and `(2)` are called.<br>• A success snackbar is triggered.<br>• Selection resets to size 0, `searchProjectTasks` is re-called, and `isActionRunning` resets to false. |
| **TC-R7** | Delete cancelled | The confirm dialog is answered no; selection non-empty. | Call `await handleDeleteTasks()`. | • `deleteProjectTask` is never called.<br>• The selection is preserved. |
| **TC-R8** | Delete error handling | The confirm dialog is answered yes; `deleteProjectTask` rejects. | Call `await handleDeleteTasks()`. | • An error snackbar "Failed to clean up some server tasks." is shown.<br>• `isActionRunning` becomes false and the selection is preserved for retry. |
| **TC-R9** | Fetch error handling | `searchProjectTasks` rejects. | Mount the hook. | • The `error` state is set to the error message.<br>• `tasks = []`, `totalRows = 0`, and `loading = false`. |
| **TC-R10** | External refresh event | After the initial load. | Trigger `window.dispatchEvent(new Event("ecopart:tasks:refresh"))`. | `searchProjectTasks` is called again (the listener is correctly wired/unwired on mount/unmount). |
| — | Search label matching no status | The backend answers 404 for a label that matches no task status. | Search on that label. | An empty list is shown, not an error. |
| — | Other 404s | The search answers any other 404. | Mount the hook. | It is still reported as an error. |

### S. Task Details Page (`TaskDetailsPage` — `/projects/:id/tasks/:taskId`)

*`features/projects/pages/TaskDetailsPage.test.tsx` · `test/accessibility/TaskDetailsPage.a11y.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-S1** | Malformed route handling | None. | Navigate to `/projects/abc/tasks/xyz` (non-numeric identifiers). | • The "Malformed route identifiers." alert is displayed.<br>• `getOneTask` is never called. |
| **TC-S2** | Initial render (General tab) | `getOneTask` returns a valid task (ID 42, type IMPORT, status DONE, project 77). | Render the page at `/projects/77/tasks/42`. | • The "IMPORT task [42]" header shows.<br>• The GENERAL tab is selected (`aria-selected=true`).<br>• Read-only fields are pre-filled (ID 42, Status DONE, Type IMPORT, Project ID 77). |
| **TC-S2b** | Global task route | The task is opened from `/tasks` (no project in the URL). | Render the page, click **Back**. | The page renders and returns to `/tasks`. |
| **TC-S3** | Tab switch loads log | `getTaskLog` returns "streaming log output". | Click the "LOG FILE" tab. | • `getTaskLog(42, 0)` is called (it was not on the initial load).<br>• The log text is displayed in the console. |
| **TC-S3b** | Back keeps the caller's origin | The task was opened from the admin console. | Switch to LOG FILE, click **Back**. | The app returns to the admin console. |
| **TC-S3c** | Running log followed incrementally | A RUNNING task; the log grows between two polls. | Open LOG FILE, let a poll go. | The next read starts at the bytes already shown (`getTaskLog(42, 7)` after "début\n", counted in UTF-8 bytes); both lines are shown. |
| **TC-S3d** | Download the log | The log is shown. | Click **DOWNLOAD LOG**. | The file downloaded holds the log shown on the page. |
| **TC-S3e** | Export archive deleted with its task | An export task. | Open it, click **DELETE**. | • The page says export archives and their FTP copy are kept until their task is deleted.<br>• The confirmation names the log, the export archive and its FTP copy. |
| **TC-S3f** | Log of another task read from the start | Task 42's log was read; task 43 is opened, then 42 again. | Switch tasks and open LOG FILE. | Task 42's log is read again from offset 0. |
| **TC-S4** | Empty-log fallback | `getTaskLog` returns an empty string `""`. | Click the "LOG FILE" tab. | The fallback message "No log messages captured yet by the kernel stream handler." is displayed. |
| **TC-S4b** | Retention of a successful task | A DONE task within the retention period. | Open LOG FILE. | "This task succeeded: its log is kept whole until …, 30 days after the task ended, then only its warnings are kept." |
| **TC-S4c** | Expired log keeps its warnings | A DONE task past the retention period. | Open LOG FILE. | The warnings the server kept are shown, with "…only the warnings of its log are kept". |
| **TC-S4d** | Deleted log (410) | The log endpoint answers 410. | Open LOG FILE. | "…its log had no warning to keep: it was deleted on …"; no **DOWNLOAD LOG**, no sync-error alert. |
| **TC-S4e** | Retention of an unfinished task | The server retention is 45 days; the task has not succeeded. | Open the task. | "The log of a successful task is kept whole 45 days after the task ends, then only its warnings are kept." |
| **TC-S5** | Delete success + navigation | Logged in as an admin (task DELETE is admin-only); the confirm dialog is answered yes; `deleteProjectTask` succeeds. | Click the **DELETE** button. | • `deleteProjectTask(42)` is called.<br>• The app navigates to `/projects/77/tasks` (the list page renders). |
| **TC-S6** | Delete error keeps user on page | Logged in as an admin (task DELETE is admin-only); the confirm dialog is answered yes; `deleteProjectTask` rejects. | Click **DELETE**. | • No navigation.<br>• The "IMPORT task [42]" header stays displayed.<br>• The DELETE button becomes active again (retry possible). |
| **TC-S7** | Initial load error | `getOneTask` rejects on the first load. | Render the page. | The "Failed to synchronize task metrics from server." alert is displayed (the task staying null). |
| **TC-S8** | Adaptive polling while RUNNING | `getOneTask` returns a task with status RUNNING (fake timers). | Mount the page, let the initial load settle, advance time by 2500 ms. | `getOneTask` is re-called (goes from 1 to 2 calls) — polling runs while the task is in progress. |
| **TC-S8b** | No polling once DONE | `getOneTask` returns a task with status DONE (fake timers). | Mount the page, advance time by 8000 ms. | `getOneTask` stays at 1 call — no "non-active" task is re-polled. |
| **TC-S8c** | Late response for a task the user has left | `getOneTask` for task 42 never resolves before the user opens task 43 (a link in the test). | Open task 42, click through to task 43, then resolve the task-42 request. | The header shows task 43 before and after the late answer; task 42 never appears — a response only applies if no newer load (other task, tab, poll) has started since. |
| **TC-S8d** | Failed poll after load | The task is shown; a later poll fails. | Let the poll run. | The sync-error alert is shown. |
| **TC-S8e** | Loading another task | Task 42 is shown. | Open task 43. | A spinner is shown, not task 42. |
| **TC-S10** | DELETE is admin-only | Logged in as the owner of a finished task, not an admin. | Open the task. | No **DELETE** button is offered (cancel rules are unchanged: owner or admin). |
| **TC-S11** *(task)* | Exported projects | `getOneTask` returns an export task with `task_projects`. | Open the task, click a project. | • The **Projects** field lists one `title [id]` link per project, instead of **Project ID**.<br>• The click opens the STATS tab of that project. |
| **TC-S11c** *(task)* | Open the project of the task | `getOneTask` returns a task of project 77. | Open `/tasks/42/general`, click **Open project** in the Project ID field. | The STATS tab of project 77 opens. |
| **TC-S11b** *(task)* | Export with no project left | `getOneTask` returns an export task with an empty `task_projects`. | Open the task. | The **Projects** field reads "No project found". |
| **TC-S12** | EcoTaxa job of an EcoTaxa import | Logged in as an admin; an `IMPORT_ECO_TAXA` task with an EcoTaxa job id and URL. | Open the task. | • The **EcoTaxa job** field shows the job id.<br>• **Open EcoTaxa job** links to the job page in a new tab. |
| **TC-S12b** | EcoTaxa import that started no job | Logged in as an admin; an `IMPORT_ECO_TAXA` task without job id. | Open the task. | The field reads "No EcoTaxa job started", with no link. |
| **TC-S12c** | EcoTaxa job is admin-only | Logged in as a user who is not an admin; an `IMPORT_ECO_TAXA` task with a job. | Open the task. | No **EcoTaxa job** field and no link. |
| **TC-S13** | Relaunch an import without its failed samples | Logged in as the owner; a failed IMPORT task whose params list `samples` a, b, c and `failed_samples` b; the confirm dialog is answered yes. | Click **RELAUNCH WITHOUT FAILED SAMPLES**. | • The confirmation is titled "Relaunch task #42 without its failed samples", says the 2 other samples are imported and lists b.<br>• `relaunchImportWithoutFailedSamples(42)` is called.<br>• The new task opens and links back to task #42. |
| **TC-S13b** | Relaunch declined | The confirm dialog is answered no. | Click **RELAUNCH WITHOUT FAILED SAMPLES**. | No relaunch call. |
| **TC-S13c** | Admin relaunches another user's import | Logged in as an admin who does not own the failed import. | Open the task. | The relaunch button is offered. |
| **TC-S13d** | No relaunch offered | A user who neither owns the task nor is an admin; or an import that succeeded, that recorded no failed sample, whose every sample failed; or a failed export. | Open the task. | No relaunch button. |
| **TC-S13e** | Import already relaunched | The params hold `relaunched_as_task_id` 43. | Open the task. | No relaunch button; "This import was relaunched without its 2 failed sample(s) as task #43", with a link to it. |
| **TC-S13f** | Relaunched meanwhile (409) | The relaunch answers "This import task was already relaunched as task 43". | Click **RELAUNCH WITHOUT FAILED SAMPLES**, confirm. | The server message is shown, the task is read again: the link to task #43 replaces the button. |
| ♿ **TC-S9** | Tabs keyboard navigation | The page is loaded with a task. | Verify `role="tablist"`, focus the GENERAL tab, press ArrowRight then Enter. | • ArrowRight moves focus to the LOG FILE tab (roving tabindex).<br>• Enter activates it (`aria-selected=true`) — manual activation per MUI Tabs. |

### T. Project Tasks Tab (`ProjectTasksTab` — project tab)

*`features/projects/components/ProjectTasksTab.test.tsx` · `test/accessibility/ProjectTasksTab.a11y.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-T1** | Project-scoped fetch | `searchProjectTasks` mocked to return 2 tasks. | Render `<ProjectTasksTab projectId={77} />`. | • `searchProjectTasks` is called with `{ projectId: 77, sort_by: "desc(task_id)" }`.<br>• The rows display. |
| **TC-T2** | Search attribute options | The tab is loaded. | Open the "Attribute" select. | The options are Label / Owner / Status / Task id. |
| **TC-T2b** | Task id exact match & guard | Attribute = Task id. | Type a numeric then a non-numeric value. | • Numeric → `task_id = N`.<br>• Non-numeric input sends no `task_id` filter. |
| **TC-T3** | Search builds LIKE filter | Attribute = Label (`task_type`). | Type "backup" in the Search field (wait the 500 ms debounce). | The call carries the filter `{ field: "task_type", operator: "LIKE", value: "%backup%" }`. |
| **TC-T4** | Row action navigation | A row with `task_id = 3`. | Click the row (`findByText('3')`). | Navigation to `/projects/77/tasks/3` (the detail route renders). |
| **TC-T5** | Delete flow | Logged in as an admin (task DELETE is admin-only); 2 tasks; the confirm dialog is answered yes; `deleteProjectTask` succeeds. | Check 2 rows, click **DELETE**. | • `deleteProjectTask` is called for each ID.<br>• A snackbar "Selected tasks removed successfully." shows.<br>• The selection resets to "0 items selected". |
| **TC-T5b** | DELETE disabled for an unfinished task | Logged in as an admin; the selection holds a RUNNING task. | Select it. | **DELETE** stays disabled: an unfinished task is cancelled, not deleted. |
| **TC-T6** | Status icons mapping | Rows with statuses DONE / ERROR / RUNNING. | Inspect the Status column. | • DONE → CheckIcon.<br>• ERROR → PriorityHighIcon.<br>• RUNNING → MoreHorizIcon. |
| **TC-T7** | No OpenInNew nav button | The tab is loaded. | Inspect the action cell. | The action cell no longer renders an OpenInNew navigation button. |
| **TC-T9** | DELETE is admin-only | Logged in as a project manager who is not an admin; a finished task. | Select its row. | No **DELETE** button is offered. |
| ♿ **TC-T8** | Action buttons disabled until selection | Logged in as an admin; the tab is loaded, no selection. | Check DELETE, then select a row via keyboard. | The buttons stay disabled until a row is selected, then become focusable. |

### U. `useProjectTasksTab` Hook (unit)

*`features/projects/hooks/useProjectTasksTab.test.ts`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-U1** | Initial fetch with `projectId` | `searchProjectTasks` mocked to return 2 tasks + `search_info`. | Mount `useProjectTasksTab(77)` and wait for `loading=false`. | • `tasks` has length 2; `totalRows = 2`.<br>• The call args match `{ projectId: 77, sort_by: 'desc(task_id)', page: 1, limit: 10, filters: [] }`. |
| **TC-U2** | Default state | Hook mounted. | Inspect the defaults. | • `searchAttribute === "task_type"`.<br>• `selectedTasks = { type: 'include', ids: ∅ }`, `selectionCount = 0`.<br>• `paginationModel = { page: 0, pageSize: 10 }`. |
| **TC-U3** | Debounced LIKE filter on the selected attribute | Hook mounted. | Call `setSearchText("IMPORT")` and advance the debounce. | • The last call's filters equal `[{ field: 'task_type', operator: 'LIKE', value: '%IMPORT%' }]`.<br>• `paginationModel.page` stays 0. |
| **TC-U3b** | `task_id` exact match & numeric guard | Hook mounted. | Call `setSearchAttribute("task_id")` + `setSearchText("42")`, then `"abc"`. | • "42" → `[{ field: 'task_id', operator: '=', value: 42 }]`.<br>• "abc" → filters `[]` (no `task_id` filter). |
| **TC-U4** | Pagination 1-indexed to backend | Hook mounted. | Call `setPaginationModel({ page: 2, pageSize: 5 })`. | The last call matches `{ page: 3, limit: 5, projectId: 77 }`. |
| **TC-U5** | Delete success (batch + cleanup) | The confirm dialog is answered yes; `deleteProjectTask` resolves. | Set selection `{1,2}` and `await handleDeleteTasks()`. | • `deleteProjectTask(1)` and `(2)` are called.<br>• Selection resets to size 0; snackbar is success "Selected tasks removed successfully."; `isActionRunning` false.<br>• `searchProjectTasks` is re-called. |
| **TC-U6** | Delete cancelled | The confirm dialog is answered no; selection = `{1,2}`. | Call `await handleDeleteTasks()`. | • `deleteProjectTask` is never called.<br>• `selectionCount` stays 2. |
| **TC-U7** | Delete error handling | The confirm dialog is answered yes; the first delete (task 1) rejects, task 2 succeeds. | Set selection `{1,2}` and `await handleDeleteTasks()`. | • Both deletions are attempted (a single failure does not abort the batch).<br>• Snackbar is error "Failed to clean up some server tasks."; `isActionRunning` false.<br>• Only the failed task (1) stays selected (`selectionCount = 1`).<br>• The grid is refreshed. |
| **TC-U8** | Fetch error handling | `searchProjectTasks` rejects. | Mount the hook and wait for `loading=false`. | • `tasks = []`.<br>• `totalRows = 0`. *(This hook exposes no `error` field.)* |
| **TC-U9** | External refresh event | After the initial load. | `window.dispatchEvent(new Event("ecopart:tasks:refresh"))`. | `searchProjectTasks` is called again (listener wired/unwired on mount/unmount). |

### V. Task API Helpers (unit)

*`features/projects/api/projects.api.test.ts` — MSW intercepts `POST /tasks/searches`.*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-V1** | `projectId` injection | MSW captures the search body and URL. | Call `searchProjectTasks({ projectId: 77, page: 2, limit: 25, sort_by: 'desc(task_id)', filters: [userFilter] })`. | • The body equals `[{ field: 'task_project_id', operator: '=', value: 77 }, userFilter]`.<br>• The query carries `page=2`, `limit=25`, `sort_by=desc(task_id)`. |
| **TC-V2** | No project filter when `projectId` omitted | MSW captures the search body. | Call `searchProjectTasks({ page: 1, limit: 10, filters: [userFilter] })`. | The body equals `[userFilter]` only. |
| **TC-V3** | Delete + log endpoints | MSW mocks the delete and log endpoints. | Call `deleteProjectTask(42)` and `getTaskLog(42)`. | • `deleteProjectTask` hits `DELETE /tasks/42/` and resolves `{ message: 'removed' }`.<br>• `getTaskLog(42)` returns the raw text `"line 1\nimport done successfully"`. |

### W. Projects API Helpers (unit)

*`features/projects/api/projects.api.test.ts` — MSW backs every request.*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-W1** | Backup / export bodies | MSW captures the export & backup POST bodies. | Call `exportProjectBackup(77, { ftp_export: true })` and `runProjectBackup(77, { skip_already_imported: false })`. | • The POST hits `/projects/77/backup/export` with body `{ ftp_export: true }`.<br>• The POST hits `/projects/77/backup` with body `{ skip_already_imported: false }`. |
| **TC-W2** | Import folders & metadata | MSW captures the `folder_path` query param. | Call `getImportFolders()`, then `getImportFolders('  /srv/a b  ')`, then `getImportFolderMetadata('/srv/x')`. | • No arg → no `folder_path` query.<br>• A padded arg is trimmed + url-decoded to `/srv/a b`.<br>• The metadata returns `{ instrument_model: 'UVP5HD', serial_number: 'sn1' }`. |
| **TC-W3** | Last backup date | MSW returns a date, then null. | Call `getLastBackupDate(77)` twice. | Returns `{ last_backup_date: '2026-01-01T…' }`, then passes `{ last_backup_date: null }` through. |
| **TC-W4** | Raw samples (GET / POST) | MSW captures the import path & body. | Call `getImportableRawSamples(77)` then `importRawSamples(77, { samples: ['raw-1'], backup_project: true, backup_project_skip_already_imported: false })`. | • The GET resolves `[{ sample_name: 'raw-1' }]`.<br>• The POST hits `/projects/77/samples/import` with the exact body. |
| **TC-W5** | EcoTaxa samples | MSW captures the import body. | Call `getImportableEcoTaxaSamples(77)` then `importEcoTaxaSamples(77, { samples: ['eco-1'], ecotaxa_user: 'bob' })`. | • The GET resolves 1 sample.<br>• The import forwards the body `{ samples: ['eco-1'], ecotaxa_user: 'bob' }`. |
| **TC-W6** | Sample search & delete + EcoTaxa normalization | MSW returns object then bare-array EcoTaxa shapes. | Call `searchProjectSamples` with page/limit/sort/filter, `searchProjectEcoTaxaSamples` (both shapes), then `deleteProjectSample(77, 9)` and `deleteProjectEcoTaxaSamples(77, ['a','b'])`. | • The search hits `/projects/77/samples/searches` with the right query and filter body.<br>• An object EcoTaxa list passes through; a bare array is normalized to `{ total: 2, page: 1, limit: 2 }`.<br>• The delete hits `/projects/77/samples/9`; the EcoTaxa delete sends `{ samples: ['a','b'] }`. |
| **TC-W6b** | Project deletion returns its task | MSW mocks `DELETE /projects/:id/`. | Call `deleteProject(77)`. | It DELETEs `/projects/77/` and returns the task that runs the deletion. |
| **TC-W6c** | Bulk deletion waits for the task | The deletion task ends DONE, or in error. | Call `deleteProjectAndWait`. | It resolves once the task is DONE and rejects with the task error otherwise, so a project only counts as deleted once its task succeeded. |
| **TC-W7** | CTD search / import / delete + normalization | MSW returns object, array, string-array, and empty CTD shapes. | Call `searchProjectCtdSamples` (both shapes), `getImportableCtdSamples` (string array, object, empty), then `importProjectCtdSamples` and `deleteProjectCtdSamples`. | • Object shape passes through; a bare array normalizes to `{ total: 2, page: 1, limit: 2 }`.<br>• A string array becomes objects with `file_extension: 'ctd'`; an object shape passes through; empty → `[]`.<br>• Import sends `{ samples: ['ctd-1'] }`; delete sends `{ samples: ['c1'] }`. |
| **TC-W8** | Project search & fetch + error mapping | MSW returns a `results + total` shape, then empty, then a 400. | Call `searchProjects`, `getProjectById(77)` (found), `getProjectById(77)` (empty), `searchProjects` (400). | • `searchProjects` normalizes to `projects` + `search_info.total`.<br>• `getProjectById` finds project 77.<br>• On empty (after the React Query cache is cleared) it throws "Project with ID 77 not found.".<br>• Two calls within the 15 s stale window hit the endpoint once (the project is served from the cache).<br>• A 400 with a message is mapped to `Error('Bad thing')`. |
| **TC-W9** | Update project | MSW captures the PATCH. | Call `updateProject(77, { project_title: 'Updated' })`. | • The method is PATCH, path `/projects/77`, body `{ project_title: 'Updated' }`.<br>• The updated project is returned. |
| **TC-W10** | Get one task | MSW mocks `GET /tasks/:id/`. | Call `getOneTask(5)`. | • It GETs `/tasks/5/`.<br>• It returns `{ task_id: 5, task_status: 'DONE', … }`. |
| **TC-W11** | `waitForTask` polls to a final status | The task reads RUNNING, a read fails, then DONE. | Call `waitForTask`. | It retries the failed read and returns the finished task. |
| **TC-W11b** | `waitForTask` gives up | The task is still RUNNING after `maxMs`. | Call `waitForTask` with a short `maxMs`. | It rejects. |
| **TC-W11c** | `waitForTask` stops when the user leaves | An `AbortSignal` is passed. | Abort it while polling. | Polling stops and the promise rejects. |

### X. Validate Email Page (`ValidateEmailPage`)

*`features/auth/pages/ValidateEmailPage.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-X1** | Validate & redirect | `GET /users/:id/welcome/:token` returns `{ ok: true }`. | Render at `/validate/1/tok`. | The token is validated and the user is redirected to the Login page. |
| **TC-X2** | Error layout + register again | The welcome endpoint returns a 400 `{ message: 'invalid token' }`. | Render at `/validate/1/badtok`, then click **Register again**. | • The error layout shows a **Register again** button.<br>• Clicking it navigates to the Register page. |
| **TC-X3** | Missing params (no API call) | The route has no `:id`/`:token` params. | Render at `/validate`. | • The error state (**Register again**) shows.<br>• The welcome API is never called. |

### Y. Register API (unit)

*`features/auth/api/register.api.test.ts`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-Y1** | `registerUser` success | `POST /users` returns 201 `{ user_id: 1 }`. | Call `registerUser(payload)`. | • It resolves to `{ user_id: 1 }`.<br>• The request hits `/users`. |
| **TC-Y1b** | Empty success body | `POST /users` returns 201 with an empty (non-JSON) body. | Call `registerUser(payload)`. | It resolves to `null`. |
| **TC-Y2** | Error mapping + fallback | `POST /users` returns a 400 `{ errors: [{ msg: 'Email taken' }] }`, then a bodiless 500. | Call `registerUser(payload)` for each case. | • The 400 rejects with "Email taken".<br>• The bodiless 500 rejects with "Registration failed (HTTP 500)". |
| **TC-Y3** | `validateEmail` success + error mapping | `GET /users/:id/welcome/:token` returns success, empty body, bodiless 404, then a 400 with a message. | Call `validateEmail('1', 'tok')` for each case. | • Success resolves `{ ok: true }` and hits `/users/1/welcome/tok`.<br>• An empty body resolves to `null`.<br>• A bodiless 404 rejects with "Email validation failed (HTTP 404)".<br>• A 400 rejects with the backend message "bad". |

### Z. Top Bar (`TopBar`)

*`app/layouts/TopBar.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-Z1** | Authenticated nav + user menu | The user is logged in (`loginAsUser`). | Render the TopBar and click the "John Doe" avatar. | • The "Projects" and "Tasks" nav links and the user name are shown.<br>• The menu opens with the **Settings**, **EcoTaxa account** and **Log out** items. |
| **TC-Z2** | Menu navigation | The user is logged in. | Open the avatar menu and click **Settings**. | The app navigates to `/settings` (the "Settings Page" heading renders). |
| **TC-Z3** | Logout clears the store & returns home | The user is logged in; `POST /auth/logout` is mocked. | Open the menu and click **Log out**. | • The app navigates to the Home page.<br>• The logout endpoint was called.<br>• `useAuthStore.isAuthenticated` becomes `false`. |
| **TC-Z4** | Logged-out state shows auth buttons | The user is not authenticated. | Render the TopBar and click **Log in**. | • The "Explore" link is shown, the "Projects" link is absent.<br>• **Log in** and **Register** buttons are shown.<br>• Clicking **Log in** navigates to the Login page. |

### AA. Auth Store (unit)

*`features/auth/store/auth.store.test.ts`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-AA1** | `setUser` / `clearUser` | The store is reset (`user: null`, unauthenticated, loading). | Call `setUser(user)`, then `clearUser()`. | • After `setUser`: `user` set, `isAuthenticated = true`, `isAuthLoading = false`.<br>• After `clearUser`: `user = null`, `isAuthenticated = false`, `isAuthLoading = false`. |
| **TC-AA2** | Loading toggles only `isAuthLoading` | The store is reset. | Call `finishAuthLoading()`, then `setLoading(true)`. | • `finishAuthLoading` sets `isAuthLoading = false` and leaves `isAuthenticated` untouched.<br>• `setLoading(true)` sets `isAuthLoading = true`. |

### AB. QC Charts (`QcProfileChart` & `QcSampleCard`)

*`features/projects/components/QcProfileChart.test.tsx` · `features/projects/components/QcSampleCard.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-AB1** | Always renders the title caption | Empty series. | Render `<QcProfileChart title="Vertical profile of the pressure" … />`. | The title caption is rendered. |
| **TC-AB2** | "No data" fallback | A single series with no points. | Render the chart. | • The "No data" text is shown.<br>• The ScatterChart `<svg>` is not mounted at all. |
| **TC-AB3** | Renders the chart (svg) | A series with points `[1, 2, 3]`. | Render the chart. | • "No data" is absent.<br>• An `<svg>` is present. |
| **TC-AB4** | Log scale drops an all-zero series | One positive series `[2,4,8]` and one all-zero series `[0,0,0]`, `xScale="log"`. | Render the chart. | • "No data" is absent and the `<svg>` renders.<br>• The all-zero series is dropped without crashing (regression guard for "Unexpected numItems value: 0"). |
| **TC-AB5** | Log falls back to linear when nothing is positive | A single all-zero series `[0,0]`, `xScale="log"`. | Render the chart. | • The component keeps a linear scale (plots the zeros).<br>• "No data" is absent and the `<svg>` renders. |
| **TC-AB6** | Sample header & every graph title | A sample built by `makeSample()`. | Render `<QcSampleCard>`. | The "Sample : omer2_5" header and every graph title (pressure, imaged volume, black, particle LPM) render. |
| **TC-AB7** | REMOVE FROM IMPORT calls `onRemove` | A sample card with an `onRemove` spy. | Click **REMOVE FROM IMPORT**. | `onRemove` is called once with the sample name `'omer2_5'`. |
| **TC-AB8** | `removeDisabled` disables the button | The card is rendered with `removeDisabled`. | Inspect the remove button. | The **REMOVE FROM IMPORT** button is disabled. |
| **TC-AB9** | Image-filtering metadata (rounded %) | `image_filtering` with `removed_images: { count: 3, percent: 12.6 }`. | Render the card. | The metadata shows First `10`, Last `99999`, Last used `11`, and Removed `3 / 13%` (12.6 → 13). |
| **TC-AB10** | "No dark frames" placeholder | `black_profile` is null. | Render the card. | The "No dark frames for this instrument" placeholder is shown. |
| **TC-AB11** | Black profile chart present | `black_profile` is a binned profile. | Render the card. | • The "No dark frames" placeholder is absent.<br>• The "Vertical profile of black" title renders. |
| **TC-AB15** | Pressure profile in two series | A sample with kept and removed images. | Render the card. | The pressure profile is plotted as two series: kept images in blue, removed ones in red. |
| **TC-AB16** | Line variant | `variant="line"`. | Render the chart. | One polyline is drawn per series instead of visible markers. |
| **TC-AB17** | Points variant draws no line | Default `variant="points"`. | Render the chart. | No polyline is drawn. |
| **TC-AB18** | Legend outside the svg | A chart with a legend. | Render the chart. | The legend sits outside the `<svg>`, so the charts of a card stay aligned. |
| **TC-AB19** | Batched points | `variant="points"` with many points. | Render the chart. | The points are drawn in batched paths, not one `<circle>` per point. |
| **TC-AB20** | Hidden markers of the line variant | `variant="line"`. | Render the chart. | One marker element per point is kept, hidden by its class. |
| **TC-AB21** | Depth axis by default | A depth sample, or a backend that sends no `vertical_axis`. | Render the card. | The vertical axis reads "depth (m)". |
| **TC-AB22** | Binned profile without bin size | A binned profile with no bin size. | Render the card. | The axis keeps its plain title (no "1 m bins"). |
| **TC-AB23** | Legend of the pressure graph | A sample with kept and removed images. | Render the card. | The pressure graph has a legend: "images kept" (blue) and "images removed by filters" (red). |
| **TC-AB24** | Emphasized chart title | `emphasizeTitle` set, then not set. | Render the chart. | • With `emphasizeTitle` the title is bold, at the same size as the plain caption.<br>• Without it the title is not bold. |
| **TC-AB25** | Emphasized profile titles in the sample QC tab only | A sample with a black profile. | Render `<QcSampleGraphs emphasizeProfileTitles>`, then the review `<QcSampleCard>`. | • The imaged volume, black and particle titles are bold; the pressure title is not.<br>• In the review card none of them is bold. |
| ♿ **TC-AB12** | Readable label & empty state as text | Empty series, then a populated series. | Render, then rerender with points. | • The title caption is the readable description and "No data" is the accessible empty state.<br>• The description persists once the chart is populated. |
| ♿ **TC-AB13** | Metadata fields label-associated & read-only | A sample card is rendered. | Inspect First image / Last image / Last used / Removed images. | Each input is label-associated, not disabled, and carries a `readonly` attribute (legible + reachable). |
| ♿ **TC-AB14** | REMOVE FROM IMPORT keyboard-operable | A card with an `onRemove` spy. | Focus the remove button and press Enter. | • The button receives focus.<br>• `onRemove` is called with `'omer2_5'`. |

### AC. Core HTTP Utility (`http.ts`)

*`shared/api/http.test.ts`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-AC1** | Standard success | The target endpoint returns 200 `{ message: 'success data' }`. | Call `http(TEST_URL)`. | The parsed JSON is returned (`response.message === 'success data'`). |
| **TC-AC2** | Standard API error | The target returns 400 `{ message: 'Invalid data' }`. | Call `http(TEST_URL)`. | The promise rejects/throws for the component to catch. |
| **TC-AC2.1** | Error-array extraction | The target returns 500 with `{ errors: ['EcoTaxa project is already linked…'] }`. | Call `http(TEST_URL)`. | It rejects with the first backend error (matches `/already linked/i`). |
| **TC-AC3** | Refresh token loop (success) | The target returns 401 on the first attempt then 200; `POST /auth/refreshToken` succeeds. | Call `http(TEST_URL)`. | • The 401 is intercepted, the token is refreshed and the original request is retried.<br>• The final data is returned and the target was hit exactly twice. |
| **TC-AC4** | Refresh token loop (failure) | The target returns 401 and the refresh endpoint also returns 401. | Call `http(TEST_URL)`. | It rejects with a "Session expired" error (`/Session expired/i`). |
| **TC-AC5** | Single refresh for concurrent 401s | Two parallel calls both get 401; the refresh succeeds; the retry wave gets 200. | Call `http` twice via `Promise.all`. | • Both resolve to `{ message: 'ok' }`.<br>• The refresh runs exactly once (`refreshCount === 1`); the target is hit 4 times total. |
| **TC-AC6** | Retry error surfaced | The target returns 401 then 500 after a successful refresh. | Call `http(TEST_URL)`. | • It rejects with the retry error (`/Retry failed on backend/i`).<br>• The target is hit exactly twice. |
| **TC-AC7** | Empty successful bodies | A DELETE endpoint answers 204, or 200 with no body. | Call `http(TEST_URL)`. | It resolves to `undefined` instead of failing on JSON parsing. |
| **TC-AC8** | `ApiError` carries status and messages | The target answers 422 with `{ errors: ['First problem', { msg: 'Second problem' }] }`. | Call `http(TEST_URL)`. | • It rejects with an `ApiError`: `status` 422, `message` "First problem", `messages` both messages.<br>• Neither `isAccessDenied` nor `isNotFound`. |
| **TC-AC9** | Refusal vs not found | Targets answer 401 (refresh succeeds, retry still 401), 403 and 404. | Call them through `http`, `httpText` and `httpBlob`. | • 401 and 403 are `isAccessDenied`, 404 is `isNotFound`.<br>• A plain `Error` (network failure) is neither. |
| **TC-AC10** | Body without message | The target answers 502 with an HTML body. | Call `http(TEST_URL)`. | The error reads "HTTP Error: 502", with `status` 502 and no messages. |

### AD. Routing & Guards

*`test/routing/ProtectedRoute.test.tsx` · `test/routing/PublicOnlyRoute.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-AD1** | Block unauthenticated access | The user is not authenticated. | Render a `<ProtectedRoute>` at `/projects`. | • The protected content ("Protected Projects") is not rendered.<br>• The user is redirected to `/login` (the "Login Page" renders). |
| **TC-AD2** | Allow authenticated access | The user is authenticated (`loginAsUser`). | Render a `<ProtectedRoute>` at `/projects`. | The protected content ("Protected Projects") is rendered; no redirect. |
| **TC-AD3** | Public-only redirect | The user is authenticated. | Render `<PublicOnlyRoute>` at `/login`, then unmount and render it at `/register`. | • On `/login`: the Login page is not rendered; the app lands on Explore.<br>• On `/register`: the Register page is not rendered; the app lands on Explore. |
| **TC-AD4** | Deep-link return after login | The user is not authenticated and opens `/projects/5` (a `ProtectedRoute`). | Get redirected to `/login`, fill the form and log in. | The app lands back on `/projects/5`, not on Explore (`PublicOnlyRoute` re-renders as soon as the user is set, before the login page's own `navigate()`, so it aims at the requested page too). |

### AE. Admin — Tasks Tab (`AdminTasksTab`)

*`features/admin/components/AdminTasksTab.test.tsx` — reuses `useTasksTable`, hitting `POST /tasks/searches` + `DELETE /tasks/:id/`.*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-AE1** | Render & load | The tasks search returns 2 tasks (IMPORT, BACKUP). | Render the Admin Tasks tab. | • The "Tasks" and "Task list" headings render.<br>• The IMPORT and BACKUP rows appear.<br>• At least one search call was issued. |
| **TC-AE2** | Empty state | The search returns no tasks. | Render the tab. | The "No rows" overlay is shown. |
| **TC-AE3** | Pagination (1-indexed) | The search returns 1 row with `total = 45`. | Click **Go to next page**. | The latest search call carries `page=2` and `limit=10`. |
| **TC-AE4** | Status search (LIKE) | The tab is loaded. | Type "error" in the Search field. | The latest filters equal `[{ field: 'task_status', operator: 'LIKE', value: '%error%' }]`. |
| **TC-AE5** | Task id search (exact) | The tab is loaded. | Switch the Attribute to "Task id" and type "42". | The latest filters equal `[{ field: 'task_id', operator: '=', value: 42 }]`. |
| **TC-AE6** | Row click → `from=/admin/tasks` | Two tasks: id 3 (project 7) and id 4 (project null). | Click the orphan row (4), then the valid row (3). | • Clicking the orphan row does not navigate.<br>• Clicking task 3 navigates to the detail page and passes `state.from = '/admin/tasks'` (so "Back" returns here). |
| **TC-AE7b** | DELETE disabled for an unfinished task | The selection holds a RUNNING task. | Select it. | **DELETE** stays disabled. |
| **TC-AE7** | Delete after confirmation | Logged in as an admin (the tab sits behind `AdminRoute`); 2 tasks; the confirm dialog is answered yes; delete mocked OK. | Select 2 rows, click **DELETE**. | • Both IDs are deleted (`[1, 2]`).<br>• The "Selected tasks removed successfully." snackbar shows.<br>• The selection returns to "0 items selected". |
| **TC-AE8** | Bulk actions need a selection | The tab is loaded, nothing is selected. | Inspect the USERS and PROJECTS bulk-action buttons. | Both are disabled until a task is selected. |
| **TC-AE9** | Error alert | `POST /tasks/searches` returns 500. | Render the tab. | • "Failed to load tasks" is shown.<br>• No IMPORT row is rendered. |
| **TC-AE10** | `?project=` scopes the search | — | Open `/admin/tasks?project=41,42`. | • The search filters `task_project_id IN [41, 42]`.<br>• A "2 projects" chip is shown. |
| **TC-AE11** | Single project, exact match | — | Open `/admin/tasks?project=7`. | • The search filters `task_project_id = 7`.<br>• A "Project #7" chip is shown. |
| **TC-AE12** | USERS scoped to the task owners | Three tasks owned by users 11, 22 and 11. | Select them, click **USERS**. | The users tab opens scoped to the distinct owners (`/admin/users?owner=11,22`). |
| **TC-AE13** | PROJECTS scoped to the task projects | Two tasks of project 7. | Select them, click **PROJECTS**. | The projects tab opens at `/admin/projects?project=7`. |

### AF. Admin — Users Tab (`AdminUsersTab`, `adminUsers.api`)

*`features/admin/components/AdminUsersTab.test.tsx` — hits `POST /users/searches` (list), `PATCH /users/:id/` (grant/revoke admin) and `DELETE /users/:id/` (delete accounts). `adminUsers.api.test.ts` pins the search and PATCH endpoints at the API layer against MSW; its ids TC-AF17–18 are also used by two tab tests, hence the *(API)* / *(tab)* marks below.*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-AF1** | Render & load | The users search returns John Doe and Jane Roe. | Render the Admin Users tab. | • The "Users" and "User list" headings render.<br>• "John Doe" and "jane@roe.com" appear.<br>• The default sort is `desc(user_id)`. |
| **TC-AF2** | Empty state | The search returns no users. | Render the tab. | The "No rows" overlay is shown. |
| **TC-AF3** | Country resolution | A user has country `FR`. | Render the tab. | The ISO code resolves to the display name "France". |
| **TC-AF4** | Administrate flag (Yes / No) | One admin user and one non-admin user. | Inspect the Administrate column. | It renders "Yes" for the admin and "No" for the non-admin. |
| **TC-AF5** | Account status icons | Three users: active, pending (invalid email), deactivated (deleted). | Inspect the status column. | The `CheckCircleIcon` (active), `MailOutlineIcon` (pending) and `ErrorIcon` (deactivated) are shown. |
| **TC-AF6** | Name search (LIKE, default attribute) | The default attribute is Name. | Type "doe" in the Search field. | The latest filters equal `[{ field: 'last_name', operator: 'LIKE', value: '%doe%' }]`. |
| **TC-AF7** | User id search (exact) | The tab is loaded. | Switch the Attribute to "User id" and type "42". | The latest filters equal `[{ field: 'user_id', operator: '=', value: 42 }]`. |
| **TC-AF8** | Pagination (1-indexed) | The search returns 1 row with `total = 45`. | Click **Go to next page**. | The latest search call carries `page=2` and `limit=10`. |
| **TC-AF9** | Grant admin after confirmation | 2 non-admin users; the confirm dialog is answered yes; patch mocked OK. | Select 2 rows, click **ADD ADMIN**. | • Two PATCH calls fire, each with `is_admin: true`, for user IDs `[1, 2]`.<br>• The "Admin rights granted." snackbar shows.<br>• The selection returns to "0 items selected". |
| **TC-AF10** | Revoke admin after confirmation | One admin user (id 5); the confirm dialog is answered yes; patch mocked OK. | Select the row, click **REMOVE ADMIN**. | • A single PATCH fires: `{ userId: 5, body: { is_admin: false } }`.<br>• The "Admin rights revoked." snackbar shows. |
| **TC-AF11** | Cancel action (no API call) | The confirm dialog is answered no. | Select a row and click **ADD ADMIN**. | No PATCH call is made. |
| **TC-AF12** | Disabled actions without selection | Nothing is selected. | Inspect **ADD ADMIN** and **REMOVE ADMIN**. | Both are disabled. |
| **TC-AF13** | Action bar without selection | The tab is loaded, nothing is selected. | Inspect the action bar. | • **NEW USER** is enabled.<br>• **DELETE**, **TASKS** and **PROJECTS** are disabled.<br>• The removed **REMOVE FROM ALL PROJECTS**, **ACTIVE** and **DEACTIVATE** buttons are absent. |
| **TC-AF14** | Prevents selecting a deleted account | One active user and one anonymized/deleted user. | Inspect the row checkboxes. | Exactly one checkbox is disabled (the deleted user cannot be selected). |
| **TC-AF15** | Search error alert | `POST /users/searches` returns 500. | Render the tab. | • "Failed to load users" is shown.<br>• "John Doe" is not rendered. |
| **TC-AF16** | Partial failure keeps failed users selected | 2 users; the confirm dialog is answered yes; the PATCH for user 2 returns 500, user 1 succeeds. | Select both rows and click **ADD ADMIN**. | • The "Failed to update some users." snackbar shows.<br>• Only the failed user stays selected ("1 items selected"). |
| **TC-AF17** *(API)* | `searchUsers` query + body split | MSW captures `POST /users/searches`. | Call with page/limit/sort_by and a filter array. | `page`/`limit`/`sort_by` are in the query; the filter array is the POST body. |
| **TC-AF18** *(API)* | `setUserAdmin` PATCHes one user | MSW captures `PATCH /users/:id/`. | Call `setUserAdmin(7, true)`. | A `PATCH /users/7/` carries `{ is_admin: true }` and returns the updated row. |
| **TC-AF17** *(tab)* | Delete accounts after confirmation | 2 users; the confirm dialog is answered yes. | Select both rows, click **DELETE**. | • `DELETE /users/:id/` is sent for users 1 and 2.<br>• The "User account(s) deleted." snackbar shows. |
| **TC-AF18** *(tab)* | NEW USER opens the create modal | The tab is loaded. | Click **NEW USER**. | A dialog with the "Create user" heading opens. |
| **TC-AF19** | Row click → user settings | A user with id 7. | Click the "John Doe" row. | The app navigates to `/settings/7/ecopart_account`. |
| **TC-AF20** | PROJECTS filtered by the selected user | A user with id 3. | Select the row, click **PROJECTS**. | The app navigates to `/admin/projects?users=3`. |
| **TC-AF21** | Manager / member project counts | `POST /projects/searches` answers 3 for a `managers` filter and 5 for a `members` filter. | Render the tab. | The row shows the counts 3 and 5. |
| **TC-AF22** | `?project=` filters by the project's people | Project 41 has manager 10 and members 20, 30. | Open `/admin/users?project=41`. | • The user search filters `user_id IN [10, 20, 30]`.<br>• A "Members of project #41" chip is shown. |
| **TC-AF23** | `?owner=` scopes by user id | — | Open `/admin/users?owner=11,22` (from the TASKS tab). | • The user search filters `user_id IN [11, 22]`.<br>• A "2 task owners" chip is shown. |
| **TC-AF24** | Project counts of a long list | The "All" page size shows many users. | Render the tab. | The manager / member counts load 6 requests at a time, never more. |
| **TC-AF25** | `?organisation=` scopes by organisation name | — | Open `/admin/users?organisation=["LOV","Sorbonne University"]` (from the ORGANISATIONS tab). | • The user search filters `organisation IN ["LOV", "Sorbonne University"]`.<br>• A "2 organisations" chip is shown. |

### Create user dialog (`CreateUserModal`)

*`features/admin/components/CreateUserModal.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-CU1** | Submit disabled until valid | The dialog is open. | Fill the form field by field. | The submit button stays disabled until the form is valid. |
| **TC-CU2** | Create the user | `POST /users` succeeds. | Fill the form and submit. | `POST /users` is sent, then `onCreated` and `onClose` are called. |
| **TC-CU3** | Server error | `POST /users` fails. | Submit a valid form. | The server error is shown and the dialog stays open. |

### AP. Admin — Organisations Tab (`AdminOrganisationsTab`, `adminOrganisations.api`)

*`features/admin/components/AdminOrganisationsTab.test.tsx` — hits `POST /organisations/searches` (list), `PATCH /organisations/:id` (edit dialog), `GET /organisations/edmo` and `GET /organisations/ror` (EDMO and ROR searches), `POST /organisations/:id/merge` (merge dialog) and `DELETE /organisations/:id`. `adminOrganisations.api.test.ts` pins the request shapes against MSW; `organisationMerge.test.ts` and `userFilterParams.test.ts` cover the default merge target and the `?organisation=` parsing.*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-AP1** | List sorted by name, EDMO and ROR links | 2 organisations, one with EDMO id 4962, one with ROR id 05r5y6641. | Render the tab. | • The search is sorted by `asc(organisation_name)`.<br>• The EDMO id links to `https://edmo.seadatanet.org/report/4962`, the ROR id to `https://ror.org/05r5y6641`. |
| **TC-AP2** | Without EDMO or ROR id only | The tab is loaded. | Switch **Without EDMO or ROR id only** on. | The search filters `organisation_edmo_id = null` and `organisation_ror_id = null`. |
| **TC-AP3** | Edit: EDMO search, EDMO name, save | `GET /organisations/edmo` finds EDMO 1279. | Click a row, search "villefranche", pick the EDMO entry, click **Use the EDMO name**, **Save**. | • `PATCH /organisations/:id` carries the EDMO name and id 1279.<br>• The dialog closes. |
| **TC-AP4** | Name already used | `PATCH` answers 409 "Organisation name already used by another organisation". | Rename to an existing name and save. | The backend message is shown in the dialog. |
| **TC-AP5** | Merge into the EDMO one by default | 2 organisations, one with an EDMO id. | Select both, click **MERGE**, confirm. | • The organisation with an EDMO id is kept by default and the users moved are counted.<br>• `POST /organisations/2/merge` carries `{ organisation_ids: [1] }`. |
| **TC-AP6** | Delete after confirmation | An organisation without users; the confirm dialog is answered yes. | Select it, click **DELETE**. | `DELETE /organisations/1` is sent. |
| **TC-AP7** | USERS of the selection | Organisation "LOV". | Select it, click **USERS**. | The app navigates to `/admin/users?organisation=["LOV"]`. |
| **TC-AP8** | EDMO down | `GET /organisations/edmo` answers 502. | Type a name in the EDMO field. | "EDMO cannot be searched now" is shown, not "No EDMO organisation found: search ROR below". |
| **TC-AP9** | EDMO search cut at 200 | The EDMO search answers 200 matches. | Type "university", then narrow it. | "Only 200 matches are shown: type more of the name, or the EDMO id." heads the list, and goes once fewer matches come back. |
| **TC-AP10** *(API)* | `searchOrganisations` query + body split | MSW captures `POST /organisations/searches`. | Call with page/limit/sort_by and a filter array. | `page`/`limit`/`sort_by` are in the query; the filters are the body. |
| **TC-AP11** *(API)* | `updateOrganisation` sends only the fields given | MSW captures `PATCH /organisations/:id`. | Call with `{ organisation_edmo_id: null }`. | The body is `{ organisation_edmo_id: null }`. |
| **TC-AP12** *(API)* | `mergeOrganisations` | MSW captures `POST /organisations/:id/merge`. | Call `mergeOrganisations(2, [5, 7])`. | `POST /organisations/2/merge` carries `{ organisation_ids: [5, 7] }`. |
| **TC-AP13** *(API)* | `searchEdmoOrganisations` encodes the name | MSW captures `GET /organisations/edmo`. | Call with "LOV & co". | The `name` query parameter is "LOV & co" and the matches are returned. |
| **TC-AP14** | Default merge target | — | Call `defaultMergeTarget` on several lists. | The organisation with an EDMO id, else the one with a ROR id, else the one with most users, else the lowest id. |
| **TC-AP15** | `?project=` / `?owner=` id parsing | — | Parse `"3, 1,x,-2,3"` and `null`. | `[3, 1]` and `[]`: invalid ids and duplicates dropped. |
| **TC-AP16** | `?organisation=` parsing | — | Parse a JSON array with duplicates, blanks and a number, then non-arrays. | The distinct non-blank names (commas kept); anything else gives `[]`. |
| **TC-AP17** *(API)* | `searchRorOrganisations` encodes the name | MSW captures `GET /organisations/ror`. | Call with "https://ror.org/05r5y6641". | The `name` query parameter is the URL as typed and the matches are returned. |
| **TC-AP18** | Edit: not in EDMO, ROR id and name, save | `GET /organisations/edmo` finds nothing, `GET /organisations/ror` finds ROR 05r5y6641. | Click a row, search EDMO, then ROR, pick the ROR entry, click **Use the ROR name**, **Save**. | • "No EDMO organisation found: search ROR below" is shown.<br>• The ROR page link is `https://ror.org/05r5y6641`.<br>• `PATCH /organisations/:id` carries the ROR name and `organisation_ror_id: "05r5y6641"`. |
| **TC-AP19** | Remove the ROR id | An organisation with ROR id 05r5y6641. | Click its row, **Remove the ROR id**, **Save**. | `PATCH /organisations/:id` carries `{ organisation_ror_id: null }`. |

### AG. Admin — Projects Tab (`AdminProjectsTab`)

*`features/admin/components/AdminProjectsTab.test.tsx` — hits `POST /projects/searches` (list, with the `nbr_sample` / `nbr_ctd_sample` totals), `DELETE /projects/:id/` (bulk delete) and `POST /admin/samples/pivots/regenerate` (RECOMPUTE PIVOTS).*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-AG1** | Render & load (managers & members) | The projects search returns 2 projects with managers and members. | Render the Admin Projects tab. | • The "Projects" and "Project list" headings render.<br>• The project titles, managers ("Marc Picheral") and members ("Julie Coustenoble") appear.<br>• The default sort is `desc(project_id)` and the admin scope omits `for_managing` (empty filters). |
| **TC-AG2** | "Not linked" chip | A project has no EcoTaxa project (`ecotaxa_project_name: null`). | Render the tab. | The "Not linked" chip is shown. |
| **TC-AG3** | Empty state | The search returns no projects. | Render the tab. | The "No rows" overlay is shown. |
| **TC-AG4** | Title search (LIKE, default attribute) | The default attribute is Title. | Type "bats" in the Search field. | The latest filters equal `[{ field: 'project_title', operator: 'LIKE', value: '%bats%' }]`. |
| **TC-AG5** | Project id search (exact) | The tab is loaded. | Switch the Attribute to "Project id" and type "473". | The latest filters equal `[{ field: 'project_id', operator: '=', value: 473 }]`. |
| **TC-AG6** | Manager search (exact) | The tab is loaded. | Switch the Attribute to "Manager (user id)" and type "10". | The latest filters equal `[{ field: 'managers', operator: '=', value: 10 }]`. |
| **TC-AG7** | Non-numeric manager input (no filter) | The Manager attribute is selected. | Type "Marc" (non-numeric) in the Search field. | No manager filter is sent (an empty filter list), rather than a value the backend would reject. |
| **TC-AG8** | Delete after confirmation | 2 projects; the confirm dialog is answered yes; delete mocked OK. | Select 2 rows, click **DELETE**. | • Both IDs are deleted (`[1, 2]`).<br>• The "Project(s) deleted." snackbar shows.<br>• The selection returns to "0 items selected". |
| **TC-AG9** | Cancel delete (no API call) | The confirm dialog is answered no. | Select a row and click **DELETE**. | No DELETE call is made. |
| **TC-AG10** | Disabled delete without selection | Nothing is selected. | Inspect the **DELETE** button. | It is disabled. |
| **TC-AG11** | Action bar without selection | The tab is loaded, nothing is selected. | Inspect the action bar. | • **TASKS** and **USERS** are disabled.<br>• The removed **NEW PROJECT**, **REMOVE ALL MANAGER** and **REMOVE ALL MEMBERS** buttons are absent. |
| **TC-AG12** | Partial failure keeps failed projects selected | 2 projects; the confirm dialog is answered yes; the DELETE for project 2 returns 500, project 1 succeeds. | Select both rows and click **DELETE**. | • The "Failed to delete some projects." snackbar shows.<br>• Only the failed project stays selected ("1 items selected"). |
| **TC-AG13** | Search error alert | `POST /projects/searches` returns 500. | Render the tab. | "Failed to load projects" is shown. |
| **TC-AG14** | TASKS filtered by the selection | Projects 41 and 42. | Select both rows, click **TASKS**. | The app navigates to `/admin/tasks?project=41,42`. |
| **TC-AG15** | USERS filtered by the selection | Project 41. | Select the row, click **USERS**. | The app navigates to `/admin/users?project=41`. |
| **TC-AG16** | `?project=` scopes the search | — | Open `/admin/projects?project=41,42` (from the TASKS tab). | • The search filters `project_id IN [41, 42]`.<br>• A "2 projects" chip is shown. |
| **TC-AG17** | Privacy column | The search returns a project with `privacy_status` `public` and one without it. | Render the tab. | A **Privacy** column shows "Open" and "Private" (a missing status reads as private); its header carries the privacy info point (TC-AL9). |
| **TC-AG18** | Sample total columns | The project search returns `nbr_sample: 12` and `nbr_ctd_sample: 7`. | Render the tab. | The **Samples** cell shows 12 and the **Samples with CTD** cell shows 7, each in its own column. |
| **TC-AG19** | Privacy filter | The search returns one project. | Pick **Public** in the **Privacy** select. | The next search carries exactly `privacy_status = visible`. |
| **TC-AG20** | Unsortable columns | The tab is loaded. | Inspect the column headers. | **Samples** is sortable; **Managers** and **Privacy**, which the backend cannot sort, are not. |
| **TC-AG21** | Server-side sort on the sample totals | 40 projects, one page shown. | Click the **Samples** header twice. | The search carries `sort_by=asc(nbr_sample),desc(project_id)`, then `desc(nbr_sample),desc(project_id)`: every project is sorted, not just the page. |
| **TC-AG22** | RECOMPUTE PIVOTS on the selection | Two projects; the confirm dialog is answered yes. | **RECOMPUTE PIVOTS** is disabled without selection; select project 2 and click it. | • One `POST /admin/samples/pivots/regenerate` with `{ project_ids: [2], force: false }`.<br>• "Pivot regeneration task #9 started"; the selection is kept. |
| **TC-AG23** | Row click opens the project | One project, id 473. | Click its row. | The location is `/projects/473/stats`. |

### AH. Admin — Quick Access Tab (`AdminQuickAccessTab`)

*`features/admin/components/AdminQuickAccessTab.test.tsx` — derives four counters from the `search_info.total` of `POST /projects/searches`, `POST /users/searches` and two `POST /tasks/searches` (exports vs. all tasks, told apart by filters).*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-AH1** | Render the four counters | The four searches return totals 340 / 600 / 450 / 367. | Render the Admin Quick Access tab. | • The "Quick access" heading renders.<br>• The four counters (340, 600, 450, 367) and their labels (Projects, Users, Exports, Tasks) are shown. |
| **TC-AH2** | Exports filter & default period | The counters load with the default period. | Render the tab. | • The Exports counter sends an `IN` filter on the export task types (`['EXPORT', 'EXPORT_BACKUP', 'EXPORT_RAW']`).<br>• "All time" (the default) sends no creation-date filter on any counter. |
| **TC-AH3** | Period scopes every counter (LIKE) | The tab is loaded. | Pick "This year" in the Period selector. | • Each counter gains a `LIKE` date-prefix filter on its creation-date field (e.g. `"2026%"`).<br>• Exports keep the type `IN` filter **and** gain the date-prefix filter. |
| **TC-AH4** | Shortcuts & useful links | The counters load. | Inspect the shortcuts and links. | • The "See all projects/tasks as administrator" shortcuts render.<br>• The "GitHub repository" link points to `https://github.com/ecotaxa/ecopart_front`. |
| **TC-AH5** | Single failing counter (no banner) | One counter's request returns 500; the others succeed. | Render the tab. | • The failing counter shows "—".<br>• The global error banner is **not** raised. |
| **TC-AH6** | All counters fail (error banner) | Every search returns 500. | Render the tab. | The "Failed to load the administration statistics" banner is shown. |
| **TC-AH7** | RECOMPUTE ALL PIVOTS | The counters load. | Click **RECOMPUTE ALL PIVOTS**, refuse the confirmation, click again and accept. | • A refusal sends nothing.<br>• Once accepted ("Recompute pivots" dialog), one `POST /admin/samples/pivots/regenerate` with `{ force: false }`: every UVP5 project, up-to-date pivots kept.<br>• "Pivot regeneration task #77 started". |
| **TC-AH8** | Refused start | The endpoint answers 403. | Click **RECOMPUTE ALL PIVOTS** and accept. | The server message ("Logged user cannot regenerate pivots") is shown. |
| **TC-AH9** | Force the up-to-date pivots | The confirmation is open. | Tick "Also rebuild the pivots already up to date", click **Recompute**. | The body is `{ force: true }`. |
| **TC-AH10** | Regeneration already running | The endpoint answers 409. | Click **RECOMPUTE ALL PIVOTS** and accept. | "A pivot regeneration task is already running" is shown. |

### AI. Admin — Statistics dashboard (`AdminStatisticsSection`, `KpiCard`, `BreakdownChart`, `EvolutionChart`, `adminStats.api`, `formatBytes`, `prettifyLabel`, `chartColors`)

*The admin statistics dashboard, tested across every layer under one section: the `AdminStatisticsSection` component (a single `GET /admin/stats` query, tested vs MSW), its presentational parts (`KpiCard` + the two MUI X charts, which render in jsdom via the `ResizeObserver`/`getBoundingClientRect` stubs), the `adminStats.api` fetcher, and the pure helpers (`formatBytes`, `prettifyLabel`, `chartColorAt`). Basic stats + charts load immediately; the expensive storage/data-size figures are computed only on an explicit "Compute storage" click (`include_storage=true`), never on load or filter change. Utilities are unit-tested in isolation; the charts share a "No data" placeholder shown when there is nothing to plot.*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-AI1** | `formatBytes` guards nullish & non-positive | — | Call with `null`/`undefined`/`NaN`, then `0` and a negative. | Nullish/`NaN` → `"—"`; `0` and negatives → `"0 B"`. |
| **TC-AI2** | `formatBytes` scales & rounds | — | Format `512`, `1024`, `123456789`, `1536` (2 decimals) and `Number.MAX_VALUE`. | `"512 B"` (bytes whole), `"1.0 KB"`, `"117.7 MB"`, `"1.50 KB"`; never scales past `EB`. |
| **TC-AI3** | `prettifyLabel` prettifies enums | — | Prettify `"EXPORT_RAW"`, `"IMPORT_ECO_TAXA"`, `"PENDING"`. | `"Export raw"`, `"Import eco taxa"`, `"Pending"`. |
| **TC-AI4** | `prettifyLabel` leaves acronyms alone | — | Prettify `"UVP6LP"` and `"Zooscan"`. | Both are returned unchanged (acronym / mixed-case instrument names). |
| **TC-AI5** | `prettifyLabel` passes empty through | — | Prettify `""`. | `""`. |
| **TC-AI6** | `chartColorAt` wraps the palette | — | Read colours at `0`, `3`, `length` and `length + 1`. | Returns `chartColors[i]`, wrapping back to the first colour past the end. |
| **TC-AI7** | `getAdminStats` builds the full query | MSW captures `GET /admin/stats`. | Call with `from`/`to`/`granularity`/`include_storage: true`. | All four params are on the query string, with `include_storage=true`. |
| **TC-AI8** | `getAdminStats` omits `include_storage` when false | MSW captures the request. | Call with `include_storage: false`, then with no params. | `include_storage` is absent; a param-less call sends a bare path with no query string. |
| **TC-AI9** | `KpiCard` renders label/value/icon/sub | — | Render with a `sub` + `icon`, then re-render without a `sub`. | Label, value, icon and sub render; the caption line disappears when no `sub` is given. |
| **TC-AI10** | `KpiCard` accepts a pre-formatted value | — | Render with `value="117.7 MB"`. | The pre-formatted string renders as the value. |
| **TC-AI11** | `BreakdownChart` "No data" placeholder | — | Render with an empty list, then all-zero counts. | The "No data" placeholder shows and no chart is labelled. |
| **TC-AI12** | `BreakdownChart` bar (default) | Non-zero counts. | Render the default variant. | An accessible bar chart labelled with its title renders (no placeholder). |
| **TC-AI13** | `BreakdownChart` pie | Non-zero counts. | Render with `variant="pie"`. | An accessible pie chart labelled with its title renders. |
| **TC-AI14** | `EvolutionChart` "No data" placeholder | — | Render with no x labels, then an all-null series. | The "No data" placeholder shows and no chart is labelled. |
| **TC-AI15** | `EvolutionChart` line (default) | x labels + a numeric series. | Render the default variant. | An accessible line chart labelled with its title renders (no placeholder). |
| **TC-AI16** | `EvolutionChart` bar | x labels + a numeric series. | Render with `variant="bar"`. | An accessible bar chart labelled with its title renders. |
| **TC-AI17** | Section loads basic stats, defers storage | `GET /admin/stats` returns basic stats. | Render the section. | KPIs + an evolution chart render; the storage block shows the "not computed" placeholder and no request carries `include_storage=true`. |
| **TC-AI18** | Compute storage on click | The section is loaded. | Click "Compute storage & data size". | A request with `include_storage=true` fires and the storage KPI + data-size chart appear. |
| **TC-AI19** | Period change resets storage | Storage has been computed. | Change the period. | The storage block reverts to the placeholder and the refetch does **not** request storage again. |
| **TC-AI20** | `BreakdownChart` bar values | Non-zero counts. | Render with and without `showValues`. | Each count is written on its bar only when `showValues` is set. |
| **TC-AI21** | Projects by privacy chart | `GET /admin/stats` returns projects by privacy level. | Render the section. | The chart shows a count on each bar and readable level names. |

### AJ. Admin — Page shell & routing (`AdminPage`)

*The `/admin` console is a tabbed shell whose active panel is driven by the `:tabName` route param (linkable tabs, defaulting to QUICK ACCESS). Tests assert only the routing; the panels are covered in AE–AI, AP and AU, with their endpoints stubbed here.*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-AJ1** | Default tab | Route `/admin` (no slug). | Render the page. | The "EcoPart administration" heading renders and QUICK ACCESS is the selected tab. |
| **TC-AJ2** | Tab from slug | Route `/admin/users`. | Render the page. | USERS is selected and QUICK ACCESS is not. |
| **TC-AJ3** | Unknown slug falls back | Route `/admin/does-not-exist`. | Render the page. | QUICK ACCESS is selected (invalid slug ignored). |
| **TC-AJ4** | Clicking a tab navigates | Route `/admin`. | Click the PROJECTS tab. | Navigation updates the route param and PROJECTS becomes the selected tab. |

### AK. Auth Bootstrap (`app/AuthBootstrap.tsx`)

*`app/AuthBootstrap.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-AK1** | Cache dropped on user change | `fetchMe` is mocked to fail (signed out); a query is seeded in the app-wide `queryClient`. | Sign in user 1, seed again, sign in user 2, seed again, sign out. | After each change of signed-in user the seeded query is gone — a user never sees data cached by the previous one. |
| **TC-AK2** | Cache kept for the same user | User 1 is signed in and a query is seeded. | Call `setUser` again with the same `user_id` (renamed profile). | The seeded query is still there — only a change of identity clears the cache. |
| **TC-AK3** | Session-expired handler signs out | The bootstrap registered its handler through `setSessionExpiredHandler` (mocked); user 1 is signed in with a seeded query. | Invoke the registered handler. | `isAuthenticated = false`, `user = null`, and the cache is empty (signing out is a user change). |

### AL. Project access policy (`projectAccess`, `useProjectAccess`)

*`features/projects/utils/projectAccess.test.ts` · `features/projects/hooks/useProjectAccess.test.ts` · `shared/components/PrivacyStatusInfo.test.tsx`*

The front mirrors the backend policy to hide what would be refused: roles `admin` > `manager` >
`member` > `user` (contact is a flag, not a role), privacy `private` / `visible` / `public` /
`open` as computed by the backend (`privacy_status`, never recomputed; missing means private).
The UI names them Private, Public, Open and Open+: the backend ids keep the former names of the
last three (visible, public, open).

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-AL1** | Full matrix | None (pure function). | Call `isProjectActionAllowed(role, privacy, action)` for the 4 roles × 4 statuses × 6 actions. | • admin, manager: everything.<br>• member: everything but `manage`.<br>• user: `see` always, `figures` from visible, `export_particles` from public, `export_ecotaxa` when open, never `import` or `manage`. |
| **TC-AL2** | Role precedence | A project where user 1 is both manager and member. | Call `getProjectRole` for an admin, user 1, a member, a stranger. | admin, manager, member, user respectively; string ids are matched too. |
| **TC-AL3** | Missing user or project | No user, or no project. | Call `getProjectRole`. | A plain user, except an admin who stays admin. |
| **TC-AL4** | Fails closed | A payload without (or with an unknown) `privacy_status`. | Call `toPrivacyStatus` / `getProjectAccess`. | The status reads `private`, so a user gets no figures. |
| **TC-AL5** | Access summary | A user on a public project; a member on a private one. | Call `getProjectAccess`. | `{ role, privacy, can }` lists every action (`see`, `figures`, `export_particles` for the user; `import` but not `manage` for the member). |
| **TC-AL6** | Chip labels | None. | Call `privacyLabel` and `roleLabel`. | Private / Public / Open / Open+; Admin / Manager / Member / none for a user. |
| **TC-AL7** | Hook reads the auth store | Logged in as a member of a visible project. | Render `useProjectAccess(project)`. | role member, privacy visible, `import` allowed, `manage` refused. |
| **TC-AL8** | Unknown project | The project is still loading (`undefined`). | Render the hook as a user, then as an admin. | Only `see` for the user; everything for the admin. |
| **TC-AL9** | Privacy info point | None. | Hover the ⓘ of `PrivacyStatusInfo`. | The tooltip defines Private, Public, Open and Open+, in that order, as what a user without privilege may do. Open and Open+ mention the project's data license. It sits wherever the delays are set or a status is shown: **Data privacy delays and license** (new project, SECURITY tab), the STATS timeline, the chip of the project page, the **Privacy** columns of the projects page and the admin projects tab, the admin **Projects by privacy** chart, and the Explore status filter and table. |

### AM. Sample Details Page access gates (`SampleDetailsPage`)

*`features/projects/pages/SampleDetailsPage.test.tsx`*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-AM1** | Private project, user | A user without privilege; the project is private. | Open `/projects/555/samples/9`. | • The "Data hidden until the project becomes public" notice replaces the sample, no raw error.<br>• The sample is never requested; no **DELETE**. |
| **TC-AM2** | Public project, user | A user without privilege; the project is `visible` (shown Public); the sample has import tasks and a pending QC. | Open the CONTEXT, METADATA and QUALITY CHECKS tabs. | • The EcoTaxa sample link stays, the import task buttons are hidden.<br>• The position radios are disabled.<br>• No **Validate QC**; the EcoTaxa classification is said to be member-only and the EcoTaxa sample list is never requested. |
| **TC-AM3** | Member | A project member; a pending QC. | Open QUALITY CHECKS, then METADATA. | **Validate QC** is offered and the position radios are enabled; no **DELETE** (manager-only). |
| **TC-AM4** | Not found | The project does not exist; then the project exists but the sample answers 404. | Open the sample page. | "Project not found", then "This sample does not exist or has been deleted." |
| **TC-AM5** | Sample refused | The project is visible; the sample answers 403. | Open the sample page. | "Your account is not allowed to see this sample." |

### AU. Admin — Updates (`AdminUpdatesTab`, `useAdminUpdates`, `announcement.store`, `GlobalAnnouncementBanner`, `broadcastMessages.api`)

*The UPDATES tab broadcasts a single site-wide message to every user. The message is owned by the backend (`/broadcast_messages`: `GET` reads the current one — or `null` — for any authenticated user, `POST` sets/replaces it and `DELETE` clears it, both admin-only). The `useAnnouncementStore` Zustand store fetches it via `refresh()` and drives the admin mutations (`publish`/`clear`); only the per-viewer dismissal (`dismissedKey`, keyed on the message's creation timestamp) is persisted to `localStorage`. `GlobalAnnouncementBanner` — mounted in `MainLayout` — fetches only while a user is signed in, refetches on each navigation and shows the message on every page, with a close button that hides it for that viewer until a newer message is pushed. The tab/hook/store/banner tests mock the API; the API helpers themselves (TC-AU19–21) are exercised end-to-end against MSW.*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| **TC-AU1** | Render the creation form | No message is active. | Render the Admin Updates tab. | • The "Show message to all users" heading renders.<br>• The Message and Sub message fields and the "Message layout style" label are shown. |
| **TC-AU2** | CREATE gated on message + confirmation | The form is empty. | Type a message, then tick the confirmation. | • CREATE is disabled while empty.<br>• Still disabled with a message alone.<br>• Enabled once the confirmation is ticked. |
| **TC-AU3** | Create pushes & shows the message | The form is filled. | Fill Message + Sub message, pick "Warning", tick the confirmation, click **Create**. | • `setBroadcastMessage` is called with `{ message, sub_message, level: 'warning' }`.<br>• The form is replaced by the active-message view (no CREATE button). |
| **TC-AU4** | Remove returns to the form | A message is active. | Click the active alert's close button. | `deleteBroadcastMessage` is called, the broadcast is cleared and the creation form reappears. |
| **TC-AU4b** | Declining the removal keeps the message | A message is active; the confirm dialog is answered no. | Click the active alert's close button. | • The confirm dialog closes.<br>• `deleteBroadcastMessage` is not called and the message stays displayed (for everyone). |
| **TC-AU5** | Whitespace-only message stays invalid | `useAdminUpdates`. | Set the message to spaces and tick the confirmation. | `canCreate` is `false` (the `message.trim()` guard). |
| **TC-AU6** | Trims message & sub message | `useAdminUpdates`. | Set padded message/sub message, pick "Warning", confirm, `create()`. | `setBroadcastMessage` receives the trimmed strings and `activeAnnouncement` reflects them. |
| **TC-AU6b** | Blank sub message sent as `null` | `useAdminUpdates`. | Fill only the message, confirm, `create()`. | `setBroadcastMessage` receives `sub_message: null`. |
| **TC-AU7** | Form reset + toast after create | `useAdminUpdates`. | Fill the form and `create()`. | `message`/`subMessage` are empty, `severity` is back to `"info"`, `confirmed` is `false`, and `justCreated` is `true`. |
| **TC-AU8** | Dismiss the toast only | `useAdminUpdates` with a fresh announcement. | Call `dismissJustCreated()`. | `justCreated` is `false` while `activeAnnouncement` stays set. |
| **TC-AU9** | create() no-op when invalid | `useAdminUpdates`. | Set a message without confirming, then `create()`. | `setBroadcastMessage` is not called and `justCreated` stays `false`. |
| **TC-AU10** | remove() clears everything | `useAdminUpdates` with an active announcement. | Call `remove()`. | `deleteBroadcastMessage` is called, `activeAnnouncement` is `null` and `justCreated` is `false`. |
| **TC-AU10b** | Publish failure surfaces an error | `useAdminUpdates`; `setBroadcastMessage` rejects. | Fill the form, confirm, `create()`. | `error` holds the backend message, `activeAnnouncement` stays `null` and the form is preserved for retry. |
| **TC-AU11** | refresh loads the current broadcast | `announcement.store`; `getBroadcastMessage` resolves a message. | Call `refresh()`. | `broadcast` holds the fetched row and `loaded` is `true`. |
| **TC-AU11b** | refresh swallows backend errors | `announcement.store`; `getBroadcastMessage` rejects. | Call `refresh()`. | `broadcast` stays `null` and `loaded` is `true` (a failed banner fetch never breaks the page). |
| **TC-AU12** | publish sends input & stores result | `announcement.store`. | Call `publish(input)`. | `setBroadcastMessage` receives the input and `broadcast` holds the returned row. |
| **TC-AU13** | clear deletes on the backend | `announcement.store` with an active broadcast. | Call `clear()`. | `deleteBroadcastMessage` is called and `broadcast` becomes `null`. |
| **TC-AU13b** | dismiss records the timestamp | `announcement.store` with an active broadcast. | Call `dismiss()`. | `dismissedKey` equals the broadcast's creation timestamp and the broadcast is preserved. |
| **TC-AU13c** | Newer message reappears after dismissal | `isBroadcastVisible` helper. | Compare a dismissed message and a newer one (different timestamp). | The dismissed one is hidden; a newer timestamp is visible again; `null` is never visible. |
| **TC-AU14** | Persists only the dismissal key | `announcement.store`. | Set a broadcast then `dismiss()`. | `localStorage['ecopart-admin-announcement']` holds `dismissedKey` but **not** the message (the `partialize`). |
| **TC-AU15** | Banner hidden without a message | `getBroadcastMessage` resolves `null`. | Render `GlobalAnnouncementBanner`. | No alert is rendered. |
| **TC-AU16** | Banner hidden when dismissed | A message exists but `dismissedKey` matches its timestamp. | Render the banner. | No alert is rendered. |
| **TC-AU17** | Banner renders with the chosen level | `getBroadcastMessage` resolves a "warning" message with a sub message. | Render the banner. | The alert shows the message + sub message and carries the `MuiAlert-standardWarning` class. |
| **TC-AU18** | Banner close button dismisses | An active broadcast. | Click the banner's close button. | `dismissedKey` becomes the message's timestamp and the alert disappears. |
| **TC-AU19** | `getBroadcastMessage` reads the current row | `broadcastMessages.api` vs MSW; `GET /broadcast_messages` returns a message. | Call `getBroadcastMessage()`. | The parsed `BroadcastMessage` is returned from `/broadcast_messages`. |
| **TC-AU19b** | Empty/blank/`null`/bad body → `null` | `broadcastMessages.api` vs MSW; `GET` returns an empty, whitespace, `"null"`, or malformed body. | Call `getBroadcastMessage()`. | Each case resolves to `null` (the endpoint sends an empty body when no message is set; parse errors are swallowed). |
| **TC-AU20** | `setBroadcastMessage` POSTs the input | `broadcastMessages.api` vs MSW. | Call `setBroadcastMessage(input)`. | A `POST /broadcast_messages` carries the input body and the stored row is returned. |
| **TC-AU21** | `deleteBroadcastMessage` clears the message | `broadcastMessages.api` vs MSW. | Call `deleteBroadcastMessage()`. | A `DELETE /broadcast_messages` is sent and the promise resolves to `undefined`. |
| **TC-AU22** | No fetch while signed out | The visitor is signed out; the store even holds a message. | Render the banner. | `getBroadcastMessage` is never called and no alert is rendered. |
| **TC-AU23** | Signing in fetches the message | The visitor is signed out; a message exists. | Render the banner, then sign in. | The alert appears with the message, without a page reload. |
| **TC-AU24** | Refetch on navigation | Signed in; no message at first. | A message is pushed meanwhile; click a link to another page. | The banner refetches and shows the new message. |

### AN. Explore (`ExplorePage`, `useExploreData`, `explore.api`, `SelectionGraphs`, explore utils)

*`features/explore/pages/ExplorePage.test.tsx` · `features/explore/hooks/useExploreData.test.tsx` · `features/explore/api/explore.api.test.ts` · `features/explore/components/SelectionGraphs.test.tsx` · `features/explore/components/{ExploreMap,SelectionSamplesSection}.test.tsx` · `features/explore/utils/{exploreFilters,chartScales,accessRequestMail,decimate,samplePopup}.test.ts` · `test/routing/ExploreRoute.test.tsx` (the route is open to an anonymous visitor). These tests carry no `TC-…` id yet: run them by file (`npx vitest run src/features/explore`). The backend `/explore` routes are answered by `src/test/msw/explore.handlers.ts` (two projects, three samples, a summary and its EcoTaxa part, two size classes, one CTD variable, four images, one graph warning), with or without a session like the backend; `ecotaxaHandler(n)` answers a partial EcoTaxa part n times before the complete one. Only the intervals (the EcoTaxa polling) are faked, with `shouldAdvanceTime` so that `waitFor` keeps checking. On the page, the map is replaced by a memoized stand-in that counts its renders.*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| — | Default page | — | Open `/explore`. | • **Depth profiles** is pressed and the *Selected data stats* tab selected.<br>• The criteria are empty and the four counters (Projects, Samples, Particles, Images) read "—".<br>• "Set your data selection criteria" is shown. |
| — | Criteria applied only with "Apply filters" | The page is open. | Type an incomplete location, clear it, click **Apply filters**. | • **Apply filters** is disabled with "Fill the four coordinates, or none." while the location is incomplete.<br>• Once applied, the invitation disappears and the button is disabled again until something changes. |
| — | Time series page from the route | — | Open `/explore/time/exportable`. | • **Time series** is pressed and the *Exportable selection* heading renders.<br>• *Time bin* replaces *Pressure bin*; **Export selection** is disabled. |
| — | Graphs as depth profiles | Graph data with several keys. | Render `SelectionGraphs` in depth mode. | The first two keys of every graph are drawn, against *Depth [m]*, with the log10 scale; no time scale. |
| — | Time series wording | Same data. | Render in time mode. | The time series titles (LPM abundance, EcoTaxa classification…) and the *Absolute* CTD scale are used. |
| — | Hide / show a graph | — | Hide *CTD data*, then bring it back. | The graph card disappears, then comes back. |
| — | Add a taxon, reset | — | Add *detritus* to *EcoTaxa concentrations*, then reset the graph. | The taxon is drawn, then removed. |
| — | "Sum children" option | — | Untick *Sum concentrations of children categories*. | The change callback receives `false`. |
| — | Empty graphs | No data. | Render the graphs. | Every graph shows "No data". |
| — | Filter rules (`exploreFilters`) | — | Build the filters from an empty draft; validate locations and dates. | • An empty draft keeps every privacy status and no criterion.<br>• A location is empty or complete, in range, south below north; typed and drawn locations convert both ways.<br>• A date range may not end before it starts. |
| — | Chart scales (`chartScales`) | — | Map values and build ticks on linear, log10, log(x+1) and sqrt scales. | Round ticks, reversed ranges, values a scale cannot draw skipped (zero / negatives in log10), compact and distinct tick labels, a log10 fallback without a positive bound. |
| — | Access request mail (`accessRequestMail`) | A project with managers and a contact. | Build the `mailto:` link. | • It writes to the managers, else to the contact, else there is no link.<br>• Subject and body are pre-written (project, matching samples, mode, requester), spaces encoded as `%20`. |
| - | No warning while loading | - | Open `/explore`. | • The progress bar shows while the first answers are awaited, the "not available" warning never does.<br>• The project filter offers the two projects with their sample counts.<br>• Only `/explore/projects` and `/explore/map` are requested. |
| - | Map left alone by the tabs | The page is loaded. | Switch to the graphs tab, then to the exportable one. | The map stand-in is not rendered again. |
| - | Explore service missing | Every `/explore` route answers 404. | Open `/explore`. | The "not available" warning shows, and no error message. |
| - | Selection once applied | - | Click **Apply filters**. | • The counters read 2, 3, 125K and 4.2K.<br>• The selected projects and the EcoTaxa categories of the fixtures are listed. |
| - | Partial EcoTaxa figures | `/explore/ecotaxa` answers a partial part once. | Click **Apply filters**, open the exportable tab, come back, let one poll go. | • "EcoTaxa statistics are being read for 2 samples…" shows above the categories of the samples read so far (1 sample on the exportable tab).<br>• After the poll, the complete categories show and the note is gone; two `/explore/ecotaxa` requests. |
| - | Failed request | `/explore/selection` answers 500. | Click **Apply filters**. | The backend message shows in an error alert. |
| - | Anonymous visitor, the three tabs | Not logged in. | Open `/explore`, apply, open the graphs tab then the exportable tab. | The counters, the charts (two `/explore/graphs` requests), the exportable counters and the four images show. |
| - | Anonymous visitor, no export | Not logged in. | Open `/explore/exportable`, apply. | **Export selection** stays disabled once the selection is there, with "Log in to export data". |
| - | Anonymous visitor, no "My projects" | Not logged in, then logged in. | Open `/explore`. | The **My projects** filter only shows once logged in. |
| - | Graphs, logged in | Logged in. | Open `/explore/depth/graphs`, apply. | The abundance and CTD charts are drawn, the backend warning shows above them; one `/explore/graphs` request. |
| - | Random images | - | Open `/explore/exportable` (or the stats tab), apply: only a **Load random images** button, no `/explore/images` request. Click it, then **Other random images**. | Four images with their captions; the refresh requests `/explore/images` again. A new selection shows the button again. |
| - | Data hook (`useExploreData`) | MSW, requests recorded. | Render the hook with filters, tabs and users. | • Before any filter: projects and map only; neither available nor unavailable until the projects answer.<br>• A 404 or an unreachable backend makes it unavailable, without error, and nothing more is asked.<br>• The selection shows before its EcoTaxa part, which is merged when it arrives (never the one of the previous filters); an EcoTaxa failure keeps the selection and reports the error.<br>• A partial EcoTaxa part is asked again every 5 s, its figures staying on screen and the poll not counted as loading, until it is complete; then, or once the filters are cleared, it is no longer asked; the other routes are never polled.<br>• New filters keep the previous selection until theirs arrive; cleared filters empty it.<br>• Graphs only on the graphs tab once filters are applied, anonymous visitors included, asked again with the bin size once the slider rests; images only on the exportable tab, again on refresh. |
| - | API helpers (`explore.api`) | MSW. | Call every helper. | Methods, paths and JSON bodies of the contract; `{ projects }`, `{ samples }` and `{ images }` unwrapped; a refusal surfaces as an `ApiError` with the backend message; the query keys depend on the request and the user. |
| - | Curve thinning (`decimate`) | - | Thin curves of 8 to 100 000 points. | A short curve is kept as is; each slice keeps its lowest and highest value in order, on the value axis; never more points than asked; a slice without value keeps one point. |
| - | EcoTaxa concentrations of depth profiles | Graph data per EcoTaxa category. | Render `SelectionGraphs` in depth mode. | • The concentrations are drawn as steps, with the filters note and the backend warnings; the note shows before any concentration arrives.<br>• The "include predicted objects" option is reported to the caller. |
| - | EcoTaxa graph of time series coming soon | - | Render in time mode, hide the card. | The EcoTaxa card says "coming soon", without taxon picker, and can be hidden. |
| - | Missing CTD curves explained | Samples without CTD. | Render the CTD card. | The card says why those samples have no CTD curve. |
| - | Hovered curve | - | Hover a profile curve, then click it. | The sample is named with its details; a click keeps the popup open, with its links. |
| - | EcoTaxa concentrations requested (`useExploreData`) | MSW, requests recorded. | Render the hook on each tab and mode. | • Asked for depth profiles on the graphs tab only, with the EcoTaxa options; never for time series.<br>• Asked again, without a load, while samples are being read.<br>• An older backend without them: no curve and no error. |
| - | Maximum depth classes (`SelectionSamplesSection`) | A summary with maximum pressures. | Render the section. | • Every class is listed, empty ones included, with its share and the total; no table without any maximum pressure.<br>• The profiles by date and latitude are drawn. |
| - | Map popups (`ExploreMap`, `samplePopup`) | - | Click a sample on the map. | • The popup names the project and the instrument and links to the sample and project pages, in a new tab.<br>• The sample page is left out of a private project the user has no privilege on; members, admins and visible projects get it. |
| - | Map markers (`ExploreMap`) | - | Render the map, zoom in. | Fine circles with a white halo under their fill on the world view, in their own shape once zoomed in. |
| - | Band labels (`chartScales`) | - | Label bands of several heights. | Every band is labelled while tall enough, else every 2, 5, 10… bands. |
| - | Selection handed over to the export page | Logged in. | Open `/explore/exportable`, untick **Time**, apply, click **Export selection**. | • `/explore/export` opens.<br>• The applied criteria, the bins and the size classes of the graphs are saved in the tab (`sessionStorage`). |
| - | Criteria back from the export page | A selection was handed over. | Come back with **Modify selection** / **Back to Explore data** (router state `restoreSelection`), or with the browser Back button. | The criteria are back, already applied: the selection is requested without a click on **Apply filters**. |
| - | Fresh Explore page | A selection was handed over. | Reach `/explore/exportable` by a link, or open `/explore?projects=1`. | • By a link: empty criteria, no selection request.<br>• With `?projects=`: the projects of the route win. |
| - | Handed-over selection forgotten | A selection was handed over and restored. | Apply other criteria, or click **Clear all**. | Nothing is saved in the tab any more. |

### AN2. Export selection page (`ExportSelectionPage`, `useExportTask`, `export.api`, `exportSelection` utils)

*`features/explore/pages/ExportSelectionPage.test.tsx` · `features/explore/utils/exportSelection.test.ts` · `features/explore/api/export.api.test.ts` · `test/routing/ExploreRoute.test.tsx`. No `TC-…` id yet: run them by file. The page (`/explore/export`, logged-in users) receives the criteria applied in Explore through `sessionStorage` (`saveExploreSelection`), asks `POST /explore/export-selection` which of the matching samples each export accepts, and starts `POST /exports/binned` or `POST /exports/archive` with those sample ids. The fixtures of `explore.handlers.ts` answer for a user who may export the two Tara samples as a binned export and none as an archive (`exportSelection`), or both (`memberExportSelection`). The export and task routes have no default handler: each test declares its own. `downloadTaskFile` is mocked (it writes a file through the browser).*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| - | No selection | Nothing saved in the tab. | Open `/explore/export`. | "There is no selection to export" with **Go to Explore data**; `/explore/export-selection` is not requested. |
| - | Recap of the selection | A selection of one project was handed over. | Open the page. | • The criteria show as chips, with the date they were applied.<br>• "Left out of the export": 3 samples match, 2 can be exported, 1 has not passed visual QC.<br>• The counters, instruments, pressures and dates are those of the exportable selection. |
| - | Products offered | The user is a member of no project of the selection. | Open the page. | **Binned export** is chosen; **Archive recovery** is disabled and says why; no other product is offered; the "Next version" options and ODV are disabled. |
| - | Archive limited to the user's projects | The archive takes 1 sample of 2. | Choose **Archive recovery**. | "Limited to the projects you are a member or manager of: 1 sample of 2."; a component no sample has (CTD) is disabled. |
| - | Binned export, default options | - | Click **Start export**, let the task run then end. | • The summary announces the files, the bins (with a row estimate for depth profiles) and 45 × 4 columns.<br>• `/exports/binned` receives the two sample ids, `auto`, 5 m, 1 h, `detailed`, `tsv`.<br>• The task card shows the progress and the last log line, then **Download archive** and the `WARNING` lines of the log. |
| - | Binned export, chosen options | - | Choose reduced classes, Parquet, a 20 m bin, time for every sample, start. | The summary follows each choice (60 columns, `particles.parquet` beside `projects.tsv` and `samples.tsv`, the metadata tables being always TSV, row estimate, "1 h time bins") and the request carries them. |
| - | Archive recovery of a member | The archive takes both samples. | Choose **Archive recovery**, untick **Vignettes**, tick **Exclude not living categories**, start. | No format is offered (the metadata tables are always TSV). `/exports/archive` receives the two sample ids, the five components kept and the EcoTaxa option, without `format`, which the route refuses; the task card describes the export. |
| - | Export refused | `/exports/binned` answers 400. | Click **Start export**. | The backend message shows; no task card; the button is usable again. |
| - | Cancel | An export was started. | Click **Cancel**. | `/tasks/<id>/cancel` is called; the card says how the task ended, without download. |
| - | Started export found again | An export was started in this tab, and it failed. | Open the page again. | The task card is back without a new request, with the error of the task; another export can be started. |
| - | Nothing exportable | No sample may be exported. | Open the page. | A warning, the projects to ask access to with their **Request access** mail link, no product and no **Start export**. |
| - | Exportable samples unreadable | `/explore/export-selection` answers 500. | Open the page. | The backend message shows, no **Start export**. |
| - | Back to Explore | - | Click **Back to Explore data · Exportable selection**, or **Modify selection**. | `/explore/exportable` opens with the router state `restoreSelection`. |
| - | Route guard | - | Open `/explore/export` anonymous, then logged in. | Anonymous: sent to `/login`. Logged in: the export page, not an Explore tab. |
| - | Selection in the tab (`exportSelection`) | - | Save, read and clear the selection and the started export. | A round trip keeps everything; garbage or a selection without sample type reads as none; missing parts fall back to the defaults; a new hand-over forgets the export started before. |
| - | Wording and requests (`exportSelection`) | - | Describe criteria, bins and exports; build both requests. | The criteria in words and in order; the bin axes of each mode; the row estimate of depth profiles; the components an archive may hold with their sample counts; the bodies of both export routes. |
| - | API helpers (`export.api`) | MSW. | Call both helpers. | `POST /exports/binned` and `POST /exports/archive` with the request as body, the task returned; a refusal surfaces as an `ApiError`. |

### AO. Shared grid helpers, concurrency & EcoTaxa project picker

*`shared/hooks/useServerGridModels.test.ts` · `shared/utils/concurrency.test.ts` · `features/projects/components/EcoTaxaProjectPicker.test.tsx`. No `TC-…` id yet: run them by file.*

| ID | Title | Preconditions | Steps | Expected Result |
| --- | --- | --- | --- | --- |
| - | Column sort to `sort_by` (`toServerSortBy`) | A `ServerFields` map and a default sort. | Convert a grid sort model. | The column sort comes before the default one, which breaks the ties; a column sorts on each of its fields; without a sortable column sort, the default sort is used. |
| - | Column filters to backend filters (`toServerFilters`) | - | Convert grid filter models. | Text operators become a `LIKE` pattern, numeric operators send a number; an unfinished filter, an unknown operator or a column the backend does not filter is left out. |
| - | Column menus (`withServerFields`) | - | Wrap the grid columns. | Only the sort and filter menus the backend serves are kept. |
| - | `allSettledWithConcurrency` | - | Run tasks with a limit. | Never more than `limit` tasks at once, results in the order of the items; a rejection is recorded and the other tasks still run; an empty list calls nothing; a limit below 1 runs one at a time. |
| - | EcoTaxa project picker | An EcoTaxa account is picked. | Open the picker. | • Lists the account's manageable projects for the instrument, filterable by ID.<br>• A picked project the account no longer offers, or that no longer fits the instrument model, is dropped with a note under the field.<br>• An expired EcoTaxa session asks to log in again; when the list cannot be loaded, the ID can be typed. |
