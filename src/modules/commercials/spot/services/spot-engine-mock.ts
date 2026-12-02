import {
  PROVIDER_AUTH_CODE,
  PROVIDER_QUOTA_CODE,
  TerminalProviderError,
  TransientProviderError,
} from '../../../../shared/providers/provider-errors';
import {
  SpotClipHandle,
  SpotClipProvider,
  SpotClipResult,
  SpotClipState,
  SpotClipSubmitInput,
  SpotClipUploads,
} from '../domain/spot-clip-provider';
import { SpotEngineKey } from '../domain/spot-engines';

export const SPOT_ENGINE_MOCK_SCENARIOS = [
  'ok',
  'quota',
  'auth',
  'transient',
  'fail_second',
  'cropped',
] as const;
export type SpotEngineMockScenario = (typeof SPOT_ENGINE_MOCK_SCENARIOS)[number];

/** Lê `MC_SPOT_ENGINE_MOCK`; valor desconhecido é erro de configuração legível (nunca `ok` em silêncio). */
export function spotEngineMockScenario(
  env: NodeJS.ProcessEnv = process.env,
): SpotEngineMockScenario {
  const raw = env.MC_SPOT_ENGINE_MOCK?.trim().toLowerCase() || 'ok';
  if (!(SPOT_ENGINE_MOCK_SCENARIOS as readonly string[]).includes(raw)) {
    throw new Error(
      `MC_SPOT_ENGINE_MOCK: valor inválido "${raw}" (aceitos: ${SPOT_ENGINE_MOCK_SCENARIOS.join(', ')})`,
    );
  }
  return raw as SpotEngineMockScenario;
}

/**
 * Motor de clipe falso (design 14: só com provedor falso). Determinístico, sem rede e sem custo:
 * `ok` entrega; `quota`/`auth`/`transient` recusam o submit com a classe real do erro;
 * `fail_second` aceita o 1º e recusa o 2º por saldo (candidato 2 nunca cobrado); `cropped`
 * entrega normalmente e sinaliza (`scenario`) ao ingest que o enquadramento deve reprovar.
 * Registra as chamadas para os testes provarem "nenhuma chamada paga".
 */
export class SpotEngineMock implements SpotClipProvider {
  readonly submits: SpotClipSubmitInput[] = [];
  private seq = 0;

  constructor(
    readonly engineKey: SpotEngineKey = 'hedra_c3',
    private readonly scenario: SpotEngineMockScenario = spotEngineMockScenario(),
    private readonly balance: number | null = 100,
  ) {}

  get mockScenario(): SpotEngineMockScenario {
    return this.scenario;
  }

  async balanceUsd(): Promise<number | null> {
    return this.balance;
  }

  async upload(): Promise<SpotClipUploads> {
    return { imageUrl: 'mock://upload/image', audioUrl: 'mock://upload/audio' };
  }

  async submit(input: SpotClipSubmitInput): Promise<SpotClipHandle> {
    this.seq += 1;
    if (this.scenario === 'quota' || (this.scenario === 'fail_second' && this.seq >= 2)) {
      throw new TerminalProviderError('HTTP 402: INSUFFICIENT_BALANCE', PROVIDER_QUOTA_CODE);
    }
    if (this.scenario === 'auth') {
      throw new TerminalProviderError('HTTP 403: Forbidden', PROVIDER_AUTH_CODE);
    }
    if (this.scenario === 'transient') throw new TransientProviderError('HTTP 503');
    this.submits.push(input);
    return { requestId: `mock-${this.engineKey}-${this.seq}` };
  }

  async status(): Promise<SpotClipState> {
    return 'completed';
  }

  async result(handle: SpotClipHandle): Promise<SpotClipResult> {
    return {
      videoUrl: `mock://clip/${handle.requestId}`,
      durationMs: null,
      width: null,
      height: null,
      costUsd: 0,
      billableUnits: null,
      costSource: 'tariff',
    };
  }

  async cancel(): Promise<boolean> {
    return false;
  }
}
