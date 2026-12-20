import type { MultipartFile, MultipartValue } from '@fastify/multipart';
import { createWriteStream } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { ArtifactStorage } from '../../domain/ports/artifact-storage.js';
import { DatasetValidationError } from '../../application/datasets/dataset-use-cases.js';

export type StagedDatasetUpload = {
  trainPath: string;
  trainFilename: string;
  validationPath: string | null;
  validationFilename: string | null;
  fields: Record<string, string>;
  stagingPaths: string[];
};

type MultipartPart = MultipartFile | MultipartValue;

export async function stageDatasetUpload(options: {
  parts: AsyncIterable<MultipartPart>;
  storage: ArtifactStorage;
  maxUploadBytes: number;
}): Promise<StagedDatasetUpload> {
  const stagingPaths: string[] = [];
  let trainPath: string | null = null;
  let trainFilename = 'train.jsonl';
  let validationPath: string | null = null;
  let validationFilename: string | null = null;
  const fields: Record<string, string> = {};

  try {
    for await (const part of options.parts) {
      if (part.type === 'file') {
        const dest = await options.storage.createStagingPath('uploads');
        stagingPaths.push(dest);
        await mkdir(dirname(dest), { recursive: true });
        await pipeline(part.file, createWriteStream(dest));
        if (part.file.truncated) {
          throw new DatasetValidationError(
            `Upload exceeds maximum size of ${options.maxUploadBytes} bytes`,
          );
        }
        if (part.fieldname === 'file' || part.fieldname === 'train') {
          trainPath = dest;
          trainFilename = part.filename || trainFilename;
        } else if (part.fieldname === 'validationFile' || part.fieldname === 'validation') {
          validationPath = dest;
          validationFilename = part.filename || 'validation.jsonl';
        } else {
          throw new DatasetValidationError(`Unexpected file field: ${part.fieldname}`);
        }
      } else {
        fields[part.fieldname] = String(part.value);
      }
    }

    if (!trainPath) {
      throw new DatasetValidationError('Multipart field "file" (train JSONL) is required');
    }

    return {
      trainPath,
      trainFilename,
      validationPath,
      validationFilename,
      fields,
      stagingPaths,
    };
  } catch (error) {
    await cleanupStagingPaths(stagingPaths);
    throw error;
  }
}

export async function cleanupStagingPaths(stagingPaths: string[]): Promise<void> {
  await Promise.all(stagingPaths.map((path) => rm(path, { force: true })));
}
