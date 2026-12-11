# Code signing

SentinelOS releases are not signed yet. Windows shows "Windows protected your PC" (SmartScreen) the first time someone runs the installer. They can click More info, then Run anyway. Signing removes most of that warning and proves the file came from this project.

The build is ready for signing. You only need a certificate, then set a few environment variables before running `node desktop/make-installer.mjs`. It signs `SentinelOS.exe` and the installer.

## Options

| Option | Cost | Publisher name shown | Notes |
| --- | --- | --- | --- |
| SignPath Foundation | Free for open source | SignPath Foundation | Apply at signpath.org. Signed builds must come from GitHub Actions from this public repo, and each release needs your approval in SignPath. |
| Microsoft Artifact Signing (was Trusted Signing) | Monthly fee, see the Azure pricing page | Your name | Needs an Azure subscription and identity checks. Check that it's offered for individuals in Australia before paying. |
| Certificate from a CA (Certum, Sectigo, SSL.com and others) | Yearly fee | Your name | Keys must be on a hardware token or a cloud key service. Certum has a cheaper certificate for open source developers. |

A free self-made certificate doesn't help: Windows doesn't trust it.

## How to sign a build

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
Get-AuthenticodeSignature .\desktop\dist\SentinelOS-Setup-0.7.2.exe | Format-List Status, SignerCertificate
```

## Signing policy

This applies once releases are signed.

- Only files built from this repository's source and build scripts are signed.
- Third-party files bundled in the app (Electron, PostgreSQL, Node.js packages) keep their own publishers' signatures where they have one.
- The project owner, Latif Naderi, reviews and approves every signed release.
- Signing keys are never stored in this repository or in build logs.
- If a key is lost or misused, the certificate is revoked and the affected releases are listed in the release notes.
