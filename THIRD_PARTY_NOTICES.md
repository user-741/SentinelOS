# Third-party notices

SentinelOS is released under the MIT License (see LICENSE). It includes or is built
with the following open-source components, each under its own licence. Full licence
texts are included with each package; the desktop app also ships Chromium's notices
as `LICENSES.chromium.html` next to the program.

| Component | Licence | Used for |
|---|---|---|
| PostgreSQL (via @embedded-postgres binaries) | PostgreSQL License | Local database in the desktop app |
| Electron | MIT | Desktop application shell |
| Chromium | BSD-3-Clause and others (see LICENSES.chromium.html) | Rendering engine inside Electron |
| Node.js | MIT | JavaScript runtime inside Electron |
| Next.js | MIT | Web console and API |
| React, React DOM | MIT | User interface |
| Prisma ORM (@prisma/client, @prisma/adapter-pg) | Apache-2.0 | Database access |
| node-postgres (pg) | MIT | Database driver |
| Tailwind CSS | MIT | Styling |
| Radix UI primitives | MIT | Accessible dialogs and controls |
| Lucide icons | ISC | Icons |
| Recharts | MIT | Charts |
| Zod | MIT | Input validation |
| bcryptjs | MIT | Password hashing |
| selfsigned, node-forge | MIT / BSD-3-Clause | Generating the agent gateway's certificate |
| qrcode, dijkstrajs, pngjs | MIT | QR code for setting up two-step sign-in |
| nodemailer | MIT-0 | Sending email notifications |
| caniuse-lite | CC-BY-4.0 | Browser support data used by Next.js. Data by the Can I Use project (caniuse.com), licensed under CC BY 4.0 |
| class-variance-authority, clsx, tailwind-merge | Apache-2.0 / MIT / MIT | Styling utilities |
| IBM Plex Sans, IBM Plex Mono (via @fontsource) | SIL Open Font License 1.1 | Typefaces. Copyright 2017 and 2019 IBM Corp. The full licence ships as OFL-IBM-Plex.txt in the app's resources folder |
| ImapFlow, mailparser | MIT | Reading the helpdesk mailbox |

PostgreSQL License: Portions Copyright (c) 1996-2025, The PostgreSQL Global Development
Group; Portions Copyright (c) 1994, The Regents of the University of California.
Permission to use, copy, modify, and distribute this software and its documentation for
any purpose, without fee, and without a written agreement is hereby granted, provided
that the above copyright notice and this paragraph and the following two paragraphs
appear in all copies. IN NO EVENT SHALL THE UNIVERSITY OF CALIFORNIA BE LIABLE TO ANY
PARTY FOR DIRECT, INDIRECT, SPECIAL, INCIDENTAL, OR CONSEQUENTIAL DAMAGES, INCLUDING LOST
PROFITS, ARISING OUT OF THE USE OF THIS SOFTWARE AND ITS DOCUMENTATION, EVEN IF THE
UNIVERSITY OF CALIFORNIA HAS BEEN ADVISED OF THE POSSIBILITY OF SUCH DAMAGE. THE
UNIVERSITY OF CALIFORNIA SPECIFICALLY DISCLAIMS ANY WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR
PURPOSE. THE SOFTWARE PROVIDED HEREUNDER IS ON AN "AS IS" BASIS, AND THE UNIVERSITY OF
CALIFORNIA HAS NO OBLIGATIONS TO PROVIDE MAINTENANCE, SUPPORT, UPDATES, ENHANCEMENTS, OR
MODIFICATIONS.

## Downloaded on request: RustDesk

When someone runs **Set up remote control**, the agent downloads RustDesk 1.5.0 from RustDesk's own GitHub releases onto that PC and installs it. SentinelOS doesn't include or change RustDesk. RustDesk is free software under the GNU Affero General Public License v3 (https://github.com/rustdesk/rustdesk), by PURSLANE.
