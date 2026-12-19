// Prisma（我們用來操作資料庫的工具）的設定：資料表定義在哪、seed 要跑什麼
import { defineConfig } from "prisma/config";

// 有這個檔案之後，Prisma 就不會自己去讀 .env 了，所以這裡自己讀，不要刪
try {
  process.loadEnvFile();
} catch {
  // 沒有 .env 就用系統的環境變數
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    seed: "tsx prisma/seed.ts",
  },
});
