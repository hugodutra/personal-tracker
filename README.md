# Six Months

Six Months is a self-hosted, offline-first personal fitness and body-metrics logbook progressive web app (PWA).

## Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — system architecture and technical contracts
- [DECISIONS.md](./DECISIONS.md) — architectural and technical decision log
- [DESIGN.md](./DESIGN.md) — design system tokens and content guidance

## Environment setup

Copy the environment template and adjust the placeholder values for local development:

```sh
cp .env.example .env
```

## Local development

Install dependencies and start the development server:

```sh
pnpm install
pnpm dev
```

## Quality commands

```sh
pnpm check
pnpm lint
pnpm test
pnpm build
```
