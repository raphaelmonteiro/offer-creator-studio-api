import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { ProofProcessResult, ProofProcessRunner } from './run-proof-process';

export interface CompositorProofInput {
  ffmpegBin: string;
  /** Caminho resolvido de `@remotion/renderer` (o filho o carrega com `require`). */
  rendererPath: string;
  /** Pasta de onde o filho roda (o diretório de boot, como o carregador do spot). */
  cwd: string;
  /** Limite TOTAL da prova: gerar o MP4 e ler os metadados. */
  timeoutMs: number;
  runProof: ProofProcessRunner;
}

/** `ok: false` traz o motivo curto e fixo, sem caminho de disco (o health é público). */
export interface CompositorProof {
  ok: boolean;
  detail?: string;
}

/** O quadro de prova é azul de 64x64; a leitura tem de devolver essas medidas. */
const PROOF_SIZE = 64;

/**
 * Lê os metadados do MP4 com o compositor do Remotion; o filho imprime só `{width,height}`. Ao
 * rejeitar, escreve a mensagem na saída de erro: é por ela que o pai acha o sinal (o Remotion
 * rejeita com "Compositor exited with signal SIGSEGV"); o pai só extrai o nome do sinal.
 */
const READ_METADATA_SCRIPT =
  'const { getVideoMetadata } = require(process.argv[1]);' +
  'getVideoMetadata(process.argv[2]).then(' +
  '(m) => { process.stdout.write(JSON.stringify({ width: m.width, height: m.height })); process.exit(0); },' +
  '(e) => { process.stderr.write(String((e && e.message) || e).slice(0, 500)); process.exit(2); });';

/** O Remotion rejeita com "Compositor exited with code N: …"; só o número entra no motivo. */
const COMPOSITOR_CODE = /Compositor exited with code (\d+)/;

const SIGNAL = /\b(SIG(?:SEGV|ABRT|BUS|ILL|FPE|KILL|TERM|PIPE))\b/;

const fail = (detail: string): CompositorProof => ({ ok: false, detail });

function limitText(ms: number): string {
  return ms % 1000 === 0 ? `${ms / 1000} s` : `${ms} ms`;
}

/** Traduz o desfecho do filho em motivo fixo; o nome do sinal sai da lista fechada acima. */
function readOutcome(result: ProofProcessResult, timeoutMs: number): CompositorProof {
  if (result.timedOut) return fail(`sem resposta em ${limitText(timeoutMs)}`);
  const signal = result.signal ?? result.stderr.match(SIGNAL)?.[1];
  if (signal) return fail(`o compositor encerrou com o sinal ${signal}`);
  if (result.code === null) return fail('a prova do compositor não chegou a rodar');
  if (result.code !== 0) {
    // o código do filho é sempre o do script (2); o do compositor vem na mensagem, quando há
    const code = result.stderr.match(COMPOSITOR_CODE)?.[1] ?? result.code;
    return fail(`o compositor saiu com código ${code}`);
  }
  const size = parseSize(result.stdout);
  if (size?.width !== PROOF_SIZE || size?.height !== PROOF_SIZE) {
    return fail('o compositor leu um MP4 de prova com medidas inesperadas');
  }
  return { ok: true };
}

function parseSize(stdout: string): { width?: number; height?: number } | null {
  try {
    return JSON.parse(stdout) as { width?: number; height?: number };
  } catch {
    return null;
  }
}

/**
 * Prova que o compositor do Remotion sobe e lê um vídeo (change 63, A-3): o ffmpeg do worker gera
 * um MP4 de um quadro numa pasta temporária e um processo `node` filho lê os metadados dele com
 * `getVideoMetadata` de `@remotion/renderer`. Processo separado porque o compositor musl cai com
 * SIGSEGV e o `write EPIPE` dele já derrubou o worker; só arquivos e processos locais, sem rede e
 * sem chamada paga. O limite vale para a prova inteira e a pasta temporária é apagada em todo
 * caminho. Nunca lança.
 */
export async function proveRemotionCompositor(
  input: CompositorProofInput,
): Promise<CompositorProof> {
  const startedAt = Date.now();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'compositor-proof-'));
  try {
    const file = path.join(dir, 'prova.mp4');
    const made = await input.runProof(
      input.ffmpegBin,
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=blue:s=64x64:d=1',
        '-frames:v',
        '1',
        '-y',
        file,
      ],
      { timeoutMs: input.timeoutMs },
    );
    if (made.timedOut) return fail(`sem resposta em ${limitText(input.timeoutMs)}`);
    if (made.code !== 0) return fail('o ffmpeg não gerou o MP4 de prova');
    const remaining = Math.max(1, input.timeoutMs - (Date.now() - startedAt));
    const read = await input.runProof(
      process.execPath,
      ['-e', READ_METADATA_SCRIPT, input.rendererPath, file],
      { timeoutMs: remaining, cwd: input.cwd },
    );
    return readOutcome(read, input.timeoutMs);
  } catch {
    return fail('a prova do compositor não chegou a rodar');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
