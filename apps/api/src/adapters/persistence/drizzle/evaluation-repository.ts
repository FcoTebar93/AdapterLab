import { and, desc, eq } from 'drizzle-orm';
import { evaluationRuns, type EvaluationRunRow } from '../../../db/schema/index.js';
import type { EvaluationRunRecord } from '../../../domain/evaluations/evaluation-record.js';
import type {
  EvaluationRepository,
  EvaluationRunInsert,
} from '../../../domain/ports/evaluation-repository.js';
import type { DrizzleExecutor } from './executor.js';

function mapRow(row: EvaluationRunRow): EvaluationRunRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    adapterVersionId: row.adapterVersionId,
    datasetVersionId: row.datasetVersionId,
    baseModelId: row.baseModelId,
    status: row.status,
    configJson: row.configJson,
    summaryJson: row.summaryJson ?? null,
    reportArtifactId: row.reportArtifactId ?? null,
    jobId: row.jobId ?? null,
    startedAt: row.startedAt ?? null,
    finishedAt: row.finishedAt ?? null,
    failureCode: row.failureCode ?? null,
    failureMessage: row.failureMessage ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleEvaluationRepository implements EvaluationRepository {
  constructor(private readonly db: DrizzleExecutor) {}

  async listByProject(
    projectId: string,
    adapterVersionId?: string,
    limit = 100,
  ): Promise<EvaluationRunRecord[]> {
    const rows = adapterVersionId
      ? await this.db
          .select()
          .from(evaluationRuns)
          .where(
            and(
              eq(evaluationRuns.projectId, projectId),
              eq(evaluationRuns.adapterVersionId, adapterVersionId),
            ),
          )
          .orderBy(desc(evaluationRuns.createdAt))
          .limit(limit)
      : await this.db
          .select()
          .from(evaluationRuns)
          .where(eq(evaluationRuns.projectId, projectId))
          .orderBy(desc(evaluationRuns.createdAt))
          .limit(limit);
    return rows.map(mapRow);
  }

  async findById(id: string): Promise<EvaluationRunRecord | null> {
    const [row] = await this.db.select().from(evaluationRuns).where(eq(evaluationRuns.id, id)).limit(1);
    return row ? mapRow(row) : null;
  }

  async insert(values: EvaluationRunInsert): Promise<EvaluationRunRecord> {
    const [row] = await this.db
      .insert(evaluationRuns)
      .values({
        ...values,
        summaryJson: null,
        reportArtifactId: null,
      })
      .returning();
    if (!row) throw new Error('Failed to persist evaluation run');
    return mapRow(row);
  }

  async update(
    id: string,
    patch: Partial<
      Pick<
        EvaluationRunRecord,
        | 'status'
        | 'summaryJson'
        | 'reportArtifactId'
        | 'startedAt'
        | 'finishedAt'
        | 'failureCode'
        | 'failureMessage'
        | 'updatedAt'
      >
    >,
  ): Promise<EvaluationRunRecord | null> {
    const [row] = await this.db
      .update(evaluationRuns)
      .set(patch)
      .where(eq(evaluationRuns.id, id))
      .returning();
    return row ? mapRow(row) : null;
  }
}
