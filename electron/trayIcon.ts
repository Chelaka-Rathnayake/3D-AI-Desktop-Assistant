import zlib from 'node:zlib';

/**
 * Generates a small 32x32 RGBA PNG icon programmatically (zero external image dependencies)
 * representing a glowing dark-indigo & cyan companion badge for the Windows system tray.
 */
export function createTrayIconPngBuffer(): Buffer {
  const width = 32;
  const height = 32;
  const raw = Buffer.alloc((width * 4 + 1) * height);

  const cx = 15.5;
  const cy = 15.5;

  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // PNG filter type 0 (None)

    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);

      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      if (dist <= 14.5) {
        // Outer glowing cyan ring
        if (dist >= 11.5) {
          r = 56;
          g = 217;
          b = 245;
          a = 255;
        } else {
          // Deep futuristic navy background inside badge
          r = 16;
          g = 22;
          b = 42;
          a = 255;

          // Subtle anime-inspired twin glowing eyes inside the emblem
          const leftEye = Math.hypot(x - 11.5, y - 15.5);
          const rightEye = Math.hypot(x - 19.5, y - 15.5);
          if (leftEye <= 2.2 || rightEye <= 2.2) {
            r = 125;
            g = 235;
            b = 255;
            a = 255;
          }

          // Cute subtle smile arc
          const smileDist = Math.abs(Math.hypot(x - 15.5, y - 17.5) - 4.0);
          if (y >= 19 && y <= 22 && x >= 12 && x <= 19 && smileDist <= 0.95) {
            r = 192;
            g = 132;
            b = 252;
            a = 255;
          }
        }
      }

      const px = rowStart + 1 + x * 4;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idat = zlib.deflateSync(raw);

  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function makeChunk(type: string, data: Buffer): Buffer {
  const lengthBuf = Buffer.alloc(4);
  lengthBuf.writeUInt32BE(data.length, 0);

  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lengthBuf, typeBuf, data, crcBuf]);
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}
