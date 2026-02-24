-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_WorkOrder" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "woNumber" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "skuDescription" TEXT NOT NULL,
    "line" TEXT NOT NULL,
    "targetQuantity" INTEGER NOT NULL,
    "producedQuantity" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'Planned',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "startTime" DATETIME,
    "endTime" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_WorkOrder" ("createdAt", "endTime", "id", "line", "producedQuantity", "sku", "skuDescription", "startTime", "status", "targetQuantity", "updatedAt", "woNumber") SELECT "createdAt", "endTime", "id", "line", "producedQuantity", "sku", "skuDescription", "startTime", "status", "targetQuantity", "updatedAt", "woNumber" FROM "WorkOrder";
DROP TABLE "WorkOrder";
ALTER TABLE "new_WorkOrder" RENAME TO "WorkOrder";
CREATE UNIQUE INDEX "WorkOrder_woNumber_key" ON "WorkOrder"("woNumber");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
