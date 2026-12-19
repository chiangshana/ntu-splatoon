-- 角色跟隊友位置：玩家可以選角色、可以關掉分享位置給隊友
-- AlterTable
ALTER TABLE "Player" ADD COLUMN "avatar" TEXT,
ADD COLUMN "sharePosition" BOOLEAN NOT NULL DEFAULT true;
