-- 本局大魔王：每一局記下這局是哪幾棟、要幾層、塗滿加幾分
-- 以前的局是空的（那時候還沒有大魔王），重播、算分都照當時的

-- AlterTable
ALTER TABLE "Round" ADD COLUMN     "bosses" JSONB NOT NULL DEFAULT '[]';
