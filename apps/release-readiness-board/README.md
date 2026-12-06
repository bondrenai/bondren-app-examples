# Release Readiness Board

Demo custom app built with `@bondren/apps-sdk` (featured in the [Extensible UI & Apps walkthrough](https://bondren.ai/demos/custom-apps-and-ui)).

Tracks customer production environments against a target software release, combines environment inventory facets (such as Kubernetes, Istio, or deployment topology), maps waiting customers to linked engineering tracker items (`GET /external-work`), and joins upcoming renewal dates and forecast ARR (`GET /renewals`).

## Supported placements

- **Navigation (`/a/release-readiness-board`):** Full fleet overview across all visible customer production environments.
- **Account tab (`company`):** Automatically scopes rows to the active account via `useRecord()`.
- **Environment tab (`environment`):** Automatically scopes rows to the active environment.
- **Page override (`home` or `environments`):** Switches to full-bleed layout via `usePageSlot()` and `useLayoutMode()`, rendering its own `PageTitle` and a `?safe_mode=1` link back to the built-in page.

## Configuration

Override the default product name and version thresholds in `.env`:

```dotenv
VITE_PRODUCT_NAME=Tarn Mesh
VITE_TARGET_RELEASE=2.6.3
VITE_MIN_SUPPORTED_MINOR=2.5
VITE_MIN_READY_VERSION=2.6.2
```

## Required API capabilities

In **Settings -> Apps -> Manage -> API capabilities**, grant:

- `company:read:any` (read visible customer environments and current inventories)
- `support:read` (read linked engineering tracker work items and affected accounts)
- `financial:read` (join open renewal dates and forecast ARR)

Each viewer still sees only the accounts permitted by their own role and workspace visibility rules.

## Run and deploy

```bash
npm install
cp .env.example .env
npm run dev
```

Push a draft version for review before activating it for everyone:

```bash
npm run build
npx bondren-app deploy --app release-readiness-board --create --draft
```
