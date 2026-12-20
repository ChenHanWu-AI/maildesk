# Development

Use Node 24, pnpm 11.25.0 and a dedicated empty PostgreSQL database. Never use an existing mail database. For company website analysis install Python 3 with requests, beautifulsoup4 and lxml, exposing the command python.

```sh
node scripts/init.mjs
# Edit DATABASE_URL in .env to point at your isolated database.
pnpm install --frozen-lockfile --ignore-scripts
pnpm db:generate
pnpm db:deploy
pnpm test
pnpm typecheck
pnpm build
pnpm start
```

Native Next.js uses port 3000. Start the worker separately with `pnpm worker`. Compose uses an internal database hostname and a separate volume. Do not mix native and Compose processes on one database.

Use example.org addresses and synthetic data. Check the staged files with `node scripts/check-release.mjs`. Do not add customer files, secrets, backups, generated logs or screenshots containing personal information. Review all dependency and license changes before release.
