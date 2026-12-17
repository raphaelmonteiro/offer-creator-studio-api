import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
// pg-boss é CJS (`module.exports =`) e o projeto não usa esModuleInterop:
// o default import viraria `undefined` em runtime. import-equals é o formato correto aqui.
import PgBoss = require('pg-boss');
import type { EntityManager, QueryResult } from 'typeorm';

export const QUEUES = {
  AI_GENERATE: 'ai.generate',
  AI_POLL: 'ai.poll',
  RENDER_EXPORT: 'render.export',
  /** Comerciais com mascote (plano §6.4): chamadas de LLM (roteiro). */
  MC_LLM: 'mc.llm',
  /** Comerciais com mascote (plano §6.4): geração de imagens (kit do personagem, keyframes). */
  MC_IMAGE: 'mc.image',
  /** Comerciais (plano §6.4): TTS síncrono por fala (concorrência 4). */
  MC_TTS: 'mc.tts',
  /** Comerciais (plano §6.4): submit de jobs assíncronos de vídeo/lipsync (I/O, concorrência 8). */
  MC_SUBMIT: 'mc.submit',
  /** Comerciais (plano §6.4): polling de status do provider — NUNCA gated pelo ResourceGuard. */
  MC_POLL: 'mc.poll',
  /** Comerciais (plano §6.4): download/validação do vídeo do provider (pesado, gate de recursos). */
  MC_INGEST: 'mc.ingest',
  /** Comerciais (plano §6.4): montagem final ffmpeg (concorrência 1, gate de recursos). */
  MC_FFMPEG: 'mc.ffmpeg',
  /**
   * Comerciais (change video-formatos-personagem, tarefa 6.5): render da
   * composição Remotion do F2 (navegador headless — concorrência 1, gate de
   * recursos, expiração própria de 900 s).
   */
  MC_RENDER: 'mc.render',
  /** Cena de template (change add-template-scene-persistence): um turno do chat da cena (a chamada de imagem). */
  TEMPLATE_SCENE_TURN: 'template_scene.turn',
  /** Cena de template (change add-template-scene-conversation): a leitura da mensagem pelo Diretor, com concorrência própria. */
  TEMPLATE_SCENE_DIRECTOR: 'template_scene.director',
  /** Cena de template (change add-template-scene-approve): mantém o registro de `templates` da cena (a projeção). */
  TEMPLATE_SCENE_TEMPLATE_SYNC: 'template_scene.template_sync',
  /** Encarte Pro (change 28): um lote do job de fotos, categorias e ortografia, com ficha e batimento. */
  FLYER_PRO_ENRICH: 'flyer_pro.enrich',
  /**
   * Comerciais (change spot-ator-unico, design 15.2): compilação do roteiro, clipes e ingest do
   * `spot` (I/O, concorrência 3). O render usa `mc.render` e o finalize `mc.ffmpeg`.
   */
  MC_SPOT: 'mc.spot',
  /**
   * Comerciais (change 58): a imagem de fundo por IA do modo "Compor a peça". Fila própria (concorrência 2) e sem
   * retentativa: a chamada é paga e o job repetido nunca a repete.
   */
  MC_SPOT_BACKGROUND: 'mc.spot_background',
} as const;

/** A mensagem de `publish` e `subscribe` quando a fila não subiu (nenhuma flag que a liga está ativa). */
export const QUEUE_NOT_READY_MESSAGE = 'Fila não inicializada';

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

/** Jobs pesados expirados voltam para a fila (retomada pós-restart do worker). */
export const DEFAULT_EXPIRE_IN_SECONDS = 15 * 60;

/** Retentativas padrão de um job (pg-boss `retryLimit`). */
export const DEFAULT_RETRY_LIMIT = 3;

export interface PublishOptions {
  startAfterSeconds?: number;
  singletonKey?: string;
  /** Tempo máximo de execução antes do job voltar à fila (default 900s). */
  expireInSeconds?: number;
  /**
   * Transação TypeORM do chamador: o INSERT do job entra NA MESMA transação e
   * só fica visível ao worker no COMMIT (enfileiramento transacional). Sem
   * isso o pg-boss grava pela própria conexão e o worker pode consumir o job
   * ANTES do commit — não acha o step criado/enfileirado nessa transação,
   * descarta o job e o step fica `queued` até o reconciliador (minutos).
   * Manager fora de transação ativa → pool do pg-boss (comportamento antigo).
   */
  manager?: EntityManager;
  /**
   * Retentativas do pg-boss (padrão 3, o que todos os chamadores atuais usam). Job que faz chamada
   * PAGA e não é idempotente por chamada (a cena) publica com 0.
   */
  retryLimit?: number;
}

/** Executor de SQL do pg-boss (`send(..., { db })`). */
export interface PgBossDb {
  executeSql(text: string, values: unknown[]): Promise<{ rows: unknown[]; rowCount: number }>;
}

