-- "What changed?" timeline
CREATE TYPE "ChangeCategory" AS ENUM ('SOFTWARE', 'SERVICE', 'SYSTEM', 'SECURITY', 'NETWORK');

CREATE TABLE "DeviceChange" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "category" "ChangeCategory" NOT NULL,
    "kind" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "before" TEXT,
    "after" TEXT,
    CONSTRAINT "DeviceChange_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DeviceChange_deviceId_detectedAt_idx" ON "DeviceChange"("deviceId", "detectedAt");
CREATE INDEX "DeviceChange_detectedAt_idx" ON "DeviceChange"("detectedAt");

ALTER TABLE "DeviceChange" ADD CONSTRAINT "DeviceChange_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;
