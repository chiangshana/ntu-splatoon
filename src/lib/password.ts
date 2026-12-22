/**
 * 密碼不會直接存進資料庫，而是存「雜湊」：把密碼丟進一個單向的攪拌機，攪出一串看不懂的東西
 * 登入的時候把你打的密碼用同樣方法再攪一次，攪出來一樣就代表密碼對
 * 這樣就算資料庫外流，別人也看不到大家的密碼
 *
 * 用的是 Node 內建的 scrypt，不用另外裝套件
 * 存進資料庫長這樣："salt:hash"（salt 是每個人隨機加的一點料，讓一樣的密碼攪出來也不一樣）
 */
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [saltHex, hashHex] = stored.split(":");
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(actual, expected);
}
