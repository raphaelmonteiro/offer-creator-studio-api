import { spawn } from 'node:child_process';

/** Limite de cada prova do preflight que roda código fora do worker (compositor, núcleo de templates). */
export const PROOF_TIMEOUT_MS = 20_000;

/** Quanto de cada saída a prova guarda (só serve para achar o nome de um sinal; nada vai ao health). */
const OUTPUT_LIMIT = 4_000;

export interface ProofProcessResult {
  /** Código de saída; `null` quando o processo foi encerrado por sinal ou nem chegou a subir. */
  code: number | null;
  /** Sinal que encerrou o processo (ex.: `SIGSEGV`), quando houve. */
  signal: string | null;
  /** O limite estourou e o grupo do processo foi encerrado. */
  timedOut: boolean;
  stdout: string;
  stderr: string;
}

export interface ProofProcessOptions {
  timeoutMs: number;
  cwd?: string;
}

/** Como o preflight roda um processo filho de prova; os testes entregam um executor simulado. */
export type ProofProcessRunner = (
  command: string,
  args: string[],
  options: ProofProcessOptions,
) => Promise<ProofProcessResult>;

function killGroup(pid: number | undefined): void {
  if (!pid) return;
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // grupo já encerrado
  }
}

/**
 * Roda `command` num processo FILHO, em grupo próprio, com limite de tempo, sem nunca lançar nem
 * deixar um erro de fluxo (`write EPIPE`) sem ouvinte: o Remotion já derrubou o worker por esse
 * caminho (`backend/Dockerfile`), então o que pode cair cai no filho. Ao estourar o limite, e de
 * novo quando o filho termina, encerra o GRUPO inteiro (o compositor é neto do processo da prova),
 * para não deixar processo órfão.
 */
export const runProofProcess: ProofProcessRunner = (command, args, options) =>
  new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    const child = spawn(command, args, {
      cwd: options.cwd,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const finish = (code: number | null, signal: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killGroup(child.pid);
      resolve({ code, signal, timedOut, stdout, stderr });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killGroup(child.pid);
    }, options.timeoutMs);
    timer.unref();
    child.stdout.on('data', (chunk: Buffer) => (stdout = (stdout + chunk).slice(-OUTPUT_LIMIT)));
    child.stderr.on('data', (chunk: Buffer) => (stderr = (stderr + chunk).slice(-OUTPUT_LIMIT)));
    child.stdout.on('error', () => undefined);
    child.stderr.on('error', () => undefined);
    child.on('error', () => finish(null, null));
    child.on('close', (code, signal) => finish(code, signal));
  });