/**
 * Executor do pg-boss sobre a transação ATIVA do `manager` (mesmo query
 * runner, mesma conexão): o job nasce e morre com a transação. `null` quando
 * não há transação ativa — o chamador cai no pool do pg-boss.
 */
export function pgBossTransactionDb(manager: EntityManager | null | undefined): PgBossDb | null {
  const runner = manager?.queryRunner;
  if (!runner || runner.isReleased || !runner.isTransactionActive) return null;
  return {
    async executeSql(text: string, values: unknown[]) {
      const result: QueryResult = await runner.query(text, values, true);
      const rows = Array.isArray(result.records) ? result.records : [];
      return {
        rows,
        rowCount: typeof result.affected === 'number' ? result.affected : rows.length,
      };
    },
  };
}

/**
 * Porta estreita da fila (TDD ADR-01): permite troca de driver (BullMQ/Redis)
 * sem tocar consumers. Módulos novos (ex.: commercials) dependem desta
 * interface/serviço, nunca do pg-boss direto.
 */
export interface QueuePort {
  publish(
    queue: QueueName,
    data: Record<string, unknown>,
    options?: PublishOptions,
  ): Promise<string | null>;
  subscribe<T extends object>(
    queue: QueueName,
    concurrency: number,
    handler: (data: T, jobId: string) => Promise<void>,
    admit?: () => boolean,
  ): Promise<void>;
}

/**
 * Fila pg-boss sobre o Postgres existente (TDD ADR-01) — infraestrutura
 * compartilhada (plano-comerciais §11), extraída de modules/animations.
 */
/**
 * Filas que buscam job novo assim que uma vaga abre. Nas outras o pg-boss espera o lote buscado inteiro terminar, e no
 * spot um recorte de minutos segurava o vídeo de quem chegou depois.
 */
const REFILL_QUEUES: ReadonlySet<QueueName> = new Set([QUEUES.MC_SPOT]);

@Injectable()
export class AnimationQueueService implements QueuePort, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AnimationQueueService.name);
  private boss: PgBoss | null = null;

  constructor(private readonly config: ConfigService) {}

  async onModuleInit(): Promise<void> {
    // A fila sobe se animações, a cena de template OU o job do Encarte Pro estiverem ligados (nenhum depende do outro).
    const animationsOn = this.config.get('ANIMATIONS_ENABLED') !== 'false';
    const templateSceneOn = this.config.get('TEMPLATE_SCENE_ENABLED') === 'true';
    const flyerProEnrichOn = this.config.get('FLYER_PRO_ENRICH_ENABLED') !== 'false';
    if (!animationsOn && !templateSceneOn && !flyerProEnrichOn) return;
    const host = this.config.get('DB_HOST', 'localhost');
    const port = this.config.get('DB_PORT', '5432');
    const user = this.config.get('DB_USERNAME', 'postgres');
    const password = this.config.get('DB_PASSWORD', '');
    const database = this.config.get('DB_DATABASE', 'flyer');
    this.boss = new PgBoss({
      connectionString: `postgres://${user}:${encodeURIComponent(password)}@${host}:${port}/${database}`,
      schema: 'pgboss',
    });
    this.boss.on('error', (err) => this.logger.error(`pg-boss: ${err.message}`));
    await this.boss.start();
    this.logger.log('pg-boss iniciado');
  }

  async onModuleDestroy(): Promise<void> {
    await this.boss?.stop({ graceful: true });
  }

  async publish(
    queue: QueueName,
    data: Record<string, unknown>,
    options: PublishOptions = {},
  ): Promise<string | null> {
    if (!this.boss) throw new Error(QUEUE_NOT_READY_MESSAGE);
    const db = pgBossTransactionDb(options.manager);
    return this.boss.send(queue, data, {
      startAfter: options.startAfterSeconds,
      singletonKey: options.singletonKey,
      retryLimit: options.retryLimit ?? DEFAULT_RETRY_LIMIT,
      retryBackoff: true,
      expireInSeconds: options.expireInSeconds ?? DEFAULT_EXPIRE_IN_SECONDS,
      ...(db ? { db: db as PgBoss.Db } : {}),
    });
  }

  /** Consumo com gate: `admit` é consultado antes de cada fetch (Admission Control, TDD §6.5). */
  async subscribe<T extends object>(
    queue: QueueName,
    concurrency: number,
    handler: (data: T, jobId: string) => Promise<void>,
    admit: () => boolean = () => true,
  ): Promise<void> {
    if (!this.boss) throw new Error(QUEUE_NOT_READY_MESSAGE);
    await this.boss.work<T>(
      queue,
      {
        teamSize: concurrency,
        teamConcurrency: concurrency,
        newJobCheckIntervalSeconds: 2,
        ...(REFILL_QUEUES.has(queue) ? { teamRefill: true } : {}),
      },
      async (job) => {
        if (!admit()) {
          // devolve o job para a fila sem executar — fica `queued` (retry do pg-boss)
          throw new Error('resource_guard_reject');
        }
        await handler(job.data, job.id);
      },
    );
  }
}
