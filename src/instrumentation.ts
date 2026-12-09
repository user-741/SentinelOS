/**
 * Runs once when the server starts and schedules background jobs:
 * - every minute: raise "stopped checking in" alerts for silent devices
 * - every hour: trim old telemetry (metrics 90 days, heartbeats 7 days), expired sessions and codes
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production") {
    const { startBackgroundJobs } = await import("./instrumentation-node");
    await startBackgroundJobs();
  }
}
