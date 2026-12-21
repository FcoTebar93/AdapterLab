import { and, desc, eq, inArray } from 'drizzle-orm';
import { deployments, type DeploymentRow } from '../../../db/schema/index.js';
import type { DeploymentRecord } from '../../../domain/deployments/deployment-record.js';
import type {
  DeploymentInsert,
  DeploymentRepository,
} from '../../../domain/ports/deployment-repository.js';
import type { DrizzleExecutor } from './executor.js';

const ACTIVE_STATUSES = ['QUEUED', 'STARTING', 'RUNNING', 'UNHEALTHY', 'STOPPING'] as const;

function mapRow(row: DeploymentRow): DeploymentRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    adapterVersionId: row.adapterVersionId,
    runtime: row.runtime,
    status: row.status,
    host: row.host,
    port: row.port ?? null,
    processId: row.processId ?? null,
    configJson: row.configJson,
    healthJson: row.healthJson ?? null,
    startJobId: row.startJobId ?? null,
    stopJobId: row.stopJobId ?? null,
    startedAt: row.startedAt ?? null,
    stoppedAt: row.stoppedAt ?? null,
    failureCode: row.failureCode ?? null,
    failureMessage: row.failureMessage ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export class DrizzleDeploymentRepository implements DeploymentRepository {
  constructor(private readonly db: DrizzleExecutor) {}

  async listByProject(projectId: string, limit = 100): Promise<DeploymentRecord[]> {
    const rows = await this.db
      .select()
      .from(deployments)
      .where(eq(deployments.projectId, projectId))
      .orderBy(desc(deployments.createdAt))
      .limit(limit);
    return rows.map(mapRow);
  }

  async findById(id: string): Promise<DeploymentRecord | null> {
    const [row] = await this.db.select().from(deployments).where(eq(deployments.id, id)).limit(1);
    return row ? mapRow(row) : null;
  }

  async insert(values: DeploymentInsert): Promise<DeploymentRecord> {
    const [row] = await this.db
      .insert(deployments)
      .values({
        ...values,
        runtime: 'TRANSFORMERS_PEFT',
        processId: null,
        healthJson: null,
      })
      .returning();
    if (!row) throw new Error('Failed to persist deployment');
    return mapRow(row);
  }

  async findActiveInProject(projectId: string): Promise<{ id: string; status: string } | null> {
    const [row] = await this.db
      .select({ id: deployments.id, status: deployments.status })
      .from(deployments)
      .where(and(eq(deployments.projectId, projectId), inArray(deployments.status, [...ACTIVE_STATUSES])))
      .limit(1);
    return row ?? null;
  }

  async listReservedPorts(): Promise<number[]> {
    const rows = await this.db
      .select({ port: deployments.port })
      .from(deployments)
      .where(inArray(deployments.status, [...ACTIVE_STATUSES]));
    return rows.map((row) => row.port).filter((port): port is number => typeof port === 'number');
  }

  async listByStatus(status: string): Promise<DeploymentRecord[]> {
    const rows = await this.db.select().from(deployments).where(eq(deployments.status, status));
    return rows.map(mapRow);
  }

  async update(
    id: string,
    patch: Parameters<DeploymentRepository['update']>[1],
  ): Promise<void> {
    await this.db.update(deployments).set(patch).where(eq(deployments.id, id));
  }
}
