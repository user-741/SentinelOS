-- Remote access over VPNs, device isolation, saved reports, and Linux/macOS agents
ALTER TABLE "Device" ADD COLUMN "addresses" JSONB;
ALTER TABLE "Device" ADD COLUMN "vpnName" TEXT;
ALTER TABLE "Device" ADD COLUMN "lastSeenFrom" TEXT;
ALTER TABLE "Device" ADD COLUMN "platform" TEXT NOT NULL DEFAULT 'windows';
ALTER TABLE "Device" ADD COLUMN "isolatedAt" TIMESTAMP(3);

ALTER TABLE "CommandTemplate" ADD COLUMN "platforms" TEXT[] DEFAULT ARRAY['windows']::TEXT[];

CREATE TABLE "SavedReport" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "dataset" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SavedReport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SavedReport_createdById_idx" ON "SavedReport"("createdById");
ALTER TABLE "SavedReport" ADD CONSTRAINT "SavedReport_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
