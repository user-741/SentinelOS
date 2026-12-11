import "server-only";
import { EventEmitter } from "node:events";

/**
 * Wakes an agent that is waiting for commands as soon as one is queued for its PC, so commands start
 * within a second or two instead of at the next once-a-minute check-in. One process serves the
 * console, so an in-memory signal is enough; agents also re-check the database every few seconds.
 */
const g = globalThis as unknown as { __sentinelJobSignal?: EventEmitter };
const bus = (g.__sentinelJobSignal ??= new EventEmitter().setMaxListeners(0));

export function signalDevices(deviceIds: string[]) {
  for (const id of deviceIds) bus.emit(id);
}

/** Resolves when a command is queued for the device, or after `ms`. */
export function nextSignal(deviceId: string, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      bus.off(deviceId, done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    bus.on(deviceId, done);
  });
}
