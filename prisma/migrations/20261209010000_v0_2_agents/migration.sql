-- Remove demo mode: delete any simulated records, then drop the flags.
DELETE FROM "Alert" WHERE "isSimulated" = true;
DELETE FROM "Ticket" WHERE "isSimulated" = true;
DELETE FROM "Device" WHERE "isSimulated" = true;
DELETE FROM "Employee" WHERE "isSimulated" = true;
DELETE FROM "DeviceGroup" g WHERE g."description" = 'Created by demo seed' AND NOT EXISTS (SELECT 1 FROM "Device" d WHERE d."groupId" = g."id");

-- DropIndex
DROP INDEX IF EXISTS "Device_isSimulated_idx";

-- AlterTable
ALTER TABLE "Alert" DROP COLUMN "isSimulated";
ALTER TABLE "Device" DROP COLUMN "isSimulated";
ALTER TABLE "Employee" DROP COLUMN "isSimulated";
ALTER TABLE "Ticket" DROP COLUMN "isSimulated";

-- Enrollment tokens remember which device they enrolled.
ALTER TABLE "EnrollmentToken" ADD COLUMN "enrolledDeviceId" TEXT;

-- Security posture reported by the agent.
ALTER TABLE "Device" ADD COLUMN "posture" JSONB;
ALTER TABLE "Device" ADD COLUMN "postureAt" TIMESTAMP(3);
