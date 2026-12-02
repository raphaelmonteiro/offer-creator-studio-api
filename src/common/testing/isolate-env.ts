/**
 * Isola o `process.env` de um bloco de testes (hermético): antes de cada teste apaga toda variável
 * que começa com um dos prefixos `clear` e aplica `set` (valor `undefined` apaga); depois de cada
 * teste restaura exatamente o que havia. Chame no topo do `describe`, antes dos `beforeEach` do spec.
 */
export function isolateEnv(options: {
  clear?: string[];
  set?: Record<string, string | undefined>;
}): void {
  let saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    saved = { ...process.env };
    for (const key of Object.keys(process.env)) {
      if (options.clear?.some((prefix) => key.startsWith(prefix))) delete process.env[key];
    }
    for (const [key, value] of Object.entries(options.set ?? {})) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  afterEach(() => {
    for (const key of Object.keys(process.env)) {
      if (!(key in saved)) delete process.env[key];
    }
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}
