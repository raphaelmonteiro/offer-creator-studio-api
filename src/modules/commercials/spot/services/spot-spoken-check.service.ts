import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import {
  ElevenLabsSttProvider,
  SttResult,
  SttWord,
} from '../../../../shared/providers/elevenlabs-stt.provider';
import { TransientProviderError } from '../../../../shared/providers/provider-errors';
import { precoPorExtenso } from '../../domain/mc-preco-extenso';
import { failureSettle } from '../../services/mc-kit-image-ledger';
import { SpotCompiled, SpotCompiledWarning } from '../domain/spot-compiled';
import { SpotDocument } from '../domain/spot-document';
import { parseSpotConfig } from '../domain/spot-engine-config';
import { sttCostUsd } from '../domain/spot-quote';
import { checkSpoken, SpokenBeat, spokenWarnings } from '../domain/spot-spoken-check';
import { SpotExecutionService } from './spot-execution.service';
import { SpotLedgerService } from './spot-ledger.service';

const isMock = () => (process.env.MC_PIPELINE_PROVIDER || 'mock') === 'mock';

export const SPOT_STT_MOCK_SCENARIOS = ['ok', 'wrong_price', 'wrong_name', 'down'] as const;
export type SpotSttMockScenario = (typeof SPOT_STT_MOCK_SCENARIOS)[number];

/** `MC_SPOT_STT_MOCK`; valor desconhecido é erro de configuração legível (nunca `ok` em silêncio). */
export function spotSttMockScenario(env: NodeJS.ProcessEnv = process.env): SpotSttMockScenario {
  const raw = env.MC_SPOT_STT_MOCK?.trim().toLowerCase() || 'ok';
  if (!(SPOT_STT_MOCK_SCENARIOS as readonly string[]).includes(raw)) {
    throw new Error(
      `MC_SPOT_STT_MOCK: valor inválido "${raw}" (aceitos: ${SPOT_STT_MOCK_SCENARIOS.join(', ')})`,
    );
  }
  return raw as SpotSttMockScenario;
}

/** Palavras falsas, uma por token esperado, espalhadas na janela do beat (sem rede, sem custo). */
export function mockTranscript(beats: SpokenBeat[], scenario: SpotSttMockScenario): SttResult {
  if (scenario === 'down') throw new TransientProviderError('HTTP 503');
  const words: SttWord[] = [];
  for (const beat of beats) {
    if (beat.kind !== 'offer') continue;
    const price =
      scenario === 'wrong_price' ? (beat.price === '0,01' ? '9,99' : '0,01') : beat.price;
    const name = scenario === 'wrong_name' ? 'produto desconhecido' : beat.name;
    const tokens = `${name} por ${precoPorExtenso(price ?? '0,00')}`.split(/\s+/);
    const span = Math.max(1, beat.endMs - beat.startMs - 200) / 1000;
    tokens.forEach((text, i) => {
      const start = beat.startMs / 1000 + 0.1 + (span * i) / tokens.length;
      words.push({ text, start, end: start + span / tokens.length, type: 'word' });
    });
  }
  return { text: words.map((w) => w.text).join(' '), words, durationS: null };
}

export interface SpokenVerification {
  spokenChecks: Map<string, NonNullable<SpotCompiled['beats'][number]['spokenCheck']>>;
  warnings: SpotCompiledWarning[];
  /** US$ estimado do STT desta execução (base dos créditos do preparo). */
  usd: number;
}

/**
 * Conferência do falado por STT (design 10.3, P-49): transcreve o áudio EMENDADO com timestamps
 * (Scribe v2) e compara preço e nome de cada oferta com o catálogo. Divergência é AVISO em pt-BR
 * (nunca bloqueia sozinha: o operador decide e há o veto "preço falado errado" no gate). Linha de
 * ledger `stt` por chamada (estimada). STT fora do ar depois das tentativas propaga o erro
 * transitório: a versão vai a `needs_attention` sem chamar o motor de vídeo.
 */
@Injectable()
export class SpotSpokenCheckService {
  constructor(
    private readonly stt: ElevenLabsSttProvider,
    private readonly ledger: SpotLedgerService,
    private readonly executions: SpotExecutionService,
  ) {}

