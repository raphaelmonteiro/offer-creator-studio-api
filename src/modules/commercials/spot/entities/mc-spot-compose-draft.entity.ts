import { User } from '../../../auth/entities/user.entity';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotPieceFormat } from '../domain/spot-piece-layout';
import { McSpot, SpotTier } from './mc-spot.entity';
import { SpotPreset } from '../domain/spot-document';
import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Rascunho do modo "Compor a peça" (change 56, design "Rascunho"): o descritor inteiro num `jsonb`, a qualidade e o gesto
 * ao lado do título (D-22) e o que o salvamento pede (`revision` do CAS, `lastMutationId` do reenvio). Os nomes de chave e
 * de índice são os da migration `CreateSpotComposeDrafts`.
 *
 * `updatedAt` é coluna comum com `now()` (e não `@UpdateDateColumn`): é a hora do último salvamento (`savedAt`) e só o
 * serviço a muda; ligar o rascunho a um vídeo (`spotId`) não pode movê-la. `spotId` fica nulo até a 62 criar o vídeo e
 * volta a nulo se o spot for apagado.
 */
@Entity('mc_spot_compose_drafts')
@Index('UQ_mc_spot_compose_drafts_creation_key', ['userId', 'creationKey'], { unique: true })
@Index('IDX_mc_spot_compose_drafts_user_updated', ['userId', 'updatedAt'])
export class McSpotComposeDraft {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'PK_mc_spot_compose_drafts' })
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId', foreignKeyConstraintName: 'FK_mc_spot_compose_drafts_user' })
  user?: User;

  @Column({ type: 'varchar', length: 120 })
  title: string;

  @Column({ type: 'varchar', length: 10, default: 'economico' })
  tier: SpotTier;

  @Column({ type: 'varchar', length: 16, default: 'apresenta' })
  preset: SpotPreset;

  /** Espelho de `document.format` (a lista mostra o formato sem abrir o descritor). */
  @Column({ type: 'varchar', length: 8 })
  format: SpotPieceFormat;

  @Column({ type: 'jsonb' })
  document: SpotComposeDescriptor;

  /** CAS do salvamento (409 `REVISION_CONFLICT`); começa em 1. */
  @Column({ type: 'int', default: 1 })
  revision: number;

  /** O `mutationId` do último salvamento aceito: o mesmo de novo é reenvio (200 com `replayed: true`). */
  @Column({ type: 'uuid', nullable: true })
  lastMutationId: string | null;

  /** Idempotência do `POST /drafts`: a mesma chave do mesmo usuário devolve o mesmo rascunho. */
  @Column({ type: 'uuid' })
  creationKey: string;

  /** O vídeo criado a partir do rascunho (62); `null` enquanto for só rascunho. */
  @Column({ type: 'uuid', nullable: true })
  spotId: string | null;

  @ManyToOne(() => McSpot, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'spotId', foreignKeyConstraintName: 'FK_mc_spot_compose_drafts_spot' })
  spot?: McSpot | null;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  createdAt: Date;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  updatedAt: Date;
}
