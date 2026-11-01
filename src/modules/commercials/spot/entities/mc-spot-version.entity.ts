import { McSpot } from './mc-spot.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

export type SpotVersionOrigin =
  | 'create'
  | 'update_offer'
  | 'edit_script'
  | 'set_region'
  | 'set_preset'
  | 'regenerate';

/**
 * Versão do spot = entrada congelada (`document`, com `schemaVersion`) + resultado (design 4.2).
 * O documento só muda em `draft`/`compiled`; operação pós-produção cria a versão N+1.
 */
@Entity('mc_spot_versions')
@Unique('UQ_mc_spot_version', ['spotId', 'version'])
export class McSpotVersion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  spotId: string;

  @ManyToOne(() => McSpot, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'spotId', foreignKeyConstraintName: 'mc_spot_versions_spotId_fkey' })
  spot?: McSpot;

  @Column({ type: 'int' })
  version: number;

  @Column({ type: 'uuid', nullable: true })
  parentVersionId: string | null;

  @Column({ type: 'varchar', length: 24 })
  origin: SpotVersionOrigin;

  @Column({ type: 'varchar', length: 20, default: 'draft' })
  status: string;

  @Column({ type: 'int' })
  schemaVersion: number;

  @Column({ type: 'jsonb' })
  document: Record<string, unknown>;

  @Column({ type: 'jsonb', nullable: true })
  compiled: Record<string, unknown> | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  compileHash: string | null;

  @Column({ type: 'jsonb', nullable: true })
  failure: {
    code: string;
    message: string;
    action?: string;
    at?: string;
    retryAvailable?: boolean;
    /** Onde a falha nasceu (interno, não sai na API): decide o alvo do `retry` (D50). */
    stage?: 'clips' | 'assemble';
  } | null;

  /** Rodadas já PAGAS (0..3). */
  @Column({ type: 'int', default: 0 })
  rounds: number;

  @Column({ type: 'uuid', nullable: true })
  chosenCandidateId: string | null;

  @Column({ type: 'uuid', nullable: true })
  deliveredAssetId: string | null;

  @Column({ type: 'jsonb', default: () => `'[]'` })
  deliveries: Array<Record<string, unknown>>;

  @Column({ type: 'int', default: 0 })
  vetoCount: number;

  /** Créditos cobrados nesta versão (cotações confirmadas + preparo). */
  @Column({ type: 'int', default: 0 })
  ownCredits: number;

  /** Σ ownCredits das versões 1..N do spot. */
  @Column({ type: 'int', default: 0 })
  accumulatedCredits: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  finalizedAt: Date | null;
}
