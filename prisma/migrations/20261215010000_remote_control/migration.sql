-- Remote control with RustDesk: the PC's RustDesk ID and its unattended-access password (encrypted)
ALTER TABLE "Device" ADD COLUMN "rustdeskId" TEXT;
ALTER TABLE "Device" ADD COLUMN "rustdeskPassword" TEXT;
ALTER TABLE "Device" ADD COLUMN "rustdeskVersion" TEXT;
