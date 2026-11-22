import { deflateSync } from 'zlib';

// Fixtures de teste: PNG 1x1 válido e variantes corrompidas com magic/CRC corretos.
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf: Buffer) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
export const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
};
const MAGIC = Buffer.from('\x89PNG\r\n\x1a\n', 'binary');
const ihdr = (() => { const b = Buffer.alloc(13); b.writeUInt32BE(1, 0); b.writeUInt32BE(1, 4); b[8] = 8; b[9] = 0; return b; })();
export const buildPng = (idat: Buffer) => Buffer.concat([MAGIC, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
export const toDataUrl = (png: Buffer) => `data:image/png;base64,${png.toString('base64')}`;

export const validPngDataUrl = toDataUrl(buildPng(deflateSync(Buffer.from([0, 0x80]))));
// magic, CRC e base64 válidos; fluxo deflate inválido (causa original do crash em png-js)
export const badDeflatePngDataUrl = toDataUrl(buildPng(Buffer.from('78da0102030405060708', 'hex')));
// CRC do chunk IDAT adulterado
export const badCrcPngDataUrl = (() => { const p = buildPng(deflateSync(Buffer.from([0, 0x80]))); p[p.length - 17] ^= 0xff; return toDataUrl(p); })();
