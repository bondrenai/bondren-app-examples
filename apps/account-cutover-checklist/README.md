# Account Cutover Checklist

Example account-placed app built with `@bondren/apps-sdk` demonstrating governed writes (`POST /tasks` and `PUT /tasks/{id}`), capability gating with `useAccess()`, record context via `useRecord()`, and live refresh via `useLiveEvent()`.

## Recommended placement

Enable **On every account** in **Settings -> Apps -> Manage**. When opened from an Account detail page, the app scopes environments and cutover tasks to that account automatically. When opened directly from navigation (`/a/account-cutover-checklist`), pick an account from the selector.

## Run and deploy

```bash
npm install
cp .env.example .env
npm run dev
```

```bash
npm run build
npx bondren-app deploy --app account-cutover-checklist --create --draft
```
