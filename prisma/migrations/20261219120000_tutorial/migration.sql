-- 新手教學：玩家多一欄「教學收起來了沒」，多一張表記誰做完了哪一步

-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "tutorialHidden" BOOLEAN NOT NULL DEFAULT false;

-- 教學出來之前就已經有的玩家，當成已經會玩了，不用再教一次（想看的話自己可以再打開）
UPDATE "Player" SET "tutorialHidden" = true;

-- CreateTable
CREATE TABLE "TutorialStep" (
    "playerId" TEXT NOT NULL,
    "stepId" TEXT NOT NULL,
    "doneAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TutorialStep_pkey" PRIMARY KEY ("playerId","stepId")
);

-- AddForeignKey
ALTER TABLE "TutorialStep" ADD CONSTRAINT "TutorialStep_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
