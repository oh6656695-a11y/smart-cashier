/* ============================================================
   الباركود: توليد EAN-13 (رسم SVG للطباعة) + قراءة بالكاميرا
   القراءة بتستخدم مكتبة ZXing (نسخة محلية، تعمل أوفلاين).
   ============================================================ */

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

/** رقم التحقق لباركود EAN-13 من أول 12 رقم */
export function ean13CheckDigit(d12) {
  const s = String(d12).replace(/\D/g, '');
  if (s.length !== 12) return null;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(s[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

export function ean13Valid(code) {
  const s = String(code).replace(/\D/g, '');
  if (s.length !== 13) return false;
  return ean13CheckDigit(s.slice(0, 12)) === Number(s[12]);
}

/** يكمّل رقم ناقص لـ 13 خانة برقم التحقق */
export function completeEan13(code) {
  const s = String(code).replace(/\D/g, '');
  if (s.length === 13) return ean13Valid(s) ? s : null;
  if (s.length === 12) return s + ean13CheckDigit(s);
  return null;
}

/** بيرجّع أعمدة الباركود كـ array من {x, w} بوحدات الموديول */
function bars(code) {
  const s = completeEan13(code);
  if (!s) return null;
  const first = Number(s[0]);
  const left = s.slice(1, 7);
  const right = s.slice(7, 13);
  const pattern = '101' +
    left.split('').map((d, i) => (PARITY[first][i] === 'L' ? L : G)[Number(d)]).join('') +
    '01010' +
    right.split('').map(d => R[Number(d)]).join('') +
    '101';
  const out = [];
  let x = 0;
  for (const bit of pattern) {
    if (bit === '1') {
      if (out.length && out[out.length - 1].x + out[out.length - 1].w === x) out[out.length - 1].w++;
      else out.push({ x, w: 1 });
    }
    x++;
  }
  return { columns: out, total: pattern.length, code: s };
}

/** رسم الباركود كـ SVG جاهز للطباعة */
export function ean13Svg(code, opts = {}) {
  const height = opts.height || 56;
  const moduleW = opts.moduleW || 2;
  const quiet = 10;
  const b = bars(code);
  if (!b) return '';
  const width = (b.total + quiet * 2) * moduleW;
  const rects = b.columns.map(c =>
    '<rect x="' + ((c.x + quiet) * moduleW) + '" y="0" width="' + (c.w * moduleW) + '" height="' + height + '"/>'
  ).join('');
  const digits = '<text x="' + (width / 2) + '" y="' + (height + 15) + '" text-anchor="middle" font-family="monospace" font-size="12" fill="#000">' + b.code + '</text>';
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + (height + 22) + '" viewBox="0 0 ' + width + ' ' + (height + 22) + '">' +
    '<rect width="100%" height="100%" fill="#fff"/><g fill="#000">' + rects + '</g>' + digits + '</svg>';
}

/** ماسح الباركود بالكاميرا — ZXing + بديل لو المتصفح مش داعم */
export class BarcodeScanner {
  constructor() {
    this.reader = null;
    this.stream = null;
    this.running = false;
  }

  static supported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.ZXing);
  }

  async start(videoEl, onResult, onError) {
    if (!BarcodeScanner.supported()) {
      onError && onError('المتصفح ده مش بيدعم الكاميرا. اكتب رقم الباركود بإيدك.');
      return false;
    }
    this.reader = new window.ZXing.BrowserMultiFormatReader();
    this.running = true;
    try {
      const devices = await this.reader.listVideoInputDevices();
      const back = devices.find(d => /back|rear|environment|خلف/i.test(d.label)) || devices[devices.length - 1];
      await this.reader.decodeFromVideoDevice(back ? back.deviceId : null, videoEl, (result, err) => {
        if (!this.running) return;
        if (result && result.getText) {
          const text = result.getText();
          if (text) {
            this.stop();
            onResult && onResult(text);
          }
        }
      });
      return true;
    } catch (e) {
      this.stop();
      onError && onError('مش قادر أفتح الكاميرا: ' + (e && e.message ? e.message : e));
      return false;
    }
  }

  stop() {
    this.running = false;
    try { this.reader && this.reader.reset(); } catch (e) { /* تجاهل */ }
    this.reader = null;
  }

  /** قراءة باركود من صورة أو canvas — بتستخدم في الاختبارات وفي رفع صورة */
  static async decodeImage(source) {
    if (!window.ZXing) throw new Error('ZXing غير محمّل');
    const reader = new window.ZXing.BrowserMultiFormatReader();
    const result = await reader.decodeFromImageUrl(source);
    reader.reset();
    return result.getText();
  }
}
