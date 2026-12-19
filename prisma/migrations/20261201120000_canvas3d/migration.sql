-- CreateEnum
CREATE TYPE "PaintMode" AS ENUM ('SINGLE', 'BOMB', 'TRAIL');

-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "walkCarryMeters" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "BuildingState" (
    "roundId" INTEGER NOT NULL,
    "buildingId" TEXT NOT NULL,
    "ownerTeamId" TEXT,
    "lastPaintedById" TEXT,
    "hp" INTEGER NOT NULL DEFAULT 0,
    "maxHp" INTEGER NOT NULL DEFAULT 5,
    "capturedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "shieldUntil" TIMESTAMP(3),

    CONSTRAINT "BuildingState_pkey" PRIMARY KEY ("roundId","buildingId")
);

-- CreateTable
CREATE TABLE "InkSplatter" (
    "id" TEXT NOT NULL,
    "roundId" INTEGER NOT NULL,
    "playerId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "mode" "PaintMode" NOT NULL,
    "seed" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InkSplatter_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BuildingState_roundId_ownerTeamId_idx" ON "BuildingState"("roundId", "ownerTeamId");

-- CreateIndex
CREATE INDEX "InkSplatter_roundId_createdAt_idx" ON "InkSplatter"("roundId", "createdAt");

-- CreateIndex
CREATE INDEX "InkSplatter_roundId_teamId_idx" ON "InkSplatter"("roundId", "teamId");

-- CreateIndex
CREATE INDEX "InkSplatter_playerId_mode_createdAt_idx" ON "InkSplatter"("playerId", "mode", "createdAt");

-- AddForeignKey
ALTER TABLE "BuildingState" ADD CONSTRAINT "BuildingState_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "Round"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuildingState" ADD CONSTRAINT "BuildingState_ownerTeamId_fkey" FOREIGN KEY ("ownerTeamId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuildingState" ADD CONSTRAINT "BuildingState_lastPaintedById_fkey" FOREIGN KEY ("lastPaintedById") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InkSplatter" ADD CONSTRAINT "InkSplatter_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "Round"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InkSplatter" ADD CONSTRAINT "InkSplatter_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InkSplatter" ADD CONSTRAINT "InkSplatter_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

