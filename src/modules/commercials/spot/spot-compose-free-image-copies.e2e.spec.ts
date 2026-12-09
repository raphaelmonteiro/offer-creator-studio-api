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

/** Seis cópias e cópias soltas do card no "Compor a peça" sobre o app montado: guards, pipe global e jsonb real (change 66, task 1.4). As bordas do campo ficam nos specs do DTO. */
describeIfE2eDb('Compor a peça: seis cópias e cópias soltas do card (e2e)', () => {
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
      suffix: `p${Date.now().toString(36)}`,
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

  it('salva seis cópias com cópias soltas em dois cards, relê o campo igual e a ordem da fala continua a mesma', async () => {
    const draft = await created();
    const document = seededDescriptor(spot);
    const cards = cardsOf(document);
    cards[1].imageCopies = {
      count: 6,
      stacked: true,
      placed: [
        { index: 0, x: 0.05, y: 0.05, w: 0.3 },
        { index: 5, x: 0.6, y: 0.65, w: 0.35 },
      ],
    };
    cards[2].imageCopies = { count: 3, placed: [{ index: 1, x: 0.55, y: 0.6, w: 0.35 }] };
    const spokenBefore = cards.map((card) => card.spokenOrder);

    const saved = await save(draft, { document });
    const reopened = (await call('get', `/drafts/${draft.id}`)).body.data;

    expect(saved.status).toBe(200);
    const reopenedCards = cardsOf(reopened.document);
    expect(reopenedCards.map((card) => card.imageCopies)).toEqual([
      undefined,
      {
        count: 6,
        stacked: true,
        placed: [
          { index: 0, x: 0.05, y: 0.05, w: 0.3 },
          { index: 5, x: 0.6, y: 0.65, w: 0.35 },
        ],
      },
      { count: 3, placed: [{ index: 1, x: 0.55, y: 0.6, w: 0.35 }] },
      undefined,
      undefined,
      undefined,
    ]);
    expect(reopenedCards.map((card) => card.spokenOrder)).toEqual(spokenBefore);
    expect(reopened.revision).toBe(saved.body.data.revision);
  });

  it('uma cópia solta que passa da borda direita é 400 pelo pipe global e nada é gravado', async () => {
    const draft = await created();
    const document = seededDescriptor(spot);
    cardsOf(document)[0].imageCopies = {
      count: 3,
      placed: [{ index: 1, x: 0.7, y: 0.1, w: 0.4 }],
    };

    const refused = await save(draft, { document });
    const reopened = (await call('get', `/drafts/${draft.id}`)).body.data;

    expect(refused.status).toBe(400);
    expect(JSON.stringify(refused.body)).toContain('imageCopies.placed.0.w');
    expect(reopened.revision).toBe(draft.revision);
    expect(JSON.stringify(reopened.document)).not.toContain('imageCopies');
  });
});
