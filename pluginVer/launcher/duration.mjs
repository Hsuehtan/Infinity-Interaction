import fs from 'node:fs';
// ISO BMFF movie timescale, including extended atom sizes and version 1 mvhd.
export function movieDuration(file, size) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const buf = Buffer.alloc(56);
    let pos = 0,
      end = size,
      inside = false;
    for (let i = 0; i < 2048 && pos + 8 <= end; i++) {
      const n = fs.readSync(fd, buf, 0, buf.length, pos);
      if (n < 8) return;
      const type = buf.toString('ascii', 4, 8);
      let len = buf.readUInt32BE(0),
        header = 8;
      if (len === 1) {
        if (n < 16) return;
        len = Number(buf.readBigUInt64BE(8));
        header = 16;
      }
      if (!len) len = end - pos;
      if (len < header || !Number.isSafeInteger(len) || len > end - pos) return;
      if (!inside && type === 'moov') {
        inside = true;
        end = pos + len;
        pos += header;
        continue;
      }
      if (inside && type === 'mvhd') {
        const version = buf[header],
          offset = header + (version === 1 ? 20 : 12);
        if (version > 1 || Math.min(n, len) < offset + (version ? 12 : 8)) return;
        const scale = buf.readUInt32BE(offset),
          units = version ? Number(buf.readBigUInt64BE(offset + 4)) : buf.readUInt32BE(offset + 4);
        if (scale > 0 && units > 0 && units !== 4294967295 && Number.isSafeInteger(units))
          return units / scale;
        return;
      }
      pos += len;
    }
  } finally {
    fs.closeSync(fd);
  }
}
