import { and, asc, desc, eq, isNull, max } from 'drizzle-orm';
import { datasets, datasetVersions, type DatasetRow, type DatasetVersionRow } from '../../../db/schema/index.js';
import type { DatasetRecord, DatasetVersionRecord } from '../../../domain/datasets/dataset-record.js';
import type {
  DatasetInsert,
  DatasetPatch,
  DatasetRepository,
  DatasetVersionInsert,
  DatasetVersionWithDataset,
} from '../../../domain/ports/dataset-repository.js';
import type { DrizzleExecutor } from './executor.js';

function mapDataset(row: DatasetRow): DatasetRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    description: row.description ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt ?? null,
  };
}

function mapVersion(row: DatasetVersionRow): DatasetVersionRecord {
  return {
    id: row.id,
    datasetId: row.datasetId,
    versionNumber: row.versionNumber,
    format: row.format,
    schemaType: row.schemaType,
    manifestJson: row.manifestJson,
    rowCount: row.rowCount,
    trainRowCount: row.trainRowCount,
    validationRowCount: row.validationRowCount,
    contentFingerprint: row.contentFingerprint,
    sourceChecksum: row.sourceChecksum ?? null,
    status: row.status,
    validationReportJson: row.validationReportJson,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
  };
}

export class DrizzleDatasetRepository implements DatasetRepository {
  constructor(private readonly db: DrizzleExecutor) {}

  async listActiveByProject(projectId: string): Promise<DatasetRecord[]> {
    const rows = await this.db
      .select()
      .from(datasets)
      .where(and(eq(datasets.projectId, projectId), isNull(datasets.deletedAt)))
      .orderBy(asc(datasets.name));
    return rows.map(mapDataset);
  }

  async findActiveById(id: string): Promise<DatasetRecord | null> {
    const [row] = await this.db
      .select()
      .from(datasets)
      .where(and(eq(datasets.id, id), isNull(datasets.deletedAt)))
      .limit(1);
    return row ? mapDataset(row) : null;
  }

  async insert(values: DatasetInsert): Promise<DatasetRecord> {
    const [row] = await this.db.insert(datasets).values(values).returning();
    if (!row) throw new Error('Failed to create dataset');
    return mapDataset(row);
  }

  async updateActive(id: string, patch: DatasetPatch): Promise<DatasetRecord | null> {
    const [row] = await this.db
      .update(datasets)
      .set(patch)
      .where(and(eq(datasets.id, id), isNull(datasets.deletedAt)))
      .returning();
    return row ? mapDataset(row) : null;
  }

  async softDelete(id: string, deletedAt: Date): Promise<boolean> {
    const [row] = await this.db
      .update(datasets)
      .set({ deletedAt, updatedAt: deletedAt })
      .where(and(eq(datasets.id, id), isNull(datasets.deletedAt)))
      .returning({ id: datasets.id });
    return Boolean(row);
  }

  async touch(id: string, updatedAt: Date): Promise<void> {
    await this.db.update(datasets).set({ updatedAt }).where(eq(datasets.id, id));
  }

  async listVersions(datasetId: string): Promise<DatasetVersionRecord[]> {
    const rows = await this.db
      .select()
      .from(datasetVersions)
      .where(eq(datasetVersions.datasetId, datasetId))
      .orderBy(desc(datasetVersions.versionNumber));
    return rows.map(mapVersion);
  }

  async findVersionById(id: string): Promise<DatasetVersionRecord | null> {
    const [row] = await this.db.select().from(datasetVersions).where(eq(datasetVersions.id, id)).limit(1);
    return row ? mapVersion(row) : null;
  }

  async nextVersionNumber(datasetId: string): Promise<number> {
    const [versionAgg] = await this.db
      .select({ maxVersion: max(datasetVersions.versionNumber) })
      .from(datasetVersions)
      .where(eq(datasetVersions.datasetId, datasetId));
    return Number(versionAgg?.maxVersion ?? 0) + 1;
  }

  async insertVersion(values: DatasetVersionInsert): Promise<DatasetVersionRecord> {
    const [row] = await this.db.insert(datasetVersions).values(values).returning();
    if (!row) throw new Error('Failed to persist dataset version');
    return mapVersion(row);
  }

  async updateVersion(
    id: string,
    patch: { status?: string; manifestJson?: DatasetVersionRecord['manifestJson'] },
  ): Promise<DatasetVersionRecord | null> {
    const [row] = await this.db
      .update(datasetVersions)
      .set(patch)
      .where(eq(datasetVersions.id, id))
      .returning();
    return row ? mapVersion(row) : null;
  }

  async findVersionInProject(
    datasetVersionId: string,
    projectId: string,
  ): Promise<DatasetVersionWithDataset | null> {
    const [row] = await this.db
      .select({
        version: datasetVersions,
        dataset: datasets,
      })
      .from(datasetVersions)
      .innerJoin(datasets, eq(datasets.id, datasetVersions.datasetId))
      .where(
        and(
          eq(datasetVersions.id, datasetVersionId),
          eq(datasets.projectId, projectId),
          isNull(datasets.deletedAt),
        ),
      )
      .limit(1);
    if (!row) return null;
    return { version: mapVersion(row.version), dataset: mapDataset(row.dataset) };
  }
}
