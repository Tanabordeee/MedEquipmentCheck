/** เตรียมรูปลายเซ็นในเบราว์เซอร์: ย่อ ลบพื้นกระดาษ ตัดขอบว่าง และทำรูปแนวตั้ง */

const MAX_SOURCE = 1400;
const MAX_WIDTH = 600;
const MAX_HEIGHT = 300;
const VISIBLE_ALPHA = 24;

const canvas = (width: number, height: number) =>
  Object.assign(document.createElement('canvas'), { width, height });

const context = (c: HTMLCanvasElement) => {
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('เบราว์เซอร์นี้ประมวลผลรูปไม่ได้');
  return ctx;
};

export type ProcessedSignature = { image: string; imageVertical: string };

/**
 * @param removeBackground ทำให้พื้นกระดาษโปร่งใส
 * @param strength 0-1 ยิ่งมากยิ่งลบพื้นเยอะ (ใช้กับรูปถ่ายที่กระดาษออกเทา)
 */
export async function processSignature(
  file: File,
  { removeBackground, strength }: { removeBackground: boolean; strength: number },
): Promise<ProcessedSignature> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('เปิดไฟล์รูปนี้ไม่ได้ ลองใช้ไฟล์ PNG หรือ JPG');
  }

  const shrink = Math.min(1, MAX_SOURCE / Math.max(bitmap.width, bitmap.height));
  const source = canvas(
    Math.max(1, Math.round(bitmap.width * shrink)),
    Math.max(1, Math.round(bitmap.height * shrink)),
  );
  const ctx = context(source);
  ctx.drawImage(bitmap, 0, 0, source.width, source.height);
  bitmap.close();

  const data = ctx.getImageData(0, 0, source.width, source.height);
  const pixels = data.data;
  const light = (i: number) => 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];

  if (removeBackground) {
    // ประมาณความสว่างของกระดาษจากเปอร์เซ็นไทล์ที่ 80 ของพิกเซลทึบ
    const histogram = new Uint32Array(256);
    let opaque = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 200) continue;
      histogram[Math.round(light(i))]++;
      opaque++;
    }
    let paper = 255;
    for (let level = 0, seen = 0; level < 256; level++) {
      seen += histogram[level];
      if (seen >= opaque * 0.8) {
        paper = level;
        break;
      }
    }
    const cutoff = paper * (1 - 0.04 - strength * 0.4);
    const soft = 40;
    for (let i = 0; i < pixels.length; i += 4) {
      const keep = Math.min(1, Math.max(0, (cutoff - light(i)) / soft));
      pixels[i + 3] = Math.round(pixels[i + 3] * keep);
    }
    ctx.putImageData(data, 0, 0);
  }

  let left = source.width;
  let top = source.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < source.height; y++) {
    for (let x = 0; x < source.width; x++) {
      if (pixels[(y * source.width + x) * 4 + 3] <= VISIBLE_ALPHA) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) throw new Error('ไม่พบลายเส้นในรูป ลองลดความแรงของการลบพื้นหลัง');

  const pad = 4;
  left = Math.max(0, left - pad);
  top = Math.max(0, top - pad);
  const width = Math.min(source.width, right + pad + 1) - left;
  const height = Math.min(source.height, bottom + pad + 1) - top;
  const scale = Math.min(1, MAX_WIDTH / width, MAX_HEIGHT / height);

  const flat = canvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  context(flat).drawImage(source, left, top, width, height, 0, 0, flat.width, flat.height);

  // หมุนทวนเข็ม 90° (อ่านจากล่างขึ้นบน)
  const upright = canvas(flat.height, flat.width);
  const rotate = context(upright);
  rotate.translate(0, upright.height);
  rotate.rotate(-Math.PI / 2);
  rotate.drawImage(flat, 0, 0);

  return { image: flat.toDataURL('image/png'), imageVertical: upright.toDataURL('image/png') };
}
