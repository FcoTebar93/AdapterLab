import type {
  Adapter,
  AdapterExportFormat,
  AdapterExportResult,
  AdapterVersion,
  AdapterVersionLineage,
} from '@adapterlab/contracts';
import { randomUUID } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import type { AdapterRecord, AdapterVersionRecord } from '../../domain/adapters/adapter-record.js';
import type { AdapterRepository, AdapterVersionView } from '../../domain/ports/adapter-repository.js';
import type { ArtifactStorage } from '../../domain/ports/artifact-storage.js';
import type { BaseModelRepository } from '../../domain/ports/base-model-repository.js';
import type { Clock } from '../../domain/ports/clock.js';
import type { DeploymentRepository } from '../../domain/ports/deployment-repository.js';
import type { ProjectRepository } from '../../domain/ports/project-repository.js';
import type { UnitOfWork } from '../../domain/ports/unit-of-work.js';
import { requireProject } from '../../domain/shared/project-guard.js';
import { toIso } from '../../domain/shared/time.js';
import { validatePeftImportFiles } from '../../domain/adapters/peft-import.js';
import {
  buildDeterministicZip,
  contentFingerprintForFiles,
  extractZipEntries,
  sha256Buffer,
} from '../../domain/adapters/zip.js';

const ACTIVE_DEPLOYMENT_STATUSES = new Set(['QUEUED', 'STARTING', 'RUNNING', 'UNHEALTHY', 'STOPPING']);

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

