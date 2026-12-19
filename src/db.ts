// 連資料庫用的東西。整個後端共用這一個連線，不要在別的地方自己 new PrismaClient()
import { PrismaClient, type Prisma } from "@prisma/client";

export const prisma = new PrismaClient();

/** 在 prisma.$transaction(async (tx) => …) 裡面拿到的 tx，用法跟 prisma 一樣，只是裡面做的事會包成同一包 */
export type Tx = Prisma.TransactionClient;
