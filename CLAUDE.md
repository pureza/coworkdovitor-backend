## Tech stack

- Node.js v24
- TypeScript
- Hono
- pnpm
- vite
- Neon for the database

## Useful commands

- pnpm compile
- pnpm test
- pnpm lint
- pnpm run dev
- pnpm build

## Guidelines

- Use recent versions of all dependencies except `@types/node`, for which you should use the latest v24.x.x version
- Use pnpm's `minimumReleaseAge` configuration option and set it to `7 days`
- Use recommended settings for all dependencies, including `pnpm`, `vite`, `vitest`, `typescript`, etc
- Annotate all function signatures avoiding `any`
- Write unit tests for everything
- Do not write comments for straightforward code
- When writing tests, I want all test names to start with "should"

## Code structure

- Place the domain models under `models/`
- Place the database access layer under `repositories/`. This should include only code that interacts with the database
  and nothing else
- Place the API endpoints under `api/`. The endpoints should validate the request and then delegate the business logic
  to the services layer
- Place general business logic under `services/`. Services are expected to call each other and to call the repositories
