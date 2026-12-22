// qrcode-terminal 這個套件沒有附型別，這裡跟 TypeScript 說一下它長怎樣（只寫我們有用到的）
declare module "qrcode-terminal" {
  export function generate(text: string, options: { small?: boolean }, callback: (qrcode: string) => void): void;
}
