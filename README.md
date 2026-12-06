# Bondren App Examples

Open-source reference apps built with `@bondren/apps-sdk` and `@bondren/apps-cli`. Each folder under `apps/` is a standalone React 19 + TypeScript + Vite project you can copy, run locally against your Bondren deployment, and publish into your workspace with versioned releases and safe rollback.

Every app uses Bondren's viewer-delegated API bridge: the same PostgreSQL row-level security, role permissions, field classification, and provenance rules enforced in the built-in product apply automatically inside your custom UI.

## Example apps

| App | Placements | SDK patterns demonstrated | API endpoints used |
|---|---|---|---|
| [`release-readiness-board`](./apps/release-readiness-board) | Navigation (`/a/...`), Account tab, Environment tab, Page override | `useAppQuery`, `useRecord`, `usePageSlot`, `useLayoutMode`, `useHostTitle`, `AppLink`, `FilterChip`, `SearchInput`, `Stamp`, auto-height sizing | `GET /environments`, `GET /environments/{id}/current-inventory`, `GET /external-work`, `GET /external-work/issues`, `GET /renewals` |
| [`account-cutover-checklist`](./apps/account-cutover-checklist) | Account tab (`company`), Navigation | `useRecord`, `useAppQuery`, `useAppMutation`, `useAccess`, `useLiveEvent`, `useBondren().toast` | `GET /companies/{id}`, `GET /environments`, `GET /tasks`, `POST /tasks`, `PUT /tasks/{id}` |
| [`renewal-risk-radar`](./apps/renewal-risk-radar) | Built-in Page override (`renewals` or `home`), Navigation | Full-bleed `usePageSlot`, `usePortfolioScope`, `?safe_mode=1` escape hatch, `AppLink` | `GET /renewals`, `GET /escalations` |

## Quickstart

Install `@bondren/apps-sdk` and `@bondren/apps-cli` from the Bondren Apps distribution provided with your deployment, then run any app from its own directory:

```bash
cd apps/release-readiness-board
npm install
cp .env.example .env
# Set BONDREN_API_URL and BONDREN_TOKEN from Settings -> Apps -> Create app
npm run dev
```

If your deployment distributes SDK and CLI tarballs locally instead of a private npm registry:

```bash
npm install /path/to/bondren-apps-sdk-0.131.0.tgz
npm install -D /path/to/bondren-apps-cli-0.1.0.tgz
```

### Build and publish a draft version

```bash
npm run build
npx bondren-app deploy --app release-readiness-board --create --draft
```

Preview the draft in Bondren under **Settings -> Apps -> Manage -> Version history**, then activate it when ready or roll back to any prior version in one click.

## Layout notes (embedded vs. page override)

- **Embedded mode** (`/a/<slug>` and record tabs): `<BondrenAppProvider>` enables `EmbeddedAutoHeight` by default and sends `bondren:resize` messages so Bondren sizes the iframe to your content with zero clipping. Avoid `min-h-screen` on your outer `<main>` when `useLayoutMode() === "embedded"` so the frame can shrink cleanly when filters narrow the list.
- **Full-bleed mode** (built-in page overrides): `usePageSlot()` returns the overridden slot name (for example, `renewals` or `home`) and `useLayoutMode()` returns `"full_bleed"`. Always include a link with `?safe_mode=1` so members can inspect the built-in screen at any time.

## Security conventions

- Never commit `.env` files or development tokens.
- Each app's `vite.config.ts` attaches `BONDREN_TOKEN` only in local dev proxy requests targeting `https://` or loopback (`localhost`, `127.0.0.1`, `[::1]`).
- Production bundles (`npm run build`) never embed tokens; all API calls flow through the parent shell's `MessagePort` bridge.

## Resources

- Apps SDK documentation: [docs.bondren.ai/build/apps](https://docs.bondren.ai/build/apps/)
- Product walkthrough video: [bondren.ai/demos/custom-apps-and-ui](https://bondren.ai/demos/custom-apps-and-ui)

## License

MIT. See [LICENSE](./LICENSE). Note that `@bondren/apps-sdk` and `@bondren/apps-cli` themselves remain subject to the Bondren SDK License distributed with those packages.
