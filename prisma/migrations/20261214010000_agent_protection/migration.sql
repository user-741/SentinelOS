-- Agent protection: per-PC removal codes and tamper alerts
ALTER TYPE "AlertType" ADD VALUE IF NOT EXISTS 'TAMPER';
ALTER TABLE "Device" ADD COLUMN "removalCode" TEXT;
ALTER TABLE "Device" ADD COLUMN "removalHash" TEXT;
