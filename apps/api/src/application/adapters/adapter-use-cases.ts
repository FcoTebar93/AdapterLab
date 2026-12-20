import type {
  Adapter,
  AdapterExportFormat,
  AdapterExportResult,
  AdapterVersion,
  AdapterVersionLineage,
} from '@adapterlab/contracts';
import { and, desc, eq, max, ne, sql } from 'drizzle-orm';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { AppDatabase } from '../../db/client.js';
import {
  adapterVersions,
  adapters,
  baseModels,
  projects,
  trainingRuns,
  type AdapterRow,
  type AdapterVersionRow,
} from '../../db/schema/index.js';
import { sha256File } from '../../adapters/storage/local-filesystem-artifact-storage.js';
import type { ArtifactStorage } from '../../domain/ports/artifact-storage.js';
import { buildDeterministicZip, contentFingerprintForFiles, sha256Buffer } from '../../modules/adapters/zip.js';

function toIso(value: Date): string {
  return value.toISOString();
}

function isPeftAdapterFile(relativePath: string): boolean {
  const isBaseWeight = /(^|\/)pytorch_model\.bin$/i.test(relativePath);
  return !(isBaseWeight && !/adapter/i.test(relativePath));
}

async function writeAdapterLabExportSidecar(
  exportRoot: string,
  version: AdapterVersion,
  contentFingerprint: string,
): Promise<void> {
  await writeFile(
    join(exportRoot, 'adapterlab_export.json'),
    `${JSON.stringify(
      {
        schemaVersion: 1,
        adapterVersionId: version.id,
        adapterId: version.adapterId,
        adapterName: version.adapterName,
        versionNumber: version.versionNumber,
        contentFingerprint,
        lineage: version.lineage,
        exportedAt: new Date().toISOString(),
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
}

export class AdapterNotFoundError extends Error {
  constructor(id: string) {
    super(`Adapter not found: ${id}`);
    this.name = 'AdapterNotFoundError';
  }
}

export class AdapterVersionNotFoundError extends Error {
  constructor(id: string) {
    super(`Adapter version not found: ${id}`);
    this.name = 'AdapterVersionNotFoundError';
  }
}

export class AdapterValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdapterValidationError';
  }
}

async function requireProject(db: AppDatabase, projectId: string): Promise<void> {
  const [row] = await db.select({ id: projects.id }).from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!row) {
    throw new AdapterValidationError(`Project not found: ${projectId}`);
  }
}

function buildLineage(
  version: AdapterVersionRow,
  model: { provider: string; modelId: string; revision: string } | null,
  run: { id: string; name: string } | null,
): AdapterVersionLineage {
  const manifest = version.trainingManifestJson;
  return {
    trainingRunId: version.trainingRunId ?? manifest.trainingRunId ?? null,
    trainingRunName: run?.name ?? null,
    datasetVersionId: manifest.datasetVersionId ?? null,
    datasetFingerprint: manifest.datasetFingerprint ?? null,
    baseModelId: version.baseModelId,
    baseModelProvider: model?.provider ?? null,
    baseModelIdLabel: model?.modelId ?? null,
    baseModelRevision: model?.revision ?? manifest.baseModelRevision,
    seed: typeof manifest.seed === 'number' ? manifest.seed : null,
    quantizationMode: manifest.resolvedConfig?.quantizationMode ?? null,
    preset: manifest.resolvedConfig?.preset ?? null,
  };
}

function mapVersion(
  version: AdapterVersionRow,
  adapter: AdapterRow,
  model: { provider: string; modelId: string; revision: string } | null,
  run: { id: string; name: string } | null,
): AdapterVersion {
  const fingerprint = contentFingerprintForFiles(version.artifactManifestJson.files);
  return {
    id: version.id,
    adapterId: version.adapterId,
    adapterName: adapter.name,
    projectId: adapter.projectId,
    versionNumber: version.versionNumber,
    trainingRunId: version.trainingRunId ?? null,
    baseModelId: version.baseModelId,
    peftType: 'LORA',
    status: version.status as AdapterVersion['status'],
    totalBytes: version.totalBytes,
    adapterConfig: version.adapterConfigJson,
    trainingManifest: version.trainingManifestJson,
    artifactManifest: version.artifactManifestJson,
    lineage: buildLineage(version, model, run),
    contentFingerprint: fingerprint,
    createdAt: toIso(version.createdAt),
  };
}

export async function listAdapters(db: AppDatabase, projectId: string): Promise<Adapter[]> {
  await requireProject(db, projectId);

  const adapterRows = await db
    .select({
      adapter: adapters,
      modelId: baseModels.modelId,
      revision: baseModels.revision,
    })
    .from(adapters)
    .leftJoin(baseModels, eq(baseModels.id, adapters.baseModelId))
    .where(eq(adapters.projectId, projectId))
    .orderBy(desc(adapters.updatedAt));

  const items: Adapter[] = [];
  for (const row of adapterRows) {
    const versions = await db
      .select({
        versionNumber: adapterVersions.versionNumber,
        status: adapterVersions.status,
      })
      .from(adapterVersions)
      .where(eq(adapterVersions.adapterId, row.adapter.id));
    const active = versions.filter((item) => item.status !== 'DELETED');
    const latest = active.reduce<number | null>(
      (maxVersion, item) =>
        maxVersion === null || item.versionNumber > maxVersion ? item.versionNumber : maxVersion,
      null,
    );
    items.push({
      id: row.adapter.id,
      projectId: row.adapter.projectId,
      name: row.adapter.name,
      description: row.adapter.description ?? null,
      baseModelId: row.adapter.baseModelId,
      baseModelIdLabel: row.modelId ?? null,
      baseModelRevision: row.revision ?? null,
      versionCount: active.length,
      latestVersionNumber: latest,
      createdAt: toIso(row.adapter.createdAt),
      updatedAt: toIso(row.adapter.updatedAt),
    });
  }
  return items;
}

export async function getAdapter(db: AppDatabase, id: string): Promise<Adapter> {
  const [row] = await db
    .select({
      adapter: adapters,
      modelId: baseModels.modelId,
      revision: baseModels.revision,
    })
    .from(adapters)
    .leftJoin(baseModels, eq(baseModels.id, adapters.baseModelId))
    .where(eq(adapters.id, id))
    .limit(1);
  if (!row) {
    throw new AdapterNotFoundError(id);
  }

  const [agg] = await db
    .select({
      versionCount: sql<number>`coalesce(count(*) filter (where ${adapterVersions.status} <> 'DELETED'), 0)`.mapWith(
        Number,
      ),
      latestVersion: max(adapterVersions.versionNumber),
    })
    .from(adapterVersions)
    .where(eq(adapterVersions.adapterId, id));

  return {
    id: row.adapter.id,
    projectId: row.adapter.projectId,
    name: row.adapter.name,
    description: row.adapter.description ?? null,
    baseModelId: row.adapter.baseModelId,
    baseModelIdLabel: row.modelId ?? null,
    baseModelRevision: row.revision ?? null,
    versionCount: Number(agg?.versionCount ?? 0),
    latestVersionNumber: agg?.latestVersion ? Number(agg.latestVersion) : null,
    createdAt: toIso(row.adapter.createdAt),
    updatedAt: toIso(row.adapter.updatedAt),
  };
}

export async function listAdapterVersions(db: AppDatabase, adapterId: string): Promise<AdapterVersion[]> {
  await getAdapter(db, adapterId);
  const rows = await db
    .select({
      version: adapterVersions,
      adapter: adapters,
      model: baseModels,
      run: trainingRuns,
    })
    .from(adapterVersions)
    .innerJoin(adapters, eq(adapters.id, adapterVersions.adapterId))
    .leftJoin(baseModels, eq(baseModels.id, adapterVersions.baseModelId))
    .leftJoin(trainingRuns, eq(trainingRuns.id, adapterVersions.trainingRunId))
    .where(and(eq(adapterVersions.adapterId, adapterId), ne(adapterVersions.status, 'DELETED')))
    .orderBy(desc(adapterVersions.versionNumber));

  return rows.map((row) =>
    mapVersion(
      row.version,
      row.adapter,
      row.model
        ? { provider: row.model.provider, modelId: row.model.modelId, revision: row.model.revision }
        : null,
      row.run ? { id: row.run.id, name: row.run.name } : null,
    ),
  );
}

export async function getAdapterVersion(db: AppDatabase, id: string): Promise<AdapterVersion> {
  const [row] = await db
    .select({
      version: adapterVersions,
      adapter: adapters,
      model: baseModels,
      run: trainingRuns,
    })
    .from(adapterVersions)
    .innerJoin(adapters, eq(adapters.id, adapterVersions.adapterId))
    .leftJoin(baseModels, eq(baseModels.id, adapterVersions.baseModelId))
    .leftJoin(trainingRuns, eq(trainingRuns.id, adapterVersions.trainingRunId))
    .where(eq(adapterVersions.id, id))
    .limit(1);

  if (!row || row.version.status === 'DELETED') {
    throw new AdapterVersionNotFoundError(id);
  }

  return mapVersion(
    row.version,
    row.adapter,
    row.model
      ? { provider: row.model.provider, modelId: row.model.modelId, revision: row.model.revision }
      : null,
    row.run ? { id: row.run.id, name: row.run.name } : null,
  );
}

async function loadExportEntries(
  storage: ArtifactStorage,
  version: AdapterVersion,
): Promise<Array<{ relativePath: string; data: Buffer; checksumSha256: string; sizeBytes: number }>> {
  if (version.status !== 'READY') {
    throw new AdapterValidationError(`Only READY adapter versions can be exported (status=${version.status})`);
  }

  const rootKey = version.artifactManifest.rootStorageKey;
  const entries: Array<{
    relativePath: string;
    data: Buffer;
    checksumSha256: string;
    sizeBytes: number;
  }> = [];

  for (const file of [...version.artifactManifest.files].sort((a, b) =>
    a.relativePath.localeCompare(b.relativePath),
  )) {
    if (!isPeftAdapterFile(file.relativePath)) {
      continue;
    }
    const absolute = storage.absolutePathFor(`${rootKey}/${file.relativePath}`);
    const data = await readFile(absolute);
    const digest = sha256Buffer(data);
    if (digest !== file.checksumSha256) {
      throw new AdapterValidationError(
        `Checksum mismatch for ${file.relativePath}: expected ${file.checksumSha256}, got ${digest}`,
      );
    }
    entries.push({
      relativePath: file.relativePath,
      data,
      checksumSha256: digest,
      sizeBytes: data.length,
    });
  }

  if (entries.length === 0) {
    throw new AdapterValidationError('Adapter version has no exportable artifact files');
  }

  return entries;
}

export async function exportAdapterVersion(
  db: AppDatabase,
  dataDir: string,
  storage: ArtifactStorage,
  id: string,
  format: AdapterExportFormat,
): Promise<{ result: AdapterExportResult; zipBuffer?: Buffer }> {
  const version = await getAdapterVersion(db, id);
  const entries = await loadExportEntries(storage, version);
  const fingerprint = contentFingerprintForFiles(
    entries.map((entry) => ({
      relativePath: entry.relativePath,
      checksumSha256: entry.checksumSha256,
      sizeBytes: entry.sizeBytes,
    })),
  );

  if (format === 'ZIP') {
    const zipBuffer = buildDeterministicZip(
      entries.map((entry) => ({ relativePath: entry.relativePath, data: entry.data })),
    );
    const checksumSha256 = sha256Buffer(zipBuffer);
    const filename = `${version.adapterName}-v${version.versionNumber}.zip`.replaceAll(/[^\w.-]+/g, '_');
    return {
      result: {
        adapterVersionId: version.id,
        format: 'ZIP',
        filename,
        contentType: 'application/zip',
        sizeBytes: zipBuffer.length,
        checksumSha256,
        localPath: null,
        fileCount: entries.length,
        contentFingerprint: fingerprint,
      },
      zipBuffer,
    };
  }

  const exportRoot = join(
    dataDir,
    'exports',
    'adapters',
    version.adapterId,
    `v${version.versionNumber}-${version.id}`,
  );
  await rm(exportRoot, { recursive: true, force: true });
  await mkdir(exportRoot, { recursive: true });

  for (const entry of entries) {
    const target = join(exportRoot, entry.relativePath);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, entry.data);
  }

  await writeAdapterLabExportSidecar(exportRoot, version, fingerprint);

  const totalBytes = entries.reduce((sum, entry) => sum + entry.sizeBytes, 0);
  return {
    result: {
      adapterVersionId: version.id,
      format: 'FOLDER',
      filename: basename(exportRoot),
      contentType: 'inode/directory',
      sizeBytes: totalBytes,
      checksumSha256: fingerprint,
      localPath: exportRoot,
      fileCount: entries.length,
      contentFingerprint: fingerprint,
    },
  };
}

export async function tombstoneAdapterVersion(db: AppDatabase, id: string): Promise<AdapterVersion> {
  await getAdapterVersion(db, id);
  await db
    .update(adapterVersions)
    .set({ status: 'DELETED' })
    .where(eq(adapterVersions.id, id));
  const [row] = await db
    .select({
      version: adapterVersions,
      adapter: adapters,
      model: baseModels,
      run: trainingRuns,
    })
    .from(adapterVersions)
    .innerJoin(adapters, eq(adapters.id, adapterVersions.adapterId))
    .leftJoin(baseModels, eq(baseModels.id, adapterVersions.baseModelId))
    .leftJoin(trainingRuns, eq(trainingRuns.id, adapterVersions.trainingRunId))
    .where(eq(adapterVersions.id, id))
    .limit(1);
  if (!row) {
    throw new AdapterVersionNotFoundError(id);
  }
  return mapVersion(
    row.version,
    row.adapter,
    row.model
      ? { provider: row.model.provider, modelId: row.model.modelId, revision: row.model.revision }
      : null,
    row.run ? { id: row.run.id, name: row.run.name } : null,
  );
}

/** Test helper: verify folder export round-trip checksums. */
export async function verifyFolderChecksums(folderPath: string, version: AdapterVersion): Promise<boolean> {
  for (const file of version.artifactManifest.files) {
    const path = join(folderPath, file.relativePath);
    const { checksum } = await sha256File(path);
    if (checksum !== file.checksumSha256) {
      return false;
    }
  }
  return true;
}

export async function copyAdapterTree(
  storage: ArtifactStorage,
  version: AdapterVersion,
  dest: string,
): Promise<void> {
  const root = storage.absolutePathFor(version.artifactManifest.rootStorageKey);
  await cp(root, dest, { recursive: true });
}
