# Renewal Risk Radar

Example full-bleed **Page override** app built with `@bondren/apps-sdk`. Replaces a built-in page slot such as `renewals` or `home`, honors the viewer's active portfolio scope via `usePortfolioScope()`, joins open renewals with open account risks (`GET /renewals` + `GET /escalations`), and provides a `?safe_mode=1` link back to the built-in Bondren view.

## Recommended placement

In **Settings -> Apps -> Manage -> Page overrides**, assign this app to `Renewals (/renewals)` or `Home (/)`, then preview it before saving.

## Run and deploy

```bash
npm install
cp .env.example .env
npm run dev
```

```bash
npm run build
npx bondren-app deploy --app renewal-risk-radar --create --draft
```
