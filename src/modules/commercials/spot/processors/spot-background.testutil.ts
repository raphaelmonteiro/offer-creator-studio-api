import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { DataSource, FindOperator } from 'typeorm';
import { MockSceneImageProvider } from '../../../template-scenes/providers/mock-scene-image.provider';
import type { SceneImageProvider } from '../../../template-scenes/providers/scene-image-provider';
import { McStorageService } from '../../services/mc-storage.service';
import { McSpotComposeBackground } from '../entities/mc-spot-compose-background.entity';
import type { SettleInput } from '../domain/spot-ledger-rules';
import type { RecordPaidCallInput, SpotLedgerService } from '../services/spot-ledger.service';
import { SpotBackgroundFilesService } from '../services/spot-background-files.service';
import { SpotBackgroundLedgerService } from '../services/spot-background-ledger.service';
import { backgroundRow } from '../services/spot-background.testutil';
import { SpotBackgroundProcessor } from './spot-background.processor';

/** Uma linha do ledger de teste: o que foi aberto e, quando fechada, como. */
export interface LedgerLine {
  id: string;
  input: RecordPaidCallInput;
  settle: SettleInput | null;
}

type Where = Record<string, unknown>;

function matches(row: Record<string, unknown>, where: Where): boolean {
  return Object.entries(where).every(([key, expected]) =>
    expected instanceof FindOperator
      ? expected.type === 'isNull' && row[key] == null
      : row[key] === expected,
  );
}

/** O ledger do spot em memória: abre uma linha por `(executionId, kind, attempt)` (a reentrega a reaproveita) e fecha só a `pending`. */
function fakeLedger(lines: LedgerLine[], opening: { fails: boolean }): SpotLedgerService {
  return {
    recordPaidCall: async (input: RecordPaidCallInput) => {
      if (opening.fails) throw new Error('ledger fora do ar');
      const key = (line: LedgerLine) =>
        [line.input.links?.executionId, line.input.kind, line.input.attempt ?? 1].join('|');
      const candidate = { id: randomUUID(), input, settle: null };
      const existing = lines.find((line) => key(line) === key(candidate));
      if (existing) return existing.id;
      lines.push(candidate);
      return candidate.id;
    },
    settlePaidCall: async (id: string, settle: SettleInput) => {
      const line = lines.find((other) => other.id === id);
      if (!line || line.settle) return false;
      line.settle = settle;
      return true;
    },
  } as unknown as SpotLedgerService;
}

export interface ProcessorWorld {
  rows: McSpotComposeBackground[];
  ledger: LedgerLine[];
  uploadsDir: string;
  processor: SpotBackgroundProcessor;
  files: SpotBackgroundFilesService;
  /** O provedor da chamada (o mock sem latência, ou o que `wrap` devolveu); `generate` espiado. */
  provider: SceneImageProvider;
  /** Uma geração `generating` do rascunho, já na tabela. */
  seed(over?: Partial<McSpotComposeBackground>): McSpotComposeBackground;
  /** Os arquivos que a pasta do rascunho tem (vazio sem a pasta). */
  filesOf(draftId: string): Promise<string[]>;
  cleanup(): Promise<void>;
}

/** O repositório das gerações em memória: só o que o processor usa (`findOneBy`, `existsBy` e `update`). */
function memoryRepository(rows: McSpotComposeBackground[]) {
  return {
    findOneBy: async (where: Where) => {
      const row = rows.find((other) => matches(other as never, where));
      return row ? { ...row } : null;
    },
    existsBy: async (where: Where) => rows.some((other) => matches(other as never, where)),
    update: async (where: Where, patch: Partial<McSpotComposeBackground>) => {
      const hit = rows.filter((other) => matches(other as never, where));
      hit.forEach((row) => Object.assign(row, patch));
      return { affected: hit.length };
    },
  };
}

/** O mock sem latência (ou o que `wrap` fizer dele), com `generate` espiado. */
function spiedProvider(
  wrap?: (mock: SceneImageProvider) => SceneImageProvider,
): SceneImageProvider {
  const mock = new MockSceneImageProvider(
    new ConfigService({ TEMPLATE_SCENE_MOCK_LATENCY_MS: '0' }),
    async () => undefined,
  );
  const provider = wrap ? wrap(mock) : mock;
  jest.spyOn(provider, 'generate');
  return provider;
}

/** O mundo do processor: tabela em memória, ledger em memória, arquivos numa pasta temporária e (por padrão) o mock sem latência. */
export async function processorWorld(
  options: {
    /** Troca o provedor (recebe o mock sem latência): um que cobra, ou que espia a chamada. */
    wrap?: (mock: SceneImageProvider) => SceneImageProvider;
    /** Troca o serviço de arquivos (recebe o armazenamento da pasta temporária). */
    files?: (storage: McStorageService) => SpotBackgroundFilesService;
    /** Faz o ledger recusar a abertura da linha. */
    ledgerOpenFails?: boolean;
  } = {},
): Promise<ProcessorWorld> {
  const uploadsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'spot-background-'));
  const rows: McSpotComposeBackground[] = [];
  const ledger: LedgerLine[] = [];
  const dataSource = {
    getRepository: () => memoryRepository(rows),
  } as unknown as DataSource;
  const storage = new McStorageService(new ConfigService({ UPLOAD_DEST: uploadsDir }));
  const files = options.files ? options.files(storage) : new SpotBackgroundFilesService(storage);
  const provider = spiedProvider(options.wrap);
  const processor = new SpotBackgroundProcessor(
    dataSource,
    provider,
    new SpotBackgroundLedgerService(
      fakeLedger(ledger, { fails: options.ledgerOpenFails ?? false }),
    ),
    files,
  );
  return {
    rows,
    ledger,
    uploadsDir,
    processor,
    files,
    provider,
    seed: (over = {}) => {
      const row = backgroundRow({ draftId: randomUUID(), ...over });
      rows.push(row);
      return row;
    },
    filesOf: (draftId) =>
      fs.readdir(path.join(uploadsDir, 'commercials', 'spot-compose', draftId)).catch(() => []),
    cleanup: () => fs.rm(uploadsDir, { recursive: true, force: true }),
  };
}
