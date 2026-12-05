import { overrideEnv } from '../../../shared/testing/e2e-app';
import { useE2eHarness } from '../../../shared/testing/e2e-harness';
import { describeIfE2eDb } from '../../../shared/testing/e2e-test-db';
import {
  applySpotComposeSeed,
  SpotComposeSeed,
} from '../../../shared/testing/spot-compose-seed.testutil';
import { In } from 'typeorm';
import { GalleryImage } from '../../gallery/entities/gallery-image.entity';
import { McEnabledGuard } from '../mc-enabled.guard';
import { composeBlock } from './domain/spot-compose-descriptor.testutil';
import { composeApi } from './spot-compose-e2e.testutil';
import { seededSpeechExample } from './spot-compose-speech-seeded.testutil';
import { SPOT_COMPOSE_PROVIDERS } from './services/spot-compose.providers';
import { SpotComposeController } from './spot-compose.controller';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';

const FLAGS = {
  MC_ENABLED: 'true',
  MC_FORMATS: 'spot',
  MC_SPOT_COMPOSED_ENABLED: 'true',
};

const codes = (issues: Array<{ code: string }>) => issues.map((issue) => issue.code);

/** Lista e fala do "Compor a peça" sobre o app montado: guards, pipe global e SQL real (change 60, task 1.8). */
describeIfE2eDb('Compor a peça: ofertas e fala (e2e)', () => {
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
      suffix: `s${Date.now().toString(36)}`,
    });
    h.onCleanup(() => spot.cleanup());
    token = h.app.jwt.sign({ sub: spot.user.id, email: spot.user.email });
  });

  const { call, created, save } = composeApi(
    h,
    () => token,
    () => spot,
  );

  it('a peça de exemplo salva com a fala de 31,3 s e a pendência de duração, e reabre igual; conferir não grava', async () => {
    const draft = await created();
    const document = seededSpeechExample(spot);

    const saved = await save(draft, { document });
    const reopened = (await call('get', `/drafts/${draft.id}`)).body.data;
    const checked = await call('post', '/validate', { document });

    expect(saved.status).toBe(200);
    expect(saved.body.data.speech).toEqual({
      estimatedS: 31.3,
      minS: expect.any(Number),
      maxS: expect.any(Number),
    });
    expect(saved.body.data.issues).toEqual([
      {
        code: 'SPOT_DURATION_OUT_OF_RANGE',
        part: 3,
        blockId: composeBlock(document, 'offers').id,
        elementId: null,
        field: 'speech',
        message: expect.stringContaining('A fala ficou com mais de'),
        blocksCreate: true,
      },
    ]);
    expect(saved.body.data.canCreate).toBe(false);
    expect(reopened).toMatchObject({ revision: 2, speech: saved.body.data.speech });
    expect(reopened.issues).toEqual(saved.body.data.issues);
    expect(checked.status).toBe(200);
    expect(checked.body.data.speech).toEqual(saved.body.data.speech);
    expect(codes(checked.body.data.issues)).toEqual(['SPOT_DURATION_OUT_OF_RANGE']);
    expect((await call('get', `/drafts/${draft.id}`)).body.data.revision).toBe(2);
  });

  it('a leitura da peça de exemplo traz galleryImageUrls com o url de gallery_images de cada foto, e nenhum endereço em document (D-28)', async () => {
    const draft = await created();
    const document = seededSpeechExample(spot);
    await save(draft, { document });
    const ids = composeBlock(document, 'offers').cards.map((card) => card.galleryImageId);
    const rows = await h.dataSource.getRepository(GalleryImage).findBy({ id: In(ids) });

    const reopened = (await call('get', `/drafts/${draft.id}`)).body.data;

    expect(rows).toHaveLength(new Set(ids).size);
    expect(reopened.galleryImageUrls).toEqual(Object.fromEntries(rows.map((r) => [r.id, r.url])));
    expect(JSON.stringify(reopened.document)).not.toContain('/gallery/');
  });

  it('card sobre outro card: a pendência fica no de baixo e bloqueia; afastar e salvar tira a pendência', async () => {
    const draft = await created();
    const covering = seededSpeechExample(spot);
    const cards = composeBlock(covering, 'offers').cards;
    const above = cards[5];
    const originalRect = { ...above.rect };
    above.rect = { ...originalRect, y: 0.36 };

    const covered = await save(draft, { document: covering });
    expect(covered.status).toBe(200);
    expect(covered.body.data.issues).toContainEqual({
      code: 'SPOT_COMPOSE_CARD_COVERED',
      part: 3,
      blockId: composeBlock(covering, 'offers').id,
      elementId: cards[2].id,
      field: null,
      message: `O card "${cards[2].name}" está embaixo do card "${above.name}". Afaste os cards para criar o vídeo.`,
      blocksCreate: true,
    });
    expect(covered.body.data.canCreate).toBe(false);

    above.rect = originalRect;
    const apart = await save(covered.body.data, { document: covering });
    expect(apart.status).toBe(200);
    expect(codes(apart.body.data.issues)).not.toContain('SPOT_COMPOSE_CARD_COVERED');
    const reopened = (await call('get', `/drafts/${draft.id}`)).body.data;
    expect(codes(reopened.issues)).not.toContain('SPOT_COMPOSE_CARD_COVERED');
  });
});
