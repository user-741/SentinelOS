-- Agent health, security alerts, Employee 360, API tokens, alert-to-ticket automation
ALTER TYPE "AlertType" ADD VALUE IF NOT EXISTS 'DEFENDER_THREAT';
ALTER TYPE "AlertType" ADD VALUE IF NOT EXISTS 'SECURITY_OFF';
ALTER TYPE "AlertType" ADD VALUE IF NOT EXISTS 'AGENT_PROBLEM';
ALTER TYPE "AlertType" ADD VALUE IF NOT EXISTS 'REMOTE_TOOL';

ALTER TABLE "Device" ADD COLUMN "agentHealth" JSONB;

ALTER TABLE "Employee" ADD COLUMN "adUsername" TEXT;

ALTER TABLE "Ticket" ADD COLUMN "requesterId" TEXT;
CREATE INDEX "Ticket_requesterId_idx" ON "Ticket"("requesterId");
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AutomationWorkflow" ADD COLUMN "createTicket" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "ApiToken" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ApiToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ApiToken_tokenHash_key" ON "ApiToken"("tokenHash");
CREATE INDEX "ApiToken_userId_idx" ON "ApiToken"("userId");
ALTER TABLE "ApiToken" ADD CONSTRAINT "ApiToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
