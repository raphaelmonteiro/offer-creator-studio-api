import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type SpotTier = 'economico' | 'premium';
export type SpotMode = 'over_art' | 'full_frame';

/** Spot: 1 arte, 1 `personagem@versão`, tier e modo (design 4.2). Estado detalhado vive na versão. */
@Entity('mc_spots')
@Index('IDX_mc_spots_user', ['userId', 'status', 'createdAt'])
export class McSpot {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 120 })
  title: string;

  @Column({ type: 'uuid' })
  kitId: string;

  @ManyToOne(() => McCharacterKit, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'kitId', foreignKeyConstraintName: 'mc_spots_kitId_fkey' })
  kit?: McCharacterKit;

  @Column({ type: 'int' })
  bibleVersion: number;

  @Column({ type: 'uuid' })
  bibleVersionId: string;

  @Column({ type: 'varchar', length: 10 })
  tier: SpotTier;

  @Column({ type: 'varchar', length: 10 })
  mode: SpotMode;

  @Column({ type: 'uuid', nullable: true })
  currentVersionId: string | null;

  /** Espelho de `currentVersion.status` (lista e filtros). */
  @Column({ type: 'varchar', length: 20 })
  status: string;

  /** CAS dos comandos (409 REVISION_CONFLICT). */
  @Column({ type: 'int', default: 1 })
  revision: number;

  /** Um `admin_alert` por spot. */
  @Column({ type: 'timestamptz', nullable: true })
  adminAlertedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
