import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';

export type ZipEntry = {
  relativePath: string;
  data: Buffer;
};

const ZIP_DEFLATE_METHOD = 8;
const ZIP_DOS_TIME_MIDNIGHT = 0;
const ZIP_DOS_DATE_1980_01_01 = 0x21;

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j += 1) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function u16(value: number): Buffer {
  const buf = Buffer.alloc(2);
  buf.writeUInt16LE(value, 0);
  return buf;
}

function u32(value: number): Buffer {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE(value >>> 0, 0);
  return buf;
}

/**
 * Deterministic ZIP (deflate, fixed DOS time/date = 1980-01-01 00:00, sorted paths).
 * Re-exporting identical entry bytes yields an identical archive checksum.
 */
export function buildDeterministicZip(entries: ZipEntry[]): Buffer {
  const sorted = [...entries].sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of sorted) {
    const name = Buffer.from(entry.relativePath.replaceAll('\\', '/'), 'utf8');
    const uncompressed = entry.data;
    const compressed = deflateRawSync(uncompressed, { level: 9 });
    const checksum = crc32(uncompressed);
    const flags = 0;
    const method = ZIP_DEFLATE_METHOD;
    const modTime = ZIP_DOS_TIME_MIDNIGHT;
    const modDate = ZIP_DOS_DATE_1980_01_01;

    const localHeader = Buffer.concat([
      u32(0x04034b50),
      u16(20),
      u16(flags),
      u16(method),
      u16(modTime),
      u16(modDate),
      u32(checksum),
      u32(compressed.length),
      u32(uncompressed.length),
      u16(name.length),
      u16(0),
      name,
    ]);

    const localOffset = offset;
    localParts.push(localHeader, compressed);
    offset += localHeader.length + compressed.length;

    const centralHeader = Buffer.concat([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(flags),
      u16(method),
      u16(modTime),
      u16(modDate),
      u32(checksum),
      u32(compressed.length),
      u32(uncompressed.length),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(localOffset),
      name,
    ]);
    centralParts.push(centralHeader);
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(sorted.length),
    u16(sorted.length),
    u32(centralDirectory.length),
    u32(offset),
    u16(0),
  ]);

  return Buffer.concat([...localParts, centralDirectory, end]);
}

export function sha256Buffer(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex');
}

export function contentFingerprintForFiles(
  files: Array<{ relativePath: string; checksumSha256: string; sizeBytes: number }>,
): string {
  const canonical = [...files]
    .sort((a, b) => a.relativePath.localeCompare(b.relativePath))
    .map((file) => `${file.relativePath}:${file.checksumSha256}:${file.sizeBytes}`)
    .join('\n');
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
