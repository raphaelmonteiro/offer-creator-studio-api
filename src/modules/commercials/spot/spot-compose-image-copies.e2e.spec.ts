import { overrideEnv } from '../../../shared/testing/e2e-app';
import { useE2eHarness } from '../../../shared/testing/e2e-harness';
import { describeIfE2eDb } from '../../../shared/testing/e2e-test-db';
import {
  applySpotComposeSeed,
  SpotComposeSeed,
} from '../../../shared/testing/spot-compose-seed.testutil';
import { McEnabledGuard } from '../mc-enabled.guard';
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

/** Cópias de imagens do card no "Compor a peça" sobre o app montado: guards, pipe global e jsonb real (change 65, task 1.4). As bordas do campo ficam no spec do DTO. */
describeIfE2eDb('Compor a peça: cópias de imagens do card (e2e)', () => {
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
      suffix: `c${Date.now().toString(36)}`,
    });
    h.onCleanup(() => spot.cleanup());
    token = h.app.jwt.sign({ sub: spot.user.id, email: spot.user.email });
  });

  const { call, created, save } = composeApi(
    h,
    () => token,
    () => spot,
  );

  const cardsOf = (document: ReturnType<typeof seededDescriptor>) =>
    composeBlock(document, 'offers').cards;

  it('salva as cópias de dois cards, relê o campo igual e a ordem da fala continua a mesma', async () => {
    const draft = await created();
    const document = seededDescriptor(spot);
    const cards = cardsOf(document);
    cards[1].imageCopies = { count: 2 };
    cards[2].imageCopies = { count: 3, stacked: true };
    const spokenBefore = cards.map((card) => card.spokenOrder);

    const saved = await save(draft, { document });
    const reopened = (await call('get', `/drafts/${draft.id}`)).body.data;

    expect(saved.status).toBe(200);
    const reopenedCards = cardsOf(reopened.document);
    expect(reopenedCards.map((card) => card.imageCopies)).toEqual([
      undefined,
      { count: 2 },
      { count: 3, stacked: true },
      undefined,
      undefined,
      undefined,
    ]);
    expect(reopenedCards.map((card) => card.spokenOrder)).toEqual(spokenBefore);
    expect(reopened.revision).toBe(saved.body.data.revision);
  });

  it('o campo desconhecido dentro de imageCopies é 400 pelo pipe global e nada é gravado', async () => {
    const draft = await created();
    const document = seededDescriptor(spot);
    Object.assign(cardsOf(document)[0], { imageCopies: { count: 2, gap: 4 } });

    const refused = await save(draft, { document });
    const reopened = (await call('get', `/drafts/${draft.id}`)).body.data;

    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain('imageCopies');
    expect(reopened.revision).toBe(draft.revision);
    expect(JSON.stringify(reopened.document)).not.toContain('imageCopies');
  });
});
