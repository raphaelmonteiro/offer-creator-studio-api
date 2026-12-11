import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { resolveRemotionPackages } from './resolve-remotion-packages';

/**
 * Raiz falsa: `package.json` e, em `node_modules`, só os pacotes pedidos (cada um com um `main`).
 * A raiz é o caminho real da pasta temporária: o `require.resolve` devolve o caminho real, e no
 * macOS `os.tmpdir()` passa por `/var`, que é link para `/private/var`.
 */
function fakeRoot(installed: string[]): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remotion-root-')));
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"raiz"}');
  for (const name of installed) {
    const dir = path.join(root, 'node_modules', ...name.split('/'));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), `{"name":"${name}","main":"index.js"}`);
    fs.writeFileSync(path.join(dir, 'index.js'), 'module.exports = {};');
  }
  return root;
}

describe('resolveRemotionPackages', () => {
  const roots: string[] = [];
  const rootWith = (installed: string[]) => {
    const root = fakeRoot(installed);
    roots.push(root);
    return root;
  };

  afterAll(() => {
    for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
  });

  it('os dois presentes: devolve o caminho de cada um, a partir da raiz dada', () => {
    const root = rootWith(['@remotion/bundler', '@remotion/renderer']);
    expect(resolveRemotionPackages(root)).toEqual({
      ok: true,
      bundler: path.join(root, 'node_modules', '@remotion', 'bundler', 'index.js'),
      renderer: path.join(root, 'node_modules', '@remotion', 'renderer', 'index.js'),
    });
  });

  it('só o renderer ausente: o motivo nomeia o renderer', () => {
    const root = rootWith(['@remotion/bundler']);
    expect(resolveRemotionPackages(root)).toEqual({
      ok: false,
      pkg: '@remotion/renderer',
      reason: '@remotion/renderer: não encontrado',
    });
  });

  it('só o bundler ausente: o motivo nomeia o bundler', () => {
    const root = rootWith(['@remotion/renderer']);
    expect(resolveRemotionPackages(root)).toMatchObject({
      ok: false,
      pkg: '@remotion/bundler',
      reason: '@remotion/bundler: não encontrado',
    });
  });

  it('nenhum presente: o motivo é o do bundler, o primeiro da ordem', () => {
    const root = rootWith([]);
    expect(resolveRemotionPackages(root)).toMatchObject({
      ok: false,
      reason: '@remotion/bundler: não encontrado',
    });
  });

  it('o motivo não leva caminho de disco, Require stack nem o texto da mensagem do Node', () => {
    const root = rootWith([]);
    const result = resolveRemotionPackages(root);
    expect(result.ok).toBe(false);
    const reason = result.reason ?? '';
    expect(reason).not.toContain(root);
    expect(reason).not.toContain('Require stack');
    expect(reason).not.toContain('Cannot find module');
  });
});
