import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { proveRemotionCompositor } from './prove-remotion-compositor';
import { ProofProcessResult, ProofProcessRunner, runProofProcess } from './run-proof-process';

const done = (over: Partial<ProofProcessResult> = {}): ProofProcessResult => ({
  code: 0,
  signal: null,
  timedOut: false,
  stdout: '',
  stderr: '',
  ...over,
});
const size64 = done({ stdout: '{"width":64,"height":64}' });

interface Calls {
  file: string;
  commands: Array<{ command: string; timeoutMs: number }>;
}

/** Executor simulado: o "ffmpeg" grava o arquivo pedido, o "node" devolve o resultado do caso. */
function fakeRunner(read: ProofProcessResult | Error, made: ProofProcessResult = done()) {
  const calls: Calls = { file: '', commands: [] };
  const runner: ProofProcessRunner = async (command, args, options) => {
    calls.commands.push({ command, timeoutMs: options.timeoutMs });
    if (command === 'ffmpeg-falso') {
      calls.file = args[args.length - 1];
      fs.writeFileSync(calls.file, 'mp4');
      return made;
    }
    if (read instanceof Error) throw read;
    return read;
  };
  return { runner, calls };
}

const prove = (runProof: ProofProcessRunner, timeoutMs = 20_000) =>
  proveRemotionCompositor({
    ffmpegBin: 'ffmpeg-falso',
    rendererPath: '/renderer',
    cwd: process.cwd(),
    timeoutMs,
    runProof,
  });

/** Spec render-preflight — "Compositor do Remotion provado no worker". */
describe('proveRemotionCompositor', () => {
  it('compositor que roda: os metadados voltam com a largura e a altura gravadas', async () => {
    const { runner } = fakeRunner(size64);
    await expect(prove(runner)).resolves.toEqual({ ok: true });
  });

  it('o ffmpeg do worker gera o MP4 e o filho lê o MESMO arquivo, com o renderer resolvido', async () => {
    const { runner, calls } = fakeRunner(size64);
    const args: string[][] = [];
    await prove(async (command, a, o) => {
      args.push(a);
      return runner(command, a, o);
    });
    expect(args[1].slice(-2)).toEqual(['/renderer', calls.file]);
    expect(calls.file).toMatch(/prova\.mp4$/);
  });

  it('compositor que cai com sinal: o motivo traz o sinal', async () => {
    const { runner } = fakeRunner(done({ code: null, signal: 'SIGSEGV' }));
    await expect(prove(runner)).resolves.toEqual({
      ok: false,
      detail: 'o compositor encerrou com o sinal SIGSEGV',
    });
  });

  it('sinal que só aparece na saída de erro do filho (o Remotion o relata e sai com 1)', async () => {
    const { runner } = fakeRunner(
      done({ code: 1, stderr: 'Compositor exited with signal SIGSEGV' }),
    );
    await expect(prove(runner)).resolves.toMatchObject({
      detail: 'o compositor encerrou com o sinal SIGSEGV',
    });
  });

  it('saída diferente de zero: o motivo traz o código real', async () => {
    const { runner } = fakeRunner(done({ code: 7, stderr: 'erro em /app/node_modules/x' }));
    const proof = await prove(runner);
    expect(proof).toEqual({ ok: false, detail: 'o compositor saiu com código 7' });
    expect(proof.detail).not.toContain('/app');
  });

  it('código do compositor na saída de erro do filho (que sai com 2): o motivo traz o código do compositor', async () => {
    const { runner } = fakeRunner(
      done({ code: 2, stderr: 'Compositor exited with code 1: falhou em /app/x' }),
    );
    const proof = await prove(runner);
    expect(proof).toEqual({ ok: false, detail: 'o compositor saiu com código 1' });
  });

  it('filho que morre com write EPIPE: vira motivo e não lança', async () => {
    const { runner } = fakeRunner(
      done({ code: 1, stderr: 'Error: write EPIPE\n    at /app/x.js' }),
    );
    await expect(prove(runner)).resolves.toEqual({
      ok: false,
      detail: 'o compositor saiu com código 1',
    });
  });

  it('metadados com outras medidas: o compositor não leu o MP4 de prova', async () => {
    const { runner } = fakeRunner(done({ stdout: '{"width":0,"height":0}' }));
    await expect(prove(runner)).resolves.toMatchObject({ ok: false });
    const mute = fakeRunner(done({ stdout: 'não é json' }));
    await expect(prove(mute.runner)).resolves.toMatchObject({ ok: false });
  });

  it('estouro do limite: o motivo diz o limite, em segundos ou em milissegundos', async () => {
    const { runner } = fakeRunner(done({ code: null, signal: 'SIGKILL', timedOut: true }));
    await expect(prove(runner)).resolves.toEqual({ ok: false, detail: 'sem resposta em 20 s' });
    await expect(prove(runner, 1)).resolves.toEqual({ ok: false, detail: 'sem resposta em 1 ms' });
  });

  it('o limite vale para a prova inteira: a leitura recebe o que sobrou, nunca mais que o total', async () => {
    const { runner, calls } = fakeRunner(size64);
    await prove(runner, 5_000);
    expect(calls.commands[0].timeoutMs).toBe(5_000);
    expect(calls.commands[1].timeoutMs).toBeGreaterThan(0);
    expect(calls.commands[1].timeoutMs).toBeLessThanOrEqual(5_000);
  });

  it('ffmpeg que não gera o MP4: o motivo fica no ffmpeg e a leitura nem começa', async () => {
    const { runner, calls } = fakeRunner(size64, done({ code: 1 }));
    await expect(prove(runner)).resolves.toEqual({
      ok: false,
      detail: 'o ffmpeg não gerou o MP4 de prova',
    });
    expect(calls.commands).toHaveLength(1);
  });

  it.each([
    ['sucesso', size64],
    ['falha', done({ code: 1 })],
    ['limite', done({ code: null, signal: 'SIGKILL', timedOut: true })],
    ['executor que lança', new Error('spawn travou')],
  ])('o MP4 temporário é apagado no desfecho: %s', async (_nome, read) => {
    const { runner, calls } = fakeRunner(read);
    await prove(runner);
    expect(calls.file).not.toBe('');
    expect(fs.existsSync(calls.file)).toBe(false);
    expect(fs.existsSync(path.dirname(calls.file))).toBe(false);
  });
});