function isUniqueViolation(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: string }).code === '23505',
  );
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
    preset: manifest.resolvedConfig?.preset ?? (manifest.imported ? 'IMPORTED' : null),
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
    private readonly models: BaseModelRepository,
    private readonly deployments: DeploymentRepository,
    private readonly unitOfWork: UnitOfWork,
    private readonly clock: Clock,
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
    const current = await this.adapters.findVersionById(id);
    if (!current || current.version.status === 'DELETED') {
      throw new AdapterVersionNotFoundError(id);
    }

    const projectDeployments = await this.deployments.listByProject(current.adapter.projectId);
    const blocking = projectDeployments.find(
      (item) => item.adapterVersionId === id && ACTIVE_DEPLOYMENT_STATUSES.has(item.status),
    );
    if (blocking) {
      throw new AdapterValidationError(
        `Adapter version is used by active deployment ${blocking.id} (${blocking.status}). Stop it before archiving.`,
      );
    }

    const ownedArtifacts = await this.unitOfWork.ports.artifacts.listByOwner('ADAPTER_VERSION', id);
    for (const artifact of ownedArtifacts) {
      await this.storage.delete(artifact.storageKey);
    }
    if (ownedArtifacts.length > 0) {
      await this.unitOfWork.ports.artifacts.deleteByOwner('ADAPTER_VERSION', id);
    }

    const rootKey = current.version.artifactManifestJson.rootStorageKey;
    if (rootKey) {
      const adapterRoot = this.storage.absolutePathFor(rootKey);
      await this.storage.removeTree(adapterRoot);
      await this.storage.removeTree(dirname(adapterRoot));
    }

    await this.adapters.markDeleted(id);
    const row = await this.adapters.findVersionById(id);
    if (!row) {
      throw new AdapterVersionNotFoundError(id);
    }
    return mapView(row);
  }

  async importAdapterVersion(
    projectId: string,
    input: {
      adapterName: string;
      baseModelId: string;
      description?: string | null;
      zipBytes: Buffer;
      maxUncompressedBytes: number;
    },
  ): Promise<AdapterVersion> {
    await requireProject(this.projects, projectId, (message) => new AdapterValidationError(message));
    const adapterName = input.adapterName.trim();
    if (!adapterName) {
      throw new AdapterValidationError('Adapter name is required');
    }

    const model = await this.models.findById(input.baseModelId);
    if (!model) {
      throw new AdapterValidationError(`Base model not found: ${input.baseModelId}`);
    }

    let extracted;
    try {
      extracted = extractZipEntries(input.zipBytes, {
        maxUncompressedBytes: input.maxUncompressedBytes,
      });
    } catch (error) {
      throw new AdapterValidationError(error instanceof Error ? error.message : 'Invalid adapter ZIP');
    }

    let validated;
    try {
      validated = validatePeftImportFiles(extracted, model.modelId);
    } catch (error) {
      throw new AdapterValidationError(error instanceof Error ? error.message : 'Invalid PEFT adapter');
    }

    const now = this.clock.now();
    const adapterVersionId = randomUUID();
    let adapterRoot: string | null = null;

    const persistImport = async (): Promise<void> => {
      await this.unitOfWork.transaction(async (ports) => {
        const adapterRows = await ports.adapters.listByProjectRaw(projectId);
        const existing = adapterRows.find((item) => item.name.toLowerCase() === adapterName.toLowerCase());
        if (existing && existing.baseModelId !== model.id) {
          throw new AdapterValidationError(
            `Adapter "${existing.name}" is already bound to a different base model revision`,
          );
        }

        const adapterId = existing?.id ?? randomUUID();
        if (!existing) {
          await ports.adapters.insert({
            id: adapterId,
            projectId,
            name: adapterName,
            description: input.description?.trim() || null,
            baseModelId: model.id,
            createdAt: now,
            updatedAt: now,
          });
        } else {
          await ports.adapters.touch(adapterId, now, model.id);
        }

        await ports.adapters.lockById(adapterId);
        const versionNumber = await ports.adapters.nextVersionNumber(adapterId);
        const rootStorageKey = `projects/${projectId}/adapters/${adapterId}/versions/${adapterVersionId}/adapter`;
        adapterRoot = this.storage.absolutePathFor(rootStorageKey);
        await this.storage.mkdirp(adapterRoot);

        const artifactFiles: Array<{ relativePath: string; checksumSha256: string; sizeBytes: number }> =
          [];
        for (const file of validated.files) {
          const target = join(adapterRoot, file.relativePath);
          await this.storage.writeFile(target, file.data);
          artifactFiles.push({
            relativePath: file.relativePath,
            checksumSha256: sha256Buffer(file.data),
            sizeBytes: file.data.length,
          });
        }

        const totalBytes = artifactFiles.reduce((sum, file) => sum + file.sizeBytes, 0);
        await ports.adapters.insertVersion({
          id: adapterVersionId,
          adapterId,
          versionNumber,
          trainingRunId: null,
          baseModelId: model.id,
          adapterConfigJson: validated.adapterConfig,
          trainingManifestJson: {
            trainingRunId: null,
            datasetVersionId: null,
            datasetFingerprint: null,
            baseModelId: model.id,
            baseModelRevision: model.revision,
            seed: null,
            resolvedConfig: null,
            environment: null,
            softwareVersions: {},
            imported: true,
            source: 'PEFT_IMPORT',
          },
          artifactManifestJson: {
            files: artifactFiles,
            rootStorageKey,
          },
          status: 'READY',
          totalBytes,
          createdAt: now,
        });

        for (const file of artifactFiles) {
          await ports.artifacts.insert({
            id: randomUUID(),
            projectId,
            ownerType: 'ADAPTER_VERSION',
            ownerId: adapterVersionId,
            kind: 'ADAPTER_FILE',
            storageKey: `${rootStorageKey}/${file.relativePath}`,
            filename: file.relativePath,
            contentType: null,
            format: null,
            checksumSha256: file.checksumSha256,
            sizeBytes: file.sizeBytes,
            createdAt: now,
          });
        }
      });
    };

    try {
      try {
        await persistImport();
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        if (adapterRoot) await this.storage.removeTree(dirname(adapterRoot));
        adapterRoot = null;
        await persistImport();
      }
    } catch (error) {
      if (adapterRoot) await this.storage.removeTree(dirname(adapterRoot));
      if (isUniqueViolation(error)) {
        throw new AdapterValidationError('Could not allocate a unique adapter version; retry the import');
      }
      throw error;
    }

    return this.getAdapterVersion(adapterVersionId);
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
