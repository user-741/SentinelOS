// Starts the console server and stops it if the SentinelOS app is gone (a crash, Task Manager, an
// update), so it never keeps running, and using the processor, on its own.
"use strict";
const parent = Number(process.env.SENTINEL_PARENT_PID) || process.ppid;
const alive = () => {
  try {
    process.kill(parent, 0);
    return true;
  } catch (e) {
    return e && e.code === "EPERM";
  }
};
setInterval(() => {
  if (!alive()) process.exit(0);
}, 3000).unref();
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Next.js standalone server is CommonJS
require("./server.js");
