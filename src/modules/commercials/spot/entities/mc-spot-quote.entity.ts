import { McSpot } from './mc-spot.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { usdColumn } from '../../entities/mc-character-kit.entity';

/** Cotação confirmável uma única vez (idempotência e "cobrado = cotado"). Design 4.2. */
@Entity('mc_spot_quotes')
@Index('IDX_mc_spot_quotes_spot', ['spotId', 'createdAt'])
export class McSpotQuote {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  spotId: string;

  @ManyToOne(() => McSpot, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'spotId', foreignKeyConstraintName: 'mc_spot_quotes_spotId_fkey' })
  spot?: McSpot;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'uuid' })
  baseVersionId: string;

  @Column({ type: 'varchar', length: 24 })
  operation: string;

  @Column({ type: 'jsonb' })
  params: Record<string, unknown>;

  @Column({ type: 'varchar', length: 64 })
  paramsHash: string;

  /** Revisão do spot no momento da cotação. */
  @Column({ type: 'int' })
  expectedRevision: number;

  /** O que a tela mostra e o que é cobrado. */
  @Column({ type: 'int' })
  credits: number;

  /** Só admin. */
  @Column({ type: 'numeric', precision: 12, scale: 6, transformer: usdColumn })
  estimatedUsd: number;

  @Column({ type: 'int' })
  etaSeconds: number;

  @Column({ type: 'jsonb', nullable: true })
  blocked: { code: string; message: string } | null;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  confirmedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  resultVersionId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
