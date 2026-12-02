import { McSpot } from './mc-spot.entity';
import { McSpotVersion } from './mc-spot-version.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';

export type SpotEngineKey = 'hedra_c3' | 'omnihuman_v2' | 'h3_max';
export type SpotCandidateStatus = 'pending' | 'generating' | 'ready' | 'failed';
export type SpotVeto = 'invented_text' | 'wrong_spoken_price' | 'invented_face';

/** bigint do pg chega como texto: a seed sai como número. */
const seedColumn = {
  to: (value: number | null | undefined) => value,
  from: (value: string | number | null) => (value == null ? null : Number(value)),
};

/** Candidato de uma rodada (N=2 por rodada; escolha persistida; vetos). Design 4.2. */
@Entity('mc_spot_candidates')
@Unique('UQ_mc_spot_candidate_slot', ['versionId', 'round', 'idx'])
@Index('IDX_mc_spot_candidates_spot', ['spotId'])
export class McSpotCandidate {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  spotId: string;

  @ManyToOne(() => McSpot, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'spotId', foreignKeyConstraintName: 'mc_spot_candidates_spotId_fkey' })
  spot?: McSpot;

  @Column({ type: 'uuid' })
  versionId: string;

  @ManyToOne(() => McSpotVersion, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'versionId', foreignKeyConstraintName: 'mc_spot_candidates_versionId_fkey' })
  version?: McSpotVersion;

  @Column({ type: 'int' })
  round: number;

  @Column({ type: 'int' })
  idx: number;

  @Column({ type: 'varchar', length: 24 })
  engineKey: SpotEngineKey;

  @Column({ type: 'text' })
  engineModel: string;

  @Column({ type: 'text', nullable: true })
  engineVersion: string | null;

  @Column({ type: 'varchar', length: 8, nullable: true })
  resolution: string | null;

  /** O PEDIDO; a saída real fica em `measured`. */
  @Column({ type: 'varchar', length: 8, nullable: true })
  aspectRatio: string | null;

  @Column({ type: 'bigint', nullable: true, transformer: seedColumn })
  seed: number | null;

  @Column({ type: 'varchar', length: 24 })
  variant: string;

  @Column({ type: 'text', nullable: true })
  promptText: string | null;

  @Column({ type: 'varchar', length: 12, default: 'pending' })
  status: SpotCandidateStatus;

  @Column({ type: 'text', nullable: true })
  providerRequestId: string | null;

  @Column({ type: 'uuid', nullable: true })
  executionId: string | null;

  @Column({ type: 'uuid', nullable: true })
  assetId: string | null;

  @Column({ type: 'jsonb', nullable: true })
  measured: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  framing: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  inspection: Record<string, unknown> | null;

  @Column({ type: 'text', array: true, default: () => `'{}'` })
  vetoes: SpotVeto[];

  @Column({ type: 'boolean', default: false })
  chosen: boolean;

  @Column({ type: 'jsonb', nullable: true })
  failure: Record<string, unknown> | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
