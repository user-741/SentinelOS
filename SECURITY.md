# Security policy

## Reporting a vulnerability

Please report security problems privately, using GitHub's **Report a vulnerability** button on the [Security tab](https://github.com/user-741/SentinelOS/security) of this repository. Don't open a public issue for a security problem.

Include what you found, how to reproduce it, and the version (Help, About in the app). You'll get a reply within 7 days. Fixes are released as a new version, and the release notes credit you unless you'd rather not be named.

## Supported versions

Only the latest release gets security fixes. The app tells you in its sidebar when a newer version is available.

## How SentinelOS is protected

The Security section of the [README](README.md#security) explains the design: the console listens only on this computer, agents connect over HTTPS to a certificate pinned in their install command, only approved commands with validated parameters can run, every action is audited, and secrets are encrypted with Windows DPAPI. The staff portal has its own port that serves only the portal, and the Mac and Linux agent pins the console's public key with curl.

## Known issues in dependencies

`npm audit` reports issues in a few dependencies. They are reviewed for each release, and none of them can be reached by someone using or attacking an installed copy:

| Package | Where it's used | Why it doesn't affect SentinelOS |
|---|---|---|
| `postcss` (Next.js's own copy) | Turning the app's stylesheets into CSS | The advisories need attacker-written CSS or source maps. SentinelOS only ever processes its own CSS, at build time. Next.js's file tracing copies the package into the server folder, but nothing in the running app passes it outside input. The fix needs Next.js 16. |
| `tar`, `glob`, `minimatch` | `electron-builder`, which packages the installer | Build tool only. Runs on the developer's machine on the project's own files, and is not in the installer. |
| `prisma`, `@prisma/config`, `effect` | Database tooling for developers | Used to generate code and manage development databases. Not in the installer, which applies its own SQL migrations. |

They will be updated when compatible fixes are available.
