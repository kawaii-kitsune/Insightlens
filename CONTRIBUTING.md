# Contributing to InsightLens

Thanks for helping improve InsightLens. This guide keeps contributions consistent and reviewable.

## Quick start

1. Fork the repo and create a feature branch.
2. Install deps with `npm install`.
3. Run `npm run dev` for local dev.

## Scripts

- `npm run dev` - start Next.js dev server
- `npm run lint` - run ESLint
- `npm run typecheck` - run TypeScript checks
- `npm run build` - production build

## Pull requests

- Keep changes focused and documented.
- Add tests when behavior changes or risk increases.
- Ensure `npm run lint`, `npm run typecheck`, and `npm run build` pass.
- Update `README.md` or docs when API or env vars change.

## Code style

- Prefer small, composable modules.
- Keep API routes focused and validate inputs.
- Avoid adding deps unless they reduce complexity.
