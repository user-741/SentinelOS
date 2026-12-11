# Agent release signing

SentinelOS agents only run code signed with the SentinelOS release key:

- their own updates (`agent.ps1`, `uninstall.ps1`, `agent.sh`), and
- command scripts that are in the signed list of approved scripts (`commands.json`). The parameter
  rules for each script also come from that list, not from the console.

So even if someone takes over a SentinelOS console or its database, they can't make agents run code
that wasn't released. The agent refuses it, the command fails with "not signed with the SentinelOS
release key", and the console raises an "agent needs attention" alert.

## The key

- Public key: `public/agent/release-key.pem`, also built into `agent.ps1` (`$ReleaseKey`) and
  `agent.sh` (`RELEASE_KEY`). SHA-256 of the key:
  `6d4d52fb9700eb1168dd8e368183240aa7f89977e39f683054123c6468a21914`
- Private key: kept by the maintainer, off GitHub and off every console. It is never in this
  repository. Keep a backup offline. If it is lost, agents can't be updated until they're reinstalled.

Signatures are RSA 3072, PKCS #1 v1.5 with SHA-256, over the file with every carriage return removed
(so Windows and Unix checkouts give the same signature). PowerShell 5.1 and openssl check them with
nothing extra installed.

## Releasing

After changing an agent script or any command template:

```
npx tsx scripts/agent-manifest.ts                                    # update commands.json
node scripts/sign-agent.mjs <path to release-private-key.pem>        # on the computer with the key
npx tsx scripts/check-agent-signing.ts                               # check
```

Commit the `.sig` files with the change. `desktop/build.mjs` and the unit tests refuse to build or pass
if anything is unsigned, changed after signing, or the list of approved scripts is out of date.

## What it doesn't cover

- A brand-new install trusts the console you copied the install command from, because that is where
  it gets the agent. After that, the agent only accepts signed updates.
- An attacker who signs in to a console as an administrator can still use SentinelOS's real
  features, such as approved scripts, isolation or software deployment, because that is what an RMM
  is for. Require two-step sign-in for everyone (Settings > Console users) to make that much harder.
