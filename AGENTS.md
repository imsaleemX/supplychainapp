# Project instructions for coding agents

These instructions are read by every coding agent working in this repo (Claude Code reads them through CLAUDE.md; Codex and Cursor read this file directly). Keep this file short and factual. The owner of this repo should edit the "About this product" section.

## About this product

- Product: _one sentence — who it is for and what it does_ (see `docs/spec.md`)
- Owner: _your name_
- This is an MVP built in one day. Prefer the simplest thing that works.

## Stack

- Next.js (App Router) with TypeScript and Tailwind CSS, in a single project.
- Hosted on Vercel; every merge to `main` deploys automatically.
- No database yet: keep data in the browser (`localStorage`) unless the owner asks for Supabase.

## Commands

- `npm run dev` — run locally at http://localhost:3000
- `npm run build` — production build; must pass before any pull request
- `npm run lint` — lint; must pass before any pull request

## How to work in this repo

1. Work on one GitHub issue at a time, on its own branch — never commit directly to `main`.
2. Before writing code, propose a short plan and wait for the owner to agree.
3. Keep changes small and focused on the issue's acceptance criteria. Do not add features nobody asked for.
4. After changing code, run `npm run lint` and `npm run build` and fix any errors.
5. Never edit or delete a test just to make it pass; explain the failure instead.
6. Explain what you changed in plain language: the owner is not a professional developer.

## Rules that must never be broken

- Never commit secrets. API keys live in `.env.local` (not committed) and in Vercel's environment variables.
- Never call a paid API (such as an LLM) from browser code; do it in server code only.
- Never add a new dependency without saying why.
- Never use or invent real personal or confidential company data; use made-up sample data.

## Definition of done

The issue's acceptance criteria are met, lint and build pass, the change was reviewed, and it is merged into `main` and live on Vercel.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
