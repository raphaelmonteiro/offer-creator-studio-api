import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

export type BibleVersionStatus = 'draft' | 'approved' | 'superseded';

export interface BibleLexiconEntry {
  term: string;
  say: string;
}

/**
 * Versão da Bíblia do Personagem (design 4.1): `personagem@versão` = kitId + version.
 * `sheet` é o BibleSheet (ficha canônica + figurino travado), tipado no domínio da 1.19.
 * `kitId` tem FK física (RESTRICT); a vista mestre é referência lógica.
 */
@Entity('mc_character_bible_versions')
@Index('IDX_mc_bible_user', ['userId', 'kitId'])
@Unique('UQ_mc_bible_kit_version', ['kitId', 'version'])
// no máximo UM rascunho por kit (a edição de versão aprovada reaproveita o rascunho existente)
@Index('UQ_mc_bible_one_draft', ['kitId'], { unique: true, where: `"status" = 'draft'` })
@Check('CHK_mc_bible_status', `"status" IN ('draft','approved','superseded')`)
export class McCharacterBibleVersion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'uuid' })
  kitId: string;

  @ManyToOne(() => McCharacterKit, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'kitId', foreignKeyConstraintName: 'mc_character_bible_versions_kitId_fkey' })
  kit?: McCharacterKit;

  @Column({ type: 'int' })
  version: number;

  @Column({ type: 'varchar', length: 10, default: 'draft' })
  status: BibleVersionStatus;

  /** CAS das edições (409 REVISION_CONFLICT). */
  @Column({ type: 'int', default: 1 })
  revision: number;

  @Column({ type: 'jsonb' })
  sheet: Record<string, unknown>;

  /** Id REAL da voz na ElevenLabs (como `mc_character_kits.voiceId`). */
  @Column({ type: 'text', nullable: true })
  voiceId: string | null;

  @Column({ type: 'jsonb', nullable: true })
  voiceDelivery: Record<string, unknown> | null;

  @Column({ type: 'jsonb', default: () => `'[]'` })
  lexicon: BibleLexiconEntry[];

  @Column({ type: 'uuid', nullable: true })
  masterViewAssetId: string | null;

  @Column({ type: 'uuid', nullable: true })
  masterViewRoundId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  approvedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
