import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export type ProviderCallKind = 'tts' | 'stt' | 'clip' | 'image' | 'vision';
export type ProviderCallProvider = 'hedra' | 'fal' | 'elevenlabs' | 'openai' | 'gemini';
export type ProviderCallResult = 'pending' | 'ok' | 'failed' | 'refused' | 'timed_out' | 'canceled';
/**
 * `provider_reported` = o fornecedor informou o US$ (Hedra); `billable_units` = US$ calculado das unidades
 * do cabeçalho do fal; `estimated_rate` = US$ calculado pela tarifa configurada (imagem × `MC_KIT_PRICES`),
 * mesmo que o fornecedor tenha informado unidades; `tariff` = tarifa de lista de TTS/STT/visão.
 */
export type ProviderCostSource =
  | 'provider_reported'
  | 'billable_units'
  | 'estimated_rate'
  | 'tariff';

/** numeric do pg chega como texto: custo sai como número (US$); `null` preservado. */
export const nullableNumeric = {
  to: (value: number | null | undefined) => value,
  from: (value: string | number | null) => (value == null ? null : Number(value)),
};

/**
 * Ledger: uma linha por chamada paga (design 4.3 e 9.1). Único escritor:
 * `SpotLedgerService.recordPaidCall`. Referências lógicas (sem FK).
 */
@Entity('mc_provider_calls')
@Index('IDX_mc_calls_version', ['versionId'])
@Index('IDX_mc_calls_month', ['createdAt'])
@Index('UQ_mc_calls_exec_attempt', ['executionId', 'kind', 'attempt'], {
  unique: true,
  where: '"executionId" IS NOT NULL',
})
export class McProviderCall {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'uuid', nullable: true })
  spotId: string | null;

  @Column({ type: 'uuid', nullable: true })
  versionId: string | null;

  @Column({ type: 'uuid', nullable: true })
  candidateId: string | null;

  @Column({ type: 'uuid', nullable: true })
  executionId: string | null;

  @Column({ type: 'uuid', nullable: true })
  kitId: string | null;

  @Column({ type: 'uuid', nullable: true })
  bibleVersionId: string | null;

  @Column({ type: 'uuid', nullable: true })
  quoteId: string | null;

  @Column({ type: 'varchar', length: 12 })
  kind: ProviderCallKind;

  @Column({ type: 'varchar', length: 12 })
  provider: ProviderCallProvider;

  @Column({ type: 'text' })
  model: string;

  @Column({ type: 'int', default: 1 })
  attempt: number;

  @Column({ type: 'varchar', length: 10, default: 'pending' })
  result: ProviderCallResult;

  @Column({ type: 'varchar', length: 40, nullable: true })
  failureCode: string | null;

  @Column({ type: 'text', nullable: true })
  providerRequestId: string | null;

  /** Calculado no submit. */
  @Column({ type: 'numeric', precision: 12, scale: 6, default: 0, transformer: nullableNumeric })
  estimatedUsd: number;

  /** Hedra: `cost` do job; null enquanto o fornecedor não informou. */
  @Column({
    type: 'numeric',
    precision: 12,
    scale: 6,
    nullable: true,
    transformer: nullableNumeric,
  })
  actualUsd: number | null;

  @Column({ type: 'varchar', length: 20, default: 'tariff' })
  costSource: ProviderCostSource;

  /** true = custo NÃO confirmado pelo fornecedor (fal): aparece como "estimado". */
  @Column({ type: 'boolean', default: true })
  estimate: boolean;

  @Column({
    type: 'numeric',
    precision: 14,
    scale: 6,
    nullable: true,
    transformer: nullableNumeric,
  })
  billableUnits: number | null;

  @Column({
    type: 'numeric',
    precision: 10,
    scale: 3,
    nullable: true,
    transformer: nullableNumeric,
  })
  billedSeconds: number | null;

  @Column({ type: 'jsonb', nullable: true })
  meta: Record<string, unknown> | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  settledAt: Date | null;
}
