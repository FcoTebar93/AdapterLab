import type {
  Adapter,
  AdapterExportFormat,
  AdapterExportResult,
  AdapterVersion,
  AdapterVersionLineage,
} from '@adapterlab/contracts';
import { basename, dirname, join } from 'node:path';
import type { AdapterRecord, AdapterVersionRecord } from '../../domain/adapters/adapter-record.js';
import type { AdapterRepository, AdapterVersionView } from '../../domain/ports/adapter-repository.js';
import type { ArtifactStorage } from '../../domain/ports/artifact-storage.js';
import type { ProjectRepository } from '../../domain/ports/project-repository.js';
import { requireProject } from '../../domain/shared/project-guard.js';
import { toIso } from '../../domain/shared/time.js';
import { buildDeterministicZip, contentFingerprintForFiles, sha256Buffer } from '../../domain/adapters/zip.js';

function collectPeftAdapterFiles<T extends { relativePath: string }>(files: T[]): T[] {
  return files.filter((file) => {
    const isBaseWeight = /(^|\/)pytorch_model\.bin$/i.test(file.relativePath);
    return !(isBaseWeight && !/adapter/i.test(file.relativePath));
  });
}

async function writeAdapterLabExportSidecar(
  storage: ArtifactStorage,
  exportRoot: string,
  version: AdapterVersion,
  contentFingerprint: string,
): Promise<void> {
  await storage.writeFile(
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

function buildLineage(
  version: AdapterVersionRecord,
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
  version: AdapterVersionRecord,
  adapter: AdapterRecord,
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

function mapView(view: AdapterVersionView): AdapterVersion {
  return mapVersion(
    view.version,
    view.adapter,
    view.model
      ? { provider: view.model.provider, modelId: view.model.modelId, revision: view.model.revision }
      : null,
    view.run,
  );
}

export class AdapterUseCases {
  constructor(
    private readonly projects: ProjectRepository,
    private readonly adapters: AdapterRepository,
    private readonly storage: ArtifactStorage,
  ) {}

  async listAdapters(projectId: string): Promise<Adapter[]> {
    await requireProject(this.projects, projectId, (message) => new AdapterValidationError(message));

    const adapterRows = await this.adapters.listByProject(projectId);
    const items: Adapter[] = [];
    for (const row of adapterRows) {
      const versions = await this.adapters.listVersionSummaries(row.adapter.id);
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

  async getAdapter(id: string): Promise<Adapter> {
    const row = await this.adapters.findById(id);
    if (!row) {
      throw new AdapterNotFoundError(id);
    }
    const stats = await this.adapters.versionStats(id);
    return {
      id: row.adapter.id,
      projectId: row.adapter.projectId,
      name: row.adapter.name,
      description: row.adapter.description ?? null,
      baseModelId: row.adapter.baseModelId,
      baseModelIdLabel: row.modelId ?? null,
      baseModelRevision: row.revision ?? null,
      versionCount: stats.versionCount,
      latestVersionNumber: stats.latestVersion,
      createdAt: toIso(row.adapter.createdAt),
      updatedAt: toIso(row.adapter.updatedAt),
    };
  }

  async listAdapterVersions(adapterId: string): Promise<AdapterVersion[]> {
    await this.getAdapter(adapterId);
    const rows = await this.adapters.listVersions(adapterId);
    return rows.map(mapView);
  }

  async getAdapterVersion(id: string): Promise<AdapterVersion> {
    const row = await this.adapters.findVersionById(id);
    if (!row || row.version.status === 'DELETED') {
      throw new AdapterVersionNotFoundError(id);
    }
    return mapView(row);
  }

  private async loadExportEntries(version: AdapterVersion) {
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

    for (const file of collectPeftAdapterFiles(version.artifactManifest.files).sort((a, b) =>
      a.relativePath.localeCompare(b.relativePath),
    )) {
      const data = await this.storage.readFile(`${rootKey}/${file.relativePath}`);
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

  async exportAdapterVersion(
    id: string,
    format: AdapterExportFormat,
  ): Promise<{ result: AdapterExportResult; zipBuffer?: Buffer }> {
    const version = await this.getAdapterVersion(id);
    const entries = await this.loadExportEntries(version);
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

    const exportRoot = this.storage.absolutePathFor(
      `exports/adapters/${version.adapterId}/v${version.versionNumber}-${version.id}`,
    );
    await this.storage.removeTree(exportRoot);
    await this.storage.mkdirp(exportRoot);

    for (const entry of entries) {
      const target = join(exportRoot, entry.relativePath);
      await this.storage.mkdirp(dirname(target));
      await this.storage.writeFile(target, entry.data);
    }

    await writeAdapterLabExportSidecar(this.storage, exportRoot, version, fingerprint);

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

  async tombstoneAdapterVersion(id: string): Promise<AdapterVersion> {
    await this.getAdapterVersion(id);
    await this.adapters.markDeleted(id);
    const row = await this.adapters.findVersionById(id);
    if (!row) {
      throw new AdapterVersionNotFoundError(id);
    }
    return mapView(row);
  }

  async verifyFolderChecksums(folderPath: string, version: AdapterVersion): Promise<boolean> {
    for (const file of version.artifactManifest.files) {
      const path = join(folderPath, file.relativePath);
      const { checksum } = await this.storage.checksumLocalFile(path);
      if (checksum !== file.checksumSha256) {
        return false;
      }
    }
    return true;
  }

  async copyAdapterTree(version: AdapterVersion, dest: string): Promise<void> {
    const root = this.storage.absolutePathFor(version.artifactManifest.rootStorageKey);
    await this.storage.copyTree(root, dest);
  }
}
