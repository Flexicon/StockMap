# StockMap

Keep track of pharmacy things.

Production: `https://apteki.nerfthis.xyz` (Cloudflare Workers + D1, protected by Cloudflare Access).

## Local development

```sh
npm install
npm run dev
```

The dev server listens on `0.0.0.0:6277`. Copy `.env.example` to `.env` and fill in the Google Maps keys and default map position first.

Quality gate: `npm run check` (lint, typecheck, tests).

## Deploys

Cloudflare Workers Builds is connected to this repository and deploys production on push.

```sh
npm run build       # nuxt build; Nitro writes .output/server/wrangler.json
npm run deploy      # manual production deploy (wrangler deploy)
npm run migrate:prod  # production D1 migrations
```

`wrangler deploy` picks up the Nitro-generated config automatically through `.wrangler/deploy/config.json`.
