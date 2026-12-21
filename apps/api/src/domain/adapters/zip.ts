import { createHash } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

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

const ZIP_STORE_METHOD = 0;
const ZIP_LOCAL_SIG = 0x04034b50;
const ZIP_CENTRAL_SIG = 0x02014b50;
const ZIP_EOCD_SIG = 0x06054b50;

function findEocdOffset(zip: Buffer): number {
  const min = Math.max(0, zip.length - 22 - 0xffff);
  for (let offset = zip.length - 22; offset >= min; offset -= 1) {
    if (zip.readUInt32LE(offset) === ZIP_EOCD_SIG) {
      return offset;
    }
  }
  throw new Error('ZIP end-of-central-directory record not found');
}

function assertSafeZipPath(relativePath: string): string {
  const normalized = relativePath.replaceAll('\\', '/').replace(/^\/+/, '');
  if (!normalized || normalized.endsWith('/')) {
    throw new Error(`ZIP entry is not a file: ${relativePath}`);
  }
  if (normalized.includes('\0') || normalized.split('/').some((part) => part === '..' || part === '')) {
    throw new Error(`Unsafe ZIP path: ${relativePath}`);
  }
  if (/^[a-zA-Z]:/.test(normalized)) {
    throw new Error(`Unsafe ZIP path: ${relativePath}`);
  }
  return normalized;
}

/**
 * Extract a ZIP created by AdapterLab or a standard PEFT export.
 * Supports stored (0) and deflate (8) entries. Rejects encryption, ZIP64 and path traversal.
 */
export function extractZipEntries(
  zip: Buffer,
  options: { maxUncompressedBytes?: number; maxEntries?: number } = {},
): ZipEntry[] {
  if (zip.length < 22) {
    throw new Error('ZIP archive is too small');
  }
  const maxUncompressedBytes = options.maxUncompressedBytes ?? 100 * 1024 * 1024;
  const maxEntries = options.maxEntries ?? 256;
  const eocd = findEocdOffset(zip);
  const entryCount = zip.readUInt16LE(eocd + 10);
  const centralSize = zip.readUInt32LE(eocd + 12);
  const centralOffset = zip.readUInt32LE(eocd + 16);
  if (entryCount === 0xffff || centralOffset === 0xffffffff) {
    throw new Error('ZIP64 archives are not supported');
  }
  if (entryCount > maxEntries) {
    throw new Error(`ZIP has too many entries (${entryCount} > ${maxEntries})`);
  }
  if (centralOffset + centralSize > zip.length) {
    throw new Error('ZIP central directory is truncated');
  }

  const entries: ZipEntry[] = [];
  let cursor = centralOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < entryCount; i += 1) {
    if (cursor + 46 > zip.length || zip.readUInt32LE(cursor) !== ZIP_CENTRAL_SIG) {
      throw new Error('ZIP central directory entry is invalid');
    }
    const flags = zip.readUInt16LE(cursor + 8);
    const method = zip.readUInt16LE(cursor + 10);
    const compressedSize = zip.readUInt32LE(cursor + 20);
    const uncompressedSize = zip.readUInt32LE(cursor + 24);
    const nameLen = zip.readUInt16LE(cursor + 28);
    const extraLen = zip.readUInt16LE(cursor + 30);
    const commentLen = zip.readUInt16LE(cursor + 32);
    const localOffset = zip.readUInt32LE(cursor + 42);
    const name = zip.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) {
      continue;
    }
    if (flags & 0x1) {
      throw new Error('Encrypted ZIP entries are not supported');
    }
    const relativePath = assertSafeZipPath(name);
    if (localOffset + 30 > zip.length || zip.readUInt32LE(localOffset) !== ZIP_LOCAL_SIG) {
      throw new Error(`ZIP local header missing for ${relativePath}`);
    }
    const localNameLen = zip.readUInt16LE(localOffset + 26);
    const localExtraLen = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zip.length) {
      throw new Error(`ZIP entry data truncated for ${relativePath}`);
    }
    const compressed = zip.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (method === ZIP_STORE_METHOD) {
      data = Buffer.from(compressed);
    } else if (method === ZIP_DEFLATE_METHOD) {
      data = inflateRawSync(compressed);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${relativePath}`);
    }
    if (data.length !== uncompressedSize) {
      throw new Error(`ZIP uncompressed size mismatch for ${relativePath}`);
    }
    totalUncompressed += data.length;
    if (totalUncompressed > maxUncompressedBytes) {
      throw new Error(`ZIP uncompressed size exceeds ${maxUncompressedBytes} bytes`);
    }
    entries.push({ relativePath, data });
  }

  return stripSingleWrapperDirectory(entries);
}

function stripSingleWrapperDirectory(entries: ZipEntry[]): ZipEntry[] {
  if (entries.some((entry) => entry.relativePath === 'adapter_config.json')) {
    return entries;
  }
  const config = entries.find((entry) => entry.relativePath.endsWith('/adapter_config.json'));
  if (!config) {
    return entries;
  }
  const prefix = config.relativePath.slice(0, -'adapter_config.json'.length);
  if (!entries.every((entry) => entry.relativePath.startsWith(prefix))) {
    return entries;
  }
  return entries.map((entry) => ({
    relativePath: entry.relativePath.slice(prefix.length),
    data: entry.data,
  }));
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
