import type { MultipartFile, MultipartValue } from '@fastify/multipart';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { ArtifactStorage } from '../../domain/ports/artifact-storage.js';
import { AdapterValidationError } from '../../application/adapters/adapter-use-cases.js';

export type StagedAdapterUpload = {
  zipBytes: Buffer;
  fields: Record<string, string>;
  stagingPath: string;
};

type MultipartPart = MultipartFile | MultipartValue;

export async function stageAdapterZipUpload(options: {
  parts: AsyncIterable<MultipartPart>;
  storage: ArtifactStorage;
  maxUploadBytes: number;
}): Promise<StagedAdapterUpload> {
  let stagingPath: string | null = null;
  const fields: Record<string, string> = {};

  try {
    for await (const part of options.parts) {
      if (part.type === 'file') {
        if (part.fieldname !== 'file' && part.fieldname !== 'adapter') {
          throw new AdapterValidationError(`Unexpected file field: ${part.fieldname}`);
        }
        if (stagingPath) {
          throw new AdapterValidationError('Only one adapter ZIP can be uploaded');
        }
        stagingPath = await options.storage.createStagingPath('adapter-imports');
        await mkdir(dirname(stagingPath), { recursive: true });
        await pipeline(part.file, createWriteStream(stagingPath));
        if (part.file.truncated) {
          throw new AdapterValidationError(
            `Upload exceeds maximum size of ${options.maxUploadBytes} bytes`,
          );
        }
      } else {
        fields[part.fieldname] = String(part.value);
      }
    }

    if (!stagingPath) {
      throw new AdapterValidationError('Multipart field "file" (adapter ZIP) is required');
    }

    return {
      zipBytes: await readFile(stagingPath),
      fields,
      stagingPath,
    };
  } catch (error) {
    if (stagingPath) {
      await rm(stagingPath, { force: true });
    }
    throw error;
  }
}

export async function cleanupAdapterStaging(path: string): Promise<void> {
  await rm(path, { force: true });
}
