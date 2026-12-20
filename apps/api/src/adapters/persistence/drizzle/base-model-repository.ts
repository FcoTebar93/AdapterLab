import { and, desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '../../../db/client.js';
import { baseModels, type BaseModelRow } from '../../../db/schema/index.js';
import type { BaseModelRecord } from '../../../domain/models/base-model-record.js';
import type {
  BaseModelRepository,
  BaseModelWrite,
} from '../../../domain/ports/base-model-repository.js';

function mapRow(row: BaseModelRow): BaseModelRecord {
  return {
    id: row.id,
    provider: row.provider,
    modelId: row.modelId,
    revision: row.revision,
    requestedRevision: row.requestedRevision ?? null,
    architecture: row.architecture ?? null,
    taskType: row.taskType,
    parameterCount: row.parameterCount ?? null,
    license: row.license ?? null,
    gated: row.gated,
    capabilitiesJson: row.capabilitiesJson ?? null,
    modelCardJson: row.modelCardJson ?? null,
    createdAt: row.createdAt,
    lastResolvedAt: row.lastResolvedAt,
  };
}

export class DrizzleBaseModelRepository implements BaseModelRepository {
  constructor(private readonly db: AppDatabase) {}

  async listResolved(): Promise<BaseModelRecord[]> {
    const rows = await this.db.select().from(baseModels).orderBy(desc(baseModels.lastResolvedAt));
    return rows.map(mapRow);
  }

  async findById(id: string): Promise<BaseModelRecord | null> {
    const [row] = await this.db.select().from(baseModels).where(eq(baseModels.id, id)).limit(1);
    return row ? mapRow(row) : null;
  }

  async findByProviderModelRevision(
    provider: string,
    modelId: string,
    revision: string,
  ): Promise<BaseModelRecord | null> {
    const [row] = await this.db
      .select()
      .from(baseModels)
      .where(
        and(
          eq(baseModels.provider, provider),
          eq(baseModels.modelId, modelId),
          eq(baseModels.revision, revision),
        ),
      )
      .limit(1);
    return row ? mapRow(row) : null;
  }

  async updateResolved(
    id: string,
    values: Omit<BaseModelWrite, 'provider' | 'modelId' | 'revision' | 'createdAt'>,
  ): Promise<BaseModelRecord> {
    const [updated] = await this.db
      .update(baseModels)
      .set({
        requestedRevision: values.requestedRevision,
        architecture: values.architecture,
        parameterCount: values.parameterCount,
        license: values.license,
        gated: values.gated,
        capabilitiesJson: values.capabilitiesJson,
        modelCardJson: values.modelCardJson,
        lastResolvedAt: values.lastResolvedAt,
        taskType: values.taskType,
      })
      .where(eq(baseModels.id, id))
      .returning();
    if (!updated) {
      throw new Error('Failed to update resolved base model');
    }
    return mapRow(updated);
  }

  async insertResolved(values: BaseModelWrite & { createdAt: Date }): Promise<BaseModelRecord> {
    const [inserted] = await this.db
      .insert(baseModels)
      .values({
        provider: values.provider,
        modelId: values.modelId,
        revision: values.revision,
        requestedRevision: values.requestedRevision,
        architecture: values.architecture,
        taskType: values.taskType,
        parameterCount: values.parameterCount,
        license: values.license,
        gated: values.gated,
        capabilitiesJson: values.capabilitiesJson,
        modelCardJson: values.modelCardJson,
        createdAt: values.createdAt,
        lastResolvedAt: values.lastResolvedAt,
      })
      .returning();
    if (!inserted) {
      throw new Error('Failed to insert resolved base model');
    }
    return mapRow(inserted);
  }
}
