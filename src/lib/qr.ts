/**
 * 把一個網址變成 QR code 的圖（SVG），大螢幕頁（public/screen.html）的「掃我加入」用
 *
 * 用的是 qrcode-terminal 套件裡附的 QRCode 程式（Kazuhiko Arase 寫的，MIT 授權），
 * demo 本來就有裝這個套件（終端機印 QR code 用的），所以不用多裝東西
 * 雲端主機如果沒裝到這個套件，就回 null，大螢幕頁會改成只顯示網址
 */
interface QRCodeInstance {
  addData(data: string): void;
  make(): void;
  getModuleCount(): number;
  isDark(row: number, col: number): boolean;
}
type QRCodeClass = new (typeNumber: number, errorCorrectLevel: number) => QRCodeInstance;

function loadQRCode(): { QRCode: QRCodeClass; level: { M: number } } | null {
  try {
    return {
      QRCode: require("qrcode-terminal/vendor/QRCode") as QRCodeClass,
      level: require("qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel") as { M: number },
    };
  } catch {
    return null;
  }
}

/** text 只能是英文、數字、符號（網址就是這樣）。回傳一整個 SVG 檔的內容，裝不起來就回 null */
export function qrSvg(text: string): string | null {
  const lib = loadQRCode();
  if (!lib) return null;
  const qr = new lib.QRCode(-1, lib.level.M); // -1 是讓它自己挑夠大的尺寸；M 是壞掉 15% 還掃得出來
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const margin = 4; // QR code 四周要留白，掃描器才找得到邊
  let path = "";
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (qr.isDark(row, col)) path += `M${col + margin} ${row + margin}h1v1h-1z`;
    }
  }
  const size = n + margin * 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
    `<rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`
  );
}
