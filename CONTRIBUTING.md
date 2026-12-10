# Contributing

Thanks for helping. Bug reports, fixes and ideas are all welcome.

## Reporting a bug

Open an issue with what you did, what you expected, what happened, your SentinelOS version (Help, About) and the Windows version of the PC involved. The app's logs (File, Open Logs Folder) help a lot. Remove anything private from them first.

Security problems go through [SECURITY.md](SECURITY.md), not public issues.

## Making a change

1. Install Node.js 22, then run `npm ci` and `npx prisma generate`.
2. For a development database, copy `.env.example` to `.env`, then run `npm run db:migrate`, `npm run db:seed` and `npm run dev`. Or run the desktop app with `npm run desktop:dev`.
3. Keep changes small and focused, and add tests for new logic (`tests/*.test.ts`, run with `npm test`).
4. Run `npx tsc --noEmit` and `npm test` before opening a pull request. If you changed what agents send or receive, run the end-to-end suites in `tests/e2e` against a running app too.

## Ground rules for the agent and commands

These keep SentinelOS safe to install on other people's computers, and pull requests that break them won't be merged:

- Commands are approved scripts with typed, validated parameters. No free-form PowerShell, and parameters are never pasted into script text.
- The agent must stay visible (its folder and scheduled tasks) and must work with the PowerShell 5.1 that comes with Windows.
- Nothing may collect passwords, keystrokes, screen contents, browsing or file contents, and nothing may send data anywhere except the user's own console.
- Disruptive commands ask for confirmation, and destructive ones are administrator-only.

## Licence

By contributing, you agree your work is released under the [MIT License](LICENSE).