/** Com processos de verdade (executor real) e um `@remotion/renderer` de mentira. */
describe('proveRemotionCompositor com o executor real', () => {
  let dir: string;
  const pids = path.join(os.tmpdir(), `proof-pids-${process.pid}.txt`);

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-real-'));
    fs.writeFileSync(
      path.join(dir, 'ffmpeg.sh'),
      '#!/bin/sh\nfor a; do f="$a"; done\necho mp4 > "$f"\n',
      { mode: 0o755 },
    );
  });
  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(pids, { force: true });
  });

  const rendererStub = (body: string) => {
    const file = path.join(dir, `renderer-${Math.random().toString(36).slice(2)}.js`);
    fs.writeFileSync(file, body);
    return file;
  };
  const proveReal = (renderer: string, timeoutMs = 10_000) =>
    proveRemotionCompositor({
      ffmpegBin: path.join(dir, 'ffmpeg.sh'),
      rendererPath: renderer,
      cwd: dir,
      timeoutMs,
      runProof: runProofProcess,
    });

  it('renderer que lê o vídeo: a prova passa de ponta a ponta', async () => {
    const renderer = rendererStub(
      'exports.getVideoMetadata = async () => ({ width: 64, height: 64 });',
    );
    await expect(proveReal(renderer)).resolves.toEqual({ ok: true });
  });

  it('renderer que rejeita com a mensagem do Remotion para o sinal (o musl do Alpine): o motivo traz o sinal', async () => {
    const renderer = rendererStub(
      "exports.getVideoMetadata = () => Promise.reject(new Error('Compositor exited with signal SIGSEGV em /app/node_modules/x'));",
    );
    const proof = await proveReal(renderer);
    expect(proof).toEqual({ ok: false, detail: 'o compositor encerrou com o sinal SIGSEGV' });
  });

  it('renderer que rejeita com o código do compositor: o motivo traz o código real, não o do filho', async () => {
    const renderer = rendererStub(
      "exports.getVideoMetadata = () => Promise.reject(new Error('Compositor exited with code 1: falhou ao abrir /app/node_modules/x'));",
    );
    const proof = await proveReal(renderer);
    expect(proof).toEqual({ ok: false, detail: 'o compositor saiu com código 1' });
  });

  it('renderer que lança write EPIPE fora de promessa: o filho morre e a prova só devolve o motivo', async () => {
    const renderer = rendererStub(
      "exports.getVideoMetadata = () => { setImmediate(() => { throw Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }); }); return new Promise(() => {}); };",
    );
    await expect(proveReal(renderer)).resolves.toEqual({
      ok: false,
      detail: 'o compositor saiu com código 1',
    });
  });

  it('renderer que trava: estoura o limite e encerra o filho e o compositor que ele abriu', async () => {
    const renderer = rendererStub(
      `const c = require('child_process').spawn('sleep', ['60'], { stdio: 'ignore' });` +
        `require('fs').writeFileSync(${JSON.stringify(pids)}, process.pid + ' ' + c.pid);` +
        'exports.getVideoMetadata = () => new Promise(() => {});',
    );
    await expect(proveReal(renderer, 1_500)).resolves.toEqual({
      ok: false,
      detail: 'sem resposta em 1500 ms',
    });
    const [child, grandchild] = fs.readFileSync(pids, 'utf8').split(' ').map(Number);
    for (const pid of [child, grandchild]) {
      let alive = true;
      for (let i = 0; i < 50 && alive; i += 1) {
        try {
          process.kill(pid, 0);
          await new Promise((resolve) => setTimeout(resolve, 20));
        } catch {
          alive = false;
        }
      }
      expect(alive).toBe(false);
    }
  });
});
