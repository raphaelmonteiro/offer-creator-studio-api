import { runProofProcess } from './run-proof-process';

const node = (script: string, timeoutMs = 10_000) =>
  runProofProcess(process.execPath, ['-e', script], { timeoutMs });

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** O SIGKILL chega na hora, mas o núcleo leva alguns ms para tirar o processo da tabela. */
async function dies(pid: number): Promise<boolean> {
  for (let i = 0; i < 50; i += 1) {
    if (!alive(pid)) return true;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return false;
}

describe('runProofProcess', () => {
  it('saída zero: devolve o código e o que o filho escreveu', async () => {
    const result = await node('process.stdout.write(\'{"width":64}\')');
    expect(result).toMatchObject({
      code: 0,
      signal: null,
      timedOut: false,
      stdout: '{"width":64}',
    });
  });

  it('saída diferente de zero: devolve o código e a saída de erro, sem lançar', async () => {
    const result = await node("console.error('quebrou'); process.exit(3)");
    expect(result).toMatchObject({ code: 3, timedOut: false });
    expect(result.stderr).toContain('quebrou');
  });

  it('encerrado por sinal: devolve o nome do sinal', async () => {
    const result = await node("process.kill(process.pid, 'SIGTERM')");
    expect(result).toMatchObject({ code: null, signal: 'SIGTERM', timedOut: false });
  });

  it('comando que não existe: resolve com code null em vez de lançar ou derrubar o processo', async () => {
    const result = await runProofProcess('/nao/existe/binario', [], { timeoutMs: 1_000 });
    expect(result).toMatchObject({ code: null, signal: null, timedOut: false });
  });

  it('estouro do limite: marca timedOut e encerra o filho e o neto, sem órfão', async () => {
    const script =
      "const c = require('child_process').spawn('sleep', ['60'], { stdio: 'ignore' });" +
      "console.log(process.pid + ' ' + c.pid); setInterval(() => {}, 1000);";
    const result = await node(script, 400);
    expect(result.timedOut).toBe(true);
    const [child, grandchild] = result.stdout.trim().split(' ').map(Number);
    expect(child).toBeGreaterThan(0);
    expect(grandchild).toBeGreaterThan(0);
    expect(await dies(child)).toBe(true);
    expect(await dies(grandchild)).toBe(true);
  });

  it('filho que sai deixando um neto vivo: o neto também é encerrado', async () => {
    const script =
      "const c = require('child_process').spawn('sleep', ['60'], { stdio: 'ignore' });" +
      'console.log(c.pid); process.exit(0);';
    const result = await node(script);
    expect(result).toMatchObject({ code: 0, timedOut: false });
    expect(await dies(Number(result.stdout.trim()))).toBe(true);
  });
});
