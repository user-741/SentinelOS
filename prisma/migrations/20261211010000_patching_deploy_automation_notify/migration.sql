-- Patch management, software deployment, automation, notifications

-- Device
ALTER TABLE "Device" ADD COLUMN "inventoryRequestedAt" TIMESTAMP(3);
ALTER TABLE "Device" ADD COLUMN "updatesScannedAt" TIMESTAMP(3);

-- Automation
ALTER TABLE "AutomationWorkflow" ADD COLUMN "trigger" TEXT NOT NULL DEFAULT 'SCHEDULE';
ALTER TABLE "AutomationWorkflow" ADD COLUMN "scheduleKind" TEXT;
ALTER TABLE "AutomationWorkflow" ADD COLUMN "timeOfDay" TEXT;
ALTER TABLE "AutomationWorkflow" ADD COLUMN "weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[];
ALTER TABLE "AutomationWorkflow" ADD COLUMN "intervalHours" INTEGER;
ALTER TABLE "AutomationWorkflow" ADD COLUMN "nextRunAt" TIMESTAMP(3);
ALTER TABLE "AutomationWorkflow" ADD COLUMN "lastRunAt" TIMESTAMP(3);
ALTER TABLE "AutomationWorkflow" ADD COLUMN "alertType" "AlertType";
ALTER TABLE "AutomationWorkflow" ADD COLUMN "cooldownMinutes" INTEGER NOT NULL DEFAULT 60;
ALTER TABLE "AutomationWorkflow" ADD COLUMN "alertCursor" TIMESTAMP(3);
ALTER TABLE "AutomationWorkflow" ADD COLUMN "targetKind" TEXT NOT NULL DEFAULT 'ALL';
ALTER TABLE "AutomationWorkflow" ADD COLUMN "targetGroupId" TEXT;
ALTER TABLE "AutomationWorkflow" ADD COLUMN "targetTag" TEXT;
ALTER TABLE "AutomationWorkflow" ADD COLUMN "targetDeviceIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
CREATE INDEX "AutomationWorkflow_isEnabled_nextRunAt_idx" ON "AutomationWorkflow"("isEnabled", "nextRunAt");

ALTER TABLE "WorkflowRun" ADD COLUMN "trigger" TEXT NOT NULL DEFAULT 'SCHEDULE';
ALTER TABLE "WorkflowRun" ADD COLUMN "alertId" TEXT;
ALTER TABLE "WorkflowRun" ADD COLUMN "deviceCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "WorkflowRun" ADD COLUMN "note" TEXT;
CREATE INDEX "WorkflowRun_workflowId_startedAt_idx" ON "WorkflowRun"("workflowId", "startedAt");

-- Updates
CREATE TABLE "DeviceUpdate" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "updateId" TEXT NOT NULL,
    "kb" TEXT,
    "title" TEXT NOT NULL,
    "severity" TEXT,
    "category" TEXT,
    "sizeBytes" BIGINT,
    "isSecurity" BOOLEAN NOT NULL DEFAULT false,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DeviceUpdate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DeviceUpdate_deviceId_updateId_key" ON "DeviceUpdate"("deviceId", "updateId");
CREATE INDEX "DeviceUpdate_kb_idx" ON "DeviceUpdate"("kb");
ALTER TABLE "DeviceUpdate" ADD CONSTRAINT "DeviceUpdate_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Software deployment
CREATE TABLE "SoftwarePackage" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "wingetId" TEXT,
    "msiUrl" TEXT,
    "msiSha256" TEXT,
    "msiProductCode" TEXT,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SoftwarePackage_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "SoftwarePackage" ADD CONSTRAINT "SoftwarePackage_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "Deployment" (
    "id" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Deployment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Deployment_createdAt_idx" ON "Deployment"("createdAt");
ALTER TABLE "Deployment" ADD CONSTRAINT "Deployment_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "SoftwarePackage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Deployment" ADD CONSTRAINT "Deployment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CommandExecution" ADD COLUMN "deploymentId" TEXT;
CREATE INDEX "CommandExecution_deploymentId_idx" ON "CommandExecution"("deploymentId");
CREATE INDEX "CommandExecution_workflowRunId_idx" ON "CommandExecution"("workflowRunId");
ALTER TABLE "CommandExecution" ADD CONSTRAINT "CommandExecution_deploymentId_fkey" FOREIGN KEY ("deploymentId") REFERENCES "Deployment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Notifications
CREATE TABLE "NotificationChannel" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "minSeverity" "AlertSeverity" NOT NULL DEFAULT 'WARNING',
    "notifyResolved" BOOLEAN NOT NULL DEFAULT false,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "cursor" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSentAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "NotificationChannel_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key")
);
