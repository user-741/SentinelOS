-- Staff portal, email-to-ticket and ticket SLAs
ALTER TYPE "RoleName" ADD VALUE IF NOT EXISTS 'STAFF';

ALTER TABLE "User" ADD COLUMN "employeeId" TEXT;
CREATE UNIQUE INDEX "User_employeeId_key" ON "User"("employeeId");
ALTER TABLE "User" ADD CONSTRAINT "User_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Ticket" ALTER COLUMN "createdById" DROP NOT NULL;
ALTER TABLE "Ticket" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'CONSOLE';
ALTER TABLE "Ticket" ADD COLUMN "firstResponseAt" TIMESTAMP(3);
ALTER TABLE "Ticket" ADD COLUMN "responseDueAt" TIMESTAMP(3);
ALTER TABLE "Ticket" ADD COLUMN "resolveDueAt" TIMESTAMP(3);
ALTER TABLE "Ticket" ADD COLUMN "slaPausedAt" TIMESTAMP(3);
ALTER TABLE "Ticket" ADD COLUMN "responseBreachedAt" TIMESTAMP(3);
ALTER TABLE "Ticket" ADD COLUMN "resolveBreachedAt" TIMESTAMP(3);
CREATE INDEX "Ticket_resolveDueAt_idx" ON "Ticket"("resolveDueAt");

ALTER TABLE "TicketComment" ALTER COLUMN "authorId" DROP NOT NULL;
ALTER TABLE "TicketComment" ADD COLUMN "requesterId" TEXT;
ALTER TABLE "TicketComment" ADD COLUMN "viaEmail" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "TicketComment" ADD CONSTRAINT "TicketComment_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "PortalInvite" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PortalInvite_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PortalInvite_tokenHash_key" ON "PortalInvite"("tokenHash");
ALTER TABLE "PortalInvite" ADD CONSTRAINT "PortalInvite_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "InboundEmail" (
    "id" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "fromEmail" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "result" TEXT NOT NULL,
    "ticketId" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InboundEmail_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "InboundEmail_messageId_key" ON "InboundEmail"("messageId");
CREATE INDEX "InboundEmail_receivedAt_idx" ON "InboundEmail"("receivedAt");
