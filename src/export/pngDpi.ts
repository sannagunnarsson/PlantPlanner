/** Embed the physical resolution (pHYs chunk) into a PNG so it prints at its paper size. Pure. */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Returns a copy of `png` with a pHYs chunk for `dpi` (replacing an existing one). Throws on non-PNG input. */
export function setPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  if (png.length < 33 || SIGNATURE.some((b, i) => png[i] !== b)) throw new Error('Not a PNG');
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const ppm = Math.round(dpi / 0.0254);
  const body = new Uint8Array(13); // 'pHYs' + 4 + 4 + 1
  body.set([0x70, 0x48, 0x59, 0x73]);
  const bv = new DataView(body.buffer);
  bv.setUint32(4, ppm);
  bv.setUint32(8, ppm);
  body[12] = 1; // unit: metre
  const chunk = new Uint8Array(4 + body.length + 4);
  new DataView(chunk.buffer).setUint32(0, 9);
  chunk.set(body, 4);
  new DataView(chunk.buffer).setUint32(4 + body.length, crc32(body));

  // Copy all chunks except an existing pHYs; insert ours right after IHDR (first chunk).
  const parts: Uint8Array[] = [png.subarray(0, 8)];
  let pos = 8;
  let inserted = false;
  while (pos + 12 <= png.length) {
    const len = view.getUint32(pos);
    const type = String.fromCharCode(png[pos + 4]!, png[pos + 5]!, png[pos + 6]!, png[pos + 7]!);
    const end = pos + 12 + len;
    if (end > png.length) throw new Error('Truncated PNG');
    if (type !== 'pHYs') parts.push(png.subarray(pos, end));
    if (type === 'IHDR' && !inserted) { parts.push(chunk); inserted = true; }
    pos = end;
  }
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
