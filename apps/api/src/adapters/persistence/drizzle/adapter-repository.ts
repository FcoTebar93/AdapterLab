import { and, desc, eq, max, ne, sql } from 'drizzle-orm';
import {
  adapterVersions,
  adapters,
  baseModels,
  trainingRuns,
  type AdapterRow,
  type AdapterVersionRow,
} from '../../../db/schema/index.js';
import type { AdapterRecord, AdapterVersionRecord } from '../../../domain/adapters/adapter-record.js';
import type {
  AdapterListRow,
  AdapterRepository,
  AdapterVersionInsert,
  AdapterVersionView,
} from '../../../domain/ports/adapter-repository.js';
import type { DrizzleExecutor } from './executor.js';

function mapAdapter(row: AdapterRow): AdapterRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    description: row.description ?? null,
    baseModelId: row.baseModelId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function mapVersion(row: AdapterVersionRow): AdapterVersionRecord {
  return {
    id: row.id,
    adapterId: row.adapterId,
    versionNumber: row.versionNumber,
    trainingRunId: row.trainingRunId ?? null,
    baseModelId: row.baseModelId,
    peftType: row.peftType,
    adapterConfigJson: row.adapterConfigJson,
    trainingManifestJson: row.trainingManifestJson,
    artifactManifestJson: row.artifactManifestJson,
    status: row.status,
    totalBytes: row.totalBytes,
    createdAt: row.createdAt,
  };
}

export class DrizzleAdapterRepository implements AdapterRepository {
  constructor(private readonly db: DrizzleExecutor) {}

  async listByProject(projectId: string): Promise<AdapterListRow[]> {
    const rows = await this.db
      .select({
        adapter: adapters,
        modelId: baseModels.modelId,
        revision: baseModels.revision,
      })
      .from(adapters)
      .leftJoin(baseModels, eq(baseModels.id, adapters.baseModelId))
      .where(eq(adapters.projectId, projectId))
      .orderBy(desc(adapters.updatedAt));
    return rows.map((row) => ({
      adapter: mapAdapter(row.adapter),
      modelId: row.modelId ?? null,
      revision: row.revision ?? null,
    }));
  }

  async findById(id: string): Promise<AdapterListRow | null> {
    const [row] = await this.db
      .select({
        adapter: adapters,
        modelId: baseModels.modelId,
        revision: baseModels.revision,
      })
      .from(adapters)
      .leftJoin(baseModels, eq(baseModels.id, adapters.baseModelId))
      .where(eq(adapters.id, id))
      .limit(1);
    if (!row) return null;
    return {
      adapter: mapAdapter(row.adapter),
      modelId: row.modelId ?? null,
      revision: row.revision ?? null,
    };
  }

  async listByProjectRaw(projectId: string): Promise<AdapterRecord[]> {
    const rows = await this.db.select().from(adapters).where(eq(adapters.projectId, projectId));
    return rows.map(mapAdapter);
  }

  async insert(values: {
    id: string;
    projectId: string;
    name: string;
    description: string | null;
    baseModelId: string;
    createdAt: Date;
    updatedAt: Date;
  }): Promise<void> {
    await this.db.insert(adapters).values(values);
  }

  async touch(id: string, updatedAt: Date, baseModelId: string): Promise<void> {
    await this.db.update(adapters).set({ updatedAt, baseModelId }).where(eq(adapters.id, id));
  }

  async lockById(id: string): Promise<void> {
    await this.db.select({ id: adapters.id }).from(adapters).where(eq(adapters.id, id)).for('update');
  }

  async listVersionSummaries(
    adapterId: string,
  ): Promise<Array<{ versionNumber: number; status: string }>> {
    return this.db
      .select({
        versionNumber: adapterVersions.versionNumber,
        status: adapterVersions.status,
      })
      .from(adapterVersions)
      .where(eq(adapterVersions.adapterId, adapterId));
  }

  async versionStats(
    adapterId: string,
  ): Promise<{ versionCount: number; latestVersion: number | null }> {
    const [agg] = await this.db
      .select({
        versionCount: sql<number>`coalesce(count(*) filter (where ${adapterVersions.status} <> 'DELETED'), 0)`.mapWith(
          Number,
        ),
        latestVersion: max(adapterVersions.versionNumber),
      })
      .from(adapterVersions)
      .where(eq(adapterVersions.adapterId, adapterId));
    return {
      versionCount: Number(agg?.versionCount ?? 0),
      latestVersion: agg?.latestVersion ? Number(agg.latestVersion) : null,
    };
  }

  async listVersions(adapterId: string): Promise<AdapterVersionView[]> {
    const rows = await this.db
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
    return rows.map((row) => this.mapView(row));
  }

  async findVersionById(id: string): Promise<AdapterVersionView | null> {
    const [row] = await this.db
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
    return row ? this.mapView(row) : null;
  }

  async findVersionByTrainingRunId(trainingRunId: string): Promise<AdapterVersionRecord | null> {
    const [row] = await this.db
      .select()
      .from(adapterVersions)
      .where(eq(adapterVersions.trainingRunId, trainingRunId))
      .limit(1);
    return row ? mapVersion(row) : null;
  }

  async findAdapterVersionIdByTrainingRun(trainingRunId: string): Promise<string | null> {
    const [version] = await this.db
      .select({ id: adapterVersions.id })
      .from(adapterVersions)
      .where(eq(adapterVersions.trainingRunId, trainingRunId))
      .limit(1);
    return version?.id ?? null;
  }

  async nextVersionNumber(adapterId: string): Promise<number> {
    const versions = await this.db
      .select({ versionNumber: adapterVersions.versionNumber })
      .from(adapterVersions)
      .where(eq(adapterVersions.adapterId, adapterId));
    return versions.reduce((maxVersion, item) => Math.max(maxVersion, item.versionNumber), 0) + 1;
  }

  async insertVersion(values: AdapterVersionInsert): Promise<void> {
    await this.db.insert(adapterVersions).values({
      ...values,
      peftType: 'LORA',
    });
  }

  async markDeleted(id: string): Promise<void> {
    await this.db.update(adapterVersions).set({ status: 'DELETED' }).where(eq(adapterVersions.id, id));
  }

  async findReadyVersionInProject(
    adapterVersionId: string,
    projectId: string,
  ): Promise<AdapterVersionView | null> {
    const [row] = await this.db
      .select({
        version: adapterVersions,
        adapter: adapters,
        model: baseModels,
        run: trainingRuns,
      })
      .from(adapterVersions)
      .innerJoin(adapters, eq(adapters.id, adapterVersions.adapterId))
      .innerJoin(baseModels, eq(baseModels.id, adapterVersions.baseModelId))
      .leftJoin(trainingRuns, eq(trainingRuns.id, adapterVersions.trainingRunId))
      .where(and(eq(adapterVersions.id, adapterVersionId), eq(adapters.projectId, projectId)))
      .limit(1);
    return row ? this.mapView(row) : null;
  }

  private mapView(row: {
    version: AdapterVersionRow;
    adapter: AdapterRow;
    model: typeof baseModels.$inferSelect | null;
    run: typeof trainingRuns.$inferSelect | null;
  }): AdapterVersionView {
    return {
      version: mapVersion(row.version),
      adapter: mapAdapter(row.adapter),
      model: row.model
        ? {
            id: row.model.id,
            provider: row.model.provider,
            modelId: row.model.modelId,
            revision: row.model.revision,
          }
        : null,
      run: row.run ? { id: row.run.id, name: row.run.name } : null,
    };
  }
}
