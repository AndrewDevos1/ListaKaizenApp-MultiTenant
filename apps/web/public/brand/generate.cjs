// Run from repository root: node apps/web/public/brand/generate.cjs
const sharp = require('sharp');
const fs = require('node:fs');
const path = require('node:path');
const dir = __dirname;
const web = path.resolve(dir, '../..');
const symbol = fs.readFileSync(path.join(dir, 'k-azul.svg'));
const blank = (size, color) => sharp({ create: { width: size, height: size, channels: 4, background: color } });
const logo = async (size) => sharp(symbol).resize(size, size).png().toBuffer();
async function run() {
  for (const size of [32, 180, 192, 512]) {
    const inset = Math.round(size * .10);
    const image = await logo(size - inset * 2);
    const output = await blank(size, '#00000000').composite([{ input: image, left: inset, top: inset }]).png().toBuffer();
    const target = size === 32 ? path.join(web, 'src/app/icon.png') : size === 180 ? path.join(web, 'src/app/apple-icon.png') : path.join(web, `public/icons/icon-${size}.png`);
    fs.writeFileSync(target, output);
  }
  const favicon = await logo(32);
  fs.writeFileSync(path.join(web, 'src/app/favicon.ico'), sharpIco(await sharp(favicon).resize(16).png().toBuffer(), favicon));
  for (const size of [192, 512]) {
    // Maskable content fits the central safe circle (diameter 0.8 of canvas).
    const image = await logo(Math.round(size * .56));
    const left = Math.floor((size - Math.round(size * .56)) / 2);
    fs.writeFileSync(path.join(web, `public/icons/maskable-${size}.png`), await blank(size, '#1a1f24').composite([{ input: image, left, top: left }]).png().toBuffer());
  }
  const mono = Buffer.from(symbol.toString().replace(/<defs>.*?<\/defs>/s, '').replace('fill="url(#blue)"', 'fill="#ffffff"'));
  const image = await sharp(mono).resize(72, 72).png().toBuffer();
  fs.writeFileSync(path.join(web, 'public/icons/badge-96.png'), await blank(96, '#00000000').composite([{ input: image, left: 12, top: 12 }]).png().toBuffer());
}
function sharpIco(...images) {
  const head = Buffer.alloc(6 + images.length * 16);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach((img, i) => {
    const pos = 6 + i * 16; head[pos] = i ? 32 : 16; head[pos + 1] = head[pos];
    head.writeUInt16LE(1, pos + 4); head.writeUInt16LE(32, pos + 6);
    head.writeUInt32LE(img.length, pos + 8); head.writeUInt32LE(offset, pos + 12); offset += img.length;
  });
  return Buffer.concat([head, ...images]);
}
run().catch(e => { console.error(e); process.exitCode = 1; });
