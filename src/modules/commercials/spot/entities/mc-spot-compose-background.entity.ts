import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../../auth/entities/user.entity';
import type {
  SpotBackgroundFailureCode,
  SpotBackgroundStatus,
} from '../domain/spot-background-status';
import type { SpotPieceFormat } from '../domain/spot-piece-layout';
import { McSpotComposeDraft } from './mc-spot-compose-draft.entity';
import { nullableNumeric } from './mc-provider-call.entity';

/**
 * Uma tentativa de fundo por IA do rascunho do modo "Compor a peça" (change 58, D-11). Os nomes de chave, de índice e do
 * check são os da migration `CreateSpotComposeBackgrounds`. O dono é o dono do rascunho; apagar o rascunho (ou o usuário)
 * apaga as linhas. `ledgerCallId` é referência lógica a `mc_provider_calls`, sem chave estrangeira (como o resto do ledger).
 */
@Entity('mc_spot_compose_backgrounds')
@Index('UQ_mc_spot_compose_backgrounds_request_key', ['draftId', 'requestKey'], { unique: true })
@Index('IDX_mc_spot_compose_backgrounds_draft_created', ['draftId', 'createdAt'])
@Check('CHK_mc_spot_compose_backgrounds_status', `"status" IN ('generating', 'ready', 'failed')`)
export class McSpotComposeBackground {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_mc_spot_compose_backgrounds' })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId', foreignKeyConstraintName: 'FK_mc_spot_compose_backgrounds_user' })
  user?: User;

  @Column({ type: 'uuid' })
  draftId: string;

  @ManyToOne(() => McSpotComposeDraft, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'draftId', foreignKeyConstraintName: 'FK_mc_spot_compose_backgrounds_draft' })
  draft?: McSpotComposeDraft;

  /** Idempotência do pedido: a mesma chave no mesmo rascunho devolve a mesma geração. */
  @Column({ type: 'uuid' })
  requestKey: string;

  /** Formato da peça no momento do pedido (a imagem sai nesse formato). */
  @Column({ type: 'varchar', length: 8 })
  format: SpotPieceFormat;

  @Column({ type: 'varchar', length: 300 })
  prompt: string;

  /** O fundo de onde este ajuste partiu; `null` no fundo criado do zero. */
  @Column({ type: 'uuid', nullable: true })
  parentId: string | null;

  @Column({ type: 'varchar', length: 12, default: 'generating' })
  status: SpotBackgroundStatus;

  @Column({ type: 'varchar', length: 40, nullable: true })
  failureCode: SpotBackgroundFailureCode | null;

  @Column({ type: 'text', nullable: true })
  imageUrl: string | null;

  @Column({ type: 'text', nullable: true })
  thumbUrl: string | null;

  @Column({ type: 'int', nullable: true })
  width: number | null;

  @Column({ type: 'int', nullable: true })
  height: number | null;

  /** `mock` ou `openai`: o provedor que respondeu (gravado pelo processor). */
  @Column({ type: 'varchar', length: 12, nullable: true })
  provider: 'mock' | 'openai' | null;

  @Column({ type: 'text', nullable: true })
  model: string | null;

  @Column({ type: 'numeric', precision: 12, scale: 6, default: 0, transformer: nullableNumeric })
  estimatedUsd: number;

  @Column({
    type: 'numeric',
    precision: 12,
    scale: 6,
    nullable: true,
    transformer: nullableNumeric,
  })
  actualUsd: number | null;

  /** Marca de que a chamada paga já saiu: job repetido que a encontra não chama o provedor de novo. */
  @Column({ type: 'timestamptz', nullable: true })
  paidCallStartedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  ledgerCallId: string | null;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt: Date | null;
}
