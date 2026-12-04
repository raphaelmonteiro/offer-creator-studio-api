import { MODULE_METADATA } from '@nestjs/common/constants';
import { CommercialsModule } from './commercials.module';
import { SPOT_COMPOSE_BACKGROUND_PROVIDERS } from './spot/services/spot-compose-background.providers';
import { SPOT_COMPOSE_PROVIDERS } from './spot/services/spot-compose.providers';

const providersOf = (): unknown[] =>
  Reflect.getMetadata(MODULE_METADATA.PROVIDERS, CommercialsModule);

describe('CommercialsModule: o fundo por IA do Compor a peça (change 58)', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('espalha as duas listas do spot e não repete o que elas já trazem', () => {
    const providers = providersOf();

    for (const provider of [...SPOT_COMPOSE_PROVIDERS, ...SPOT_COMPOSE_BACKGROUND_PROVIDERS]) {
      expect(providers.filter((item) => item === provider)).toHaveLength(1);
    }
    expect(providers).toHaveLength(new Set(providers).size);
  });

  it('o que precisa da fila, do ledger e do provedor de imagem fica fora de SPOT_COMPOSE_PROVIDERS, que a suíte e2e da 56 monta sem eles', () => {
    for (const provider of SPOT_COMPOSE_BACKGROUND_PROVIDERS) {
      expect(SPOT_COMPOSE_PROVIDERS).not.toContain(provider);
    }
  });

  it('Módulo desligado não valida as variáveis do fundo: sem MC_ENABLED o boot passa, mesmo com as duas mal escritas', async () => {
    process.env.MC_ENABLED = 'false';
    process.env.MC_SPOT_BACKGROUND_PROVIDER = 'openai';
    process.env.MC_SPOT_BACKGROUND_ESTIMATE_USD = 'abc';

    await expect(CommercialsModule.prototype.onModuleInit.call({})).resolves.toBeUndefined();
  });

  it('com MC_ENABLED=true as mesmas variáveis derrubam o boot', async () => {
    process.env.MC_ENABLED = 'true';
    process.env.MC_FORMATS = 'spot';
    process.env.MC_SPOT_BACKGROUND_PROVIDER = 'openai';

    await expect(CommercialsModule.prototype.onModuleInit.call({})).rejects.toThrow(
      /MC_SPOT_BACKGROUND_PROVIDER/,
    );
  });
});
