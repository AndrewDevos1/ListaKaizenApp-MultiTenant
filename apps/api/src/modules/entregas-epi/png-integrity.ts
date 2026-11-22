import { inflateSync } from 'zlib';

const MAGIC = Buffer.from('\x89PNG\r\n\x1a\n', 'binary');
const MAX_INFLATED = 8 * 1024 * 1024; // protege contra decompression bomb
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf: Buffer) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** Integridade real do PNG: magic, CRC de cada chunk, IHDR, IDAT inflável e IEND. Nunca lança. */
export function isIntactPng(bytes: Buffer): boolean {
  try {
    if (bytes.length < 8 + 25 + 12 || !bytes.subarray(0, 8).equals(MAGIC)) return false;
    let pos = 8; let first = true; let ended = false; let width = 0; let height = 0; let depth = 0; let color = 0; let interlace = 0; const idat: Buffer[] = [];
    while (pos + 12 <= bytes.length) {
      const len = bytes.readUInt32BE(pos);
      const end = pos + 12 + len;
      if (end > bytes.length) return false;
      const type = bytes.toString('latin1', pos + 4, pos + 8);
      const data = bytes.subarray(pos + 8, pos + 8 + len);
      if (crc32(bytes.subarray(pos + 4, pos + 8 + len)) !== bytes.readUInt32BE(pos + 8 + len)) return false;
      if (first) { if (type !== 'IHDR' || len !== 13) return false; first = false; width = data.readUInt32BE(0); height = data.readUInt32BE(4); depth = data[8]; color = data[9]; interlace = data[12]; if (!width || !height || !CHANNELS[color] || data[10] !== 0 || data[11] !== 0) return false; }
      else if (type === 'IDAT') idat.push(data);
      else if (type === 'IEND') { ended = true; pos = end; break; }
      pos = end;
    }
    if (!ended || pos !== bytes.length || !idat.length) return false;
    const raw = inflateSync(Buffer.concat(idat), { maxOutputLength: MAX_INFLATED });
    if (interlace === 0) return raw.length === height * (1 + Math.ceil((width * CHANNELS[color] * depth) / 8));
    return raw.length > 0;
  } catch { return false; }
}