  /**
   * Confere o roteiro compilado (1.11): resultado por beat em `compiled.beats[].spokenCheck` e
   * avisos pt-BR em `compiled.warnings`; nunca bloqueia sozinho. Devolve o US$ do STT.
   */
  async checkCompiled(args: {
    userId: string;
    spotId: string;
    versionId: string;
    document: SpotDocument;
    compiled: SpotCompiled;
    audio: Buffer;
  }): Promise<number> {
    const { document, compiled } = args;
    const beats: SpokenBeat[] = compiled.beats.map((b, i) => {
      const beat = document.beats[i];
      const window = { startMs: b.startMs, endMs: b.endMs };
      return beat.kind === 'offer'
        ? {
            beatId: b.beatId,
            kind: 'offer',
            ...window,
            name: beat.snapshot.name,
            price: beat.snapshot.price,
          }
        : { beatId: b.beatId, kind: beat.kind, ...window };
    });
    const result = await this.verify({
      userId: args.userId,
      spotId: args.spotId,
      versionId: args.versionId,
      audio: args.audio,
      audioAssetId: compiled.audioAssetId,
      audioMs: compiled.totalMs,
      beats,
    });
    for (const beat of compiled.beats) {
      beat.spokenCheck = result.spokenChecks.get(beat.beatId) ?? null;
    }
    compiled.warnings.push(...result.warnings);
    return result.usd;
  }

  async verify(args: {
    userId: string;
    spotId: string;
    versionId: string;
    audio: Buffer;
    audioAssetId: string;
    audioMs: number;
    beats: SpokenBeat[];
  }): Promise<SpokenVerification> {
    const config = parseSpotConfig();
    if (!config.sttEnabled) {
      return {
        spokenChecks: new Map(),
        usd: 0,
        warnings: [
          {
            code: 'SPOKEN_CHECK_SKIPPED',
            message: 'A conferência automática da fala está desligada neste ambiente.',
          },
        ],
      };
    }
    const transcript = isMock()
      ? mockTranscript(args.beats, spotSttMockScenario())
      : await this.transcribePaid(args, config.sttModel);
    const spokenChecks = checkSpoken(transcript.words, args.beats);
    const names = new Map(args.beats.map((b) => [b.beatId, b.name ?? 'a oferta']));
    return {
      spokenChecks,
      warnings: spokenWarnings(spokenChecks, names),
      usd: isMock() ? 0 : sttCostUsd(args.audioMs, config),
    };
  }

  /** Execução + linha de ledger por chamada; falha fecha a MESMA linha com o resultado. */
  private async transcribePaid(
    args: Parameters<SpotSpokenCheckService['verify']>[0],
    model: string,
  ): Promise<SttResult> {
    const inputHash = createHash('sha256')
      .update(`${args.audioAssetId}|${model}|${JSON.stringify(args.beats)}`)
      .digest('hex');
    const { execution } = await this.executions.begin({
      spotId: args.spotId,
      versionId: args.versionId,
      kind: 'stt',
      inputHash,
    });
    const callId = await this.ledger.recordPaidCall({
      userId: args.userId,
      kind: 'stt',
      provider: 'elevenlabs',
      model,
      attempt: execution.attempt,
      estimatedUsd: sttCostUsd(args.audioMs),
      links: { spotId: args.spotId, versionId: args.versionId, executionId: execution.id },
    });
    try {
      const result = await this.stt.transcribe({ audio: args.audio, modelId: model });
      await this.ledger.settlePaidCall(callId, {
        result: 'ok',
        actualUsd: sttCostUsd(result.durationS != null ? result.durationS * 1000 : args.audioMs),
        costSource: 'tariff',
        billedSeconds: result.durationS,
      });
      await this.executions.finish(execution.id, 'succeeded');
      return result;
    } catch (err) {
      await this.ledger.settlePaidCall(callId, failureSettle(err));
      await this.executions.finish(execution.id, 'failed', {
        errorCode: (err as { code?: string }).code ?? 'stt_failed',
        errorMessage: (err as Error).message,
      });
      throw err;
    }
  }
}
