# Code signing policy

Releases of the app and installer are not code-signed yet, so Windows SmartScreen may warn before running the installer. SentinelOS is free, and signing is planned through a free programme for open source projects. The agent scripts that run on managed computers are always signed (see below).

## What is signed

`SentinelOS.exe` and the installer `SentinelOS-Setup-<version>.exe`, built by GitHub Actions (`.github/workflows/desktop-release.yml`) from the source in this public repository when a release is created. Nothing built anywhere else is signed with this certificate. Third-party programs inside the installer (PostgreSQL, Electron) keep their own publishers' signatures.

The agent scripts that run on managed computers are signed separately, with the SentinelOS release key (see [docs/SIGNING.md](docs/SIGNING.md)).

## Team and roles

| Role | Who |
|---|---|
| Author, reviewer and approver | Latif Naderi ([@user-741](https://github.com/user-741)) |

SentinelOS has one maintainer. Changes from anyone else are reviewed by the maintainer before they are merged. Every signing request is approved by hand. The maintainer uses multi-factor authentication on GitHub and SignPath.

## Privacy

SentinelOS will not transfer any information to other networked systems unless specifically requested by the user. It runs on your own computer, and your devices report only to your own console. The only outside requests are an optional check for new versions on GitHub, which sends nothing about your computers and can be turned off in Settings, and, only when someone sets up remote control on a PC, RustDesk's own download and its connection servers.

## What SentinelOS does to a computer

SentinelOS is IT management software (RMM): an IT administrator installs its agent on computers they manage, with an install command from their own console. The agent is visible as two scheduled tasks and a folder, runs only approved and signed scripts, and can be removed from the console or with `uninstall.ps1`. Its security checks only report a computer's own settings (antivirus, firewall, updates) to its administrator. It does not look for or use weaknesses in other systems.

---

## Signing a build yourself

SentinelOS releases are not signed yet. Windows shows "Windows protected your PC" (SmartScreen) the first time someone runs the installer. They can click More info, then Run anyway. Signing removes most of that warning and proves the file came from this project.

The build is ready for signing. You only need a certificate, then set a few environment variables before running `node desktop/make-installer.mjs`. It signs `SentinelOS.exe` and the installer.

### Options

| Option | Cost | Publisher name shown | Notes |
| --- | --- | --- | --- |
| SignPath Foundation | Free for open source | SignPath Foundation | Apply at signpath.org. Signed builds must come from GitHub Actions from this public repo, and each release needs your approval in SignPath. |
| Microsoft Artifact Signing (was Trusted Signing) | Monthly fee, see the Azure pricing page | Your name | Needs an Azure subscription and identity checks. Check that it's offered for individuals in Australia before paying. |
| Certificate from a CA (Certum, Sectigo, SSL.com and others) | Yearly fee | Your name | Keys must be on a hardware token or a cloud key service. Certum has a cheaper certificate for open source developers. |

A free self-made certificate doesn't help: Windows doesn't trust it.

### How to sign a build

Pick the one that matches your certificate, on a Windows computer with the Windows SDK (for signtool):

```powershell
# A certificate in the Windows certificate store (USB token or cloud key such as Certum SimplySign)
$env:SIGN_THUMBPRINT = "<40-character thumbprint>"

# Microsoft Artifact Signing
$env:SIGN_AZURE_DLIB = "C:\path\to\Azure.CodeSigning.Dlib.dll"
$env:SIGN_AZURE_JSON = "C:\path\to\metadata.json"

# A .pfx file (older certificates). Never commit the file or its password.
$env:SIGN_PFX = "C:\path\to\cert.pfx"; $env:SIGN_PASSWORD = "<password>"

node desktop/make-installer.mjs
```

Optional: `SIGN_TIMESTAMP_URL` to use your provider's timestamp server, and `SIGNTOOL` if signtool isn't on the PATH.

Check the result:

```powershell
Get-AuthenticodeSignature .\desktop\dist\SentinelOS-Setup-0.7.4.exe | Format-List Status, SignerCertificate
```

### Signing policy

This applies once releases are signed.

- Only files built from this repository's source and build scripts are signed.
- Third-party files bundled in the app (Electron, PostgreSQL, Node.js packages) keep their own publishers' signatures where they have one.
- The project owner, Latif Naderi, reviews and approves every signed release.
- Signing keys are never stored in this repository or in build logs.
- If a key is lost or misused, the certificate is revoked and the affected releases are listed in the release notes.
