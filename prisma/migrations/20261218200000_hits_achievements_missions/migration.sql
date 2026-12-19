-- 戰報紀錄（建築被打中的每一下，回放用）、成就、本局任務
-- CreateEnum
CREATE TYPE "HitEffect" AS ENUM ('PAINT', 'WASH');

-- CreateTable
CREATE TABLE "BuildingHit" (
    "id" SERIAL NOT NULL,
    "roundId" INTEGER NOT NULL,
    "buildingId" TEXT NOT NULL,
    "playerId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "effect" "HitEffect" NOT NULL,
    "ownerTeamId" TEXT,
    "hp" INTEGER NOT NULL,
    "maxHp" INTEGER NOT NULL,
    "captured" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BuildingHit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlayerAchievement" (
    "playerId" TEXT NOT NULL,
    "achievementId" TEXT NOT NULL,
    "unlockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlayerAchievement_pkey" PRIMARY KEY ("playerId","achievementId")
);

-- CreateTable
CREATE TABLE "MissionDone" (
    "roundId" INTEGER NOT NULL,
    "playerId" TEXT NOT NULL,
    "missionId" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MissionDone_pkey" PRIMARY KEY ("roundId","playerId","missionId")
);

-- CreateIndex
CREATE INDEX "BuildingHit_roundId_createdAt_idx" ON "BuildingHit"("roundId", "createdAt");

-- CreateIndex
CREATE INDEX "BuildingHit_playerId_roundId_idx" ON "BuildingHit"("playerId", "roundId");

-- CreateIndex
CREATE INDEX "MissionDone_roundId_missionId_idx" ON "MissionDone"("roundId", "missionId");

-- AddForeignKey
ALTER TABLE "BuildingHit" ADD CONSTRAINT "BuildingHit_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "Round"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuildingHit" ADD CONSTRAINT "BuildingHit_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerAchievement" ADD CONSTRAINT "PlayerAchievement_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MissionDone" ADD CONSTRAINT "MissionDone_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "Round"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MissionDone" ADD CONSTRAINT "MissionDone_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

