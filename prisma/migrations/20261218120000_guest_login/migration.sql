-- 免密碼進場：訪客帳號一開始沒有密碼，之後想綁定帳號再自己設
-- AlterTable
ALTER TABLE "Player" ALTER COLUMN "passwordHash" DROP NOT NULL;
