import { desc, eq } from 'drizzle-orm';
import { trainingRuns, type TrainingRunRow } from '../../../db/schema/index.js';
import type { TrainingRunRecord } from '../../../domain/training/training-record.js';
import type {
  TrainingRunInsert,
  TrainingRunRepository,
} from '../../../domain/ports/training-run-repository.js';
import type { DrizzleExecutor } from './executor.js';

function mapRow(row: TrainingRunRow): TrainingRunRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    status: row.status,
    baseModelId: row.baseModelId,
    datasetVersionId: row.datasetVersionId,
    trainingMethod: row.trainingMethod,
    adapterMethod: row.adapterMethod,
    quantizationMode: row.quantizationMode,
    preset: row.preset,
    configJson: row.configJson,
    environmentJson: row.environmentJson ?? null,
    seed: row.seed,
    computeTargetId: row.computeTargetId ?? null,
    jobId: row.jobId ?? null,
    startedAt: row.startedAt ?? null,
    finishedAt: row.finishedAt ?? null,
    failureCode: row.failureCode ?? null,
    failureMessage: row.failureMessage ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleTrainingRunRepository implements TrainingRunRepository {
  constructor(private readonly db: DrizzleExecutor) {}

  async listByProject(projectId: string, limit = 100): Promise<TrainingRunRecord[]> {
    const rows = await this.db
      .select()
      .from(trainingRuns)
      .where(eq(trainingRuns.projectId, projectId))
      .orderBy(desc(trainingRuns.createdAt))
      .limit(limit);
    return rows.map(mapRow);
  }

  async findById(id: string): Promise<TrainingRunRecord | null> {
    const [row] = await this.db.select().from(trainingRuns).where(eq(trainingRuns.id, id)).limit(1);
    return row ? mapRow(row) : null;
  }

  async insert(values: TrainingRunInsert): Promise<TrainingRunRecord> {
    const [row] = await this.db
      .insert(trainingRuns)
      .values({
        ...values,
        trainingMethod: 'SFT',
        adapterMethod: 'LORA',
        environmentJson: null,
      })
      .returning();
    if (!row) throw new Error('Failed to persist training run');
    return mapRow(row);
  }

  async updateFromAgent(
    id: string,
    patch: Parameters<TrainingRunRepository['updateFromAgent']>[1],
  ): Promise<void> {
    await this.db
      .update(trainingRuns)
      .set({
        status: patch.status,
        environmentJson: patch.environmentJson,
        failureCode: patch.failureCode,
        failureMessage: patch.failureMessage,
        startedAt: patch.startedAt,
        finishedAt: patch.finishedAt,
        updatedAt: patch.updatedAt,
      })
      .where(eq(trainingRuns.id, id));
  }
}
