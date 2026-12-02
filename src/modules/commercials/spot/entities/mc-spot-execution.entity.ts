import { McSpot } from './mc-spot.entity';
import { McSpotVersion } from './mc-spot-version.entity';
import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';

export type SpotExecutionKind =
  | 'tts'
  | 'stt'
  | 'clip'
  | 'inspect'
  | 'render'
  | 'finalize'
  | 'master_view';
export type SpotExecutionStatus =
  | 'queued'
  | 'running'
  | 'provider_wait'
  | 'ingesting'
  | 'succeeded'
  | 'failed'
  | 'canceled'
  | 'skipped_cached';

/** O "step" assíncrono do spot (idempotência e retomada). Design 4.2. */
@Entity('mc_spot_executions')
@Index('IDX_mc_spot_exec_version', ['versionId', 'kind', 'status'])
export class McSpotExecution {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  spotId: string;

  @ManyToOne(() => McSpot, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'spotId', foreignKeyConstraintName: 'mc_spot_executions_spotId_fkey' })
  spot?: McSpot;

  @Column({ type: 'uuid' })
  versionId: string;

  @ManyToOne(() => McSpotVersion, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'versionId', foreignKeyConstraintName: 'mc_spot_executions_versionId_fkey' })
  version?: McSpotVersion;

  @Column({ type: 'varchar', length: 16 })
  kind: SpotExecutionKind;

  @Column({ type: 'int', nullable: true })
  round: number | null;

  @Column({ type: 'uuid', nullable: true })
  candidateId: string | null;

  @Column({ type: 'uuid', nullable: true })
  beatId: string | null;

  @Column({ type: 'varchar', length: 64 })
  inputHash: string;

  @Column({ type: 'varchar', length: 14, default: 'queued' })
  status: SpotExecutionStatus;

  @Column({ type: 'int', default: 1 })
  attempt: number;

  @Column({ type: 'varchar', length: 40, nullable: true })
  errorCode: string | null;

  /** Crua, só para o admin (nunca sai na API do usuário). */
  @Column({ type: 'text', nullable: true })
  errorMessage: string | null;

  @Column({ type: 'text', nullable: true })
  providerRequestId: string | null;

  @Column({ type: 'uuid', nullable: true })
  resultAssetId: string | null;

  /** Clipe: `{ uploads: { imageUrl, audioUrl }, quoteId }`; o submit reenviado leva o mesmo corpo. */
  @Column({ type: 'jsonb', nullable: true })
  meta: Record<string, unknown> | null;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  queuedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;
}
