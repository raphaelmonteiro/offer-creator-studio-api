import { overrideEnv } from '../../../shared/testing/e2e-app';
import { useE2eHarness } from '../../../shared/testing/e2e-harness';
import { describeIfE2eDb } from '../../../shared/testing/e2e-test-db';
import {
  applySpotComposeSeed,
  SpotComposeSeed,
} from '../../../shared/testing/spot-compose-seed.testutil';
import { McEnabledGuard } from '../mc-enabled.guard';
import { clientCardCopy, withClientCard } from './domain/spot-compose-client-card.testutil';
import { composeBlock } from './domain/spot-compose-descriptor.testutil';
import { composeApi, seededDescriptor } from './spot-compose-e2e.testutil';
import { SPOT_COMPOSE_PROVIDERS } from './services/spot-compose.providers';
import { SpotComposeController } from './spot-compose.controller';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';

const FLAGS = {
  MC_ENABLED: 'true',
  MC_FORMATS: 'spot',
  MC_SPOT_COMPOSED_ENABLED: 'true',
};

/**
 * A cópia do card do cliente no vídeo de ofertas (change 64) sobre o app montado: guards, pipe global e SQL real. Só o
 * fluxo base; as bordas da cópia ficam nos specs de DTO, de estrutura e de serviço (`spot-compose-client-card*.spec.ts`).
 */
describeIfE2eDb('Compor a peça: card do cliente no estilo das ofertas (e2e)', () => {
  const h = useE2eHarness({
    controllers: [SpotComposeController],
    providers: [...SPOT_COMPOSE_PROVIDERS, McEnabledGuard, SpotComposedEnabledGuard],
  });
  let spot: SpotComposeSeed;
  let token: string;

  beforeAll(async () => {
    const restoreFlags = overrideEnv(FLAGS);
    h.onCleanup(async () => restoreFlags());
    spot = await applySpotComposeSeed(h.dataSource, {
      uploadsDir: h.uploadsDir,
      suffix: `cc${Date.now().toString(36)}`,
    });
    h.onCleanup(() => spot.cleanup());
    token = h.app.jwt.sign({ sub: spot.user.id, email: spot.user.email });
  });

  const { call, created, save } = composeApi(
    h,
    () => token,
    () => spot,
  );

  it('PUT com a cópia e GET devolvem a mesma style.clientCard, campo a campo, depois do SQL real', async () => {
    const draft = await created();
    const copy = clientCardCopy({
      snapshot: { theme: { chaveNova: { fundo: [1, 2] } }, fonts: { 'Anton:400': { w: 1 } } },
    });
    const document = withClientCard(seededDescriptor(spot), copy);

    const saved = await save(draft, { document });
    const reopened = (await call('get', `/drafts/${draft.id}`)).body.data;

    expect(saved.status).toBe(200);
    expect(composeBlock(saved.body.data.document, 'offers').style.clientCard).toEqual(copy);
    expect(composeBlock(reopened.document, 'offers').style.clientCard).toEqual(copy);
  });

  it('style.clientCard nulo é 400 no PUT e no reenvio, e o rascunho fica como estava', async () => {
    const draft = await created();
    const document = seededDescriptor(spot);
    (composeBlock(document, 'offers').style as unknown as Record<string, unknown>).clientCard =
      null;

    const first = await save(draft, { document });
    const again = await save(draft, { document });

    expect([first.status, again.status]).toEqual([400, 400]);
    const reopened = (await call('get', `/drafts/${draft.id}`)).body.data;
    expect(reopened.revision).toBe(draft.revision);
    expect(composeBlock(reopened.document, 'offers').style).not.toHaveProperty('clientCard');
  });
});
