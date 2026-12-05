import * as fs from 'fs/promises';
import * as path from 'path';
import { overrideEnv } from '../../../shared/testing/e2e-app';
import { useE2eHarness } from '../../../shared/testing/e2e-harness';
import { describeIfE2eDb } from '../../../shared/testing/e2e-test-db';
import {
  applySpotComposeSeed,
  SpotComposeSeed,
} from '../../../shared/testing/spot-compose-seed.testutil';
import { McEnabledGuard } from '../mc-enabled.guard';
import { composeBlock } from './domain/spot-compose-descriptor.testutil';
import { SPOT_COMPOSE_PROVIDERS } from './services/spot-compose.providers';
import { composeApi, seededDescriptor, SPOT_COMPOSE_BASE } from './spot-compose-e2e.testutil';
import { SpotCharacterCutoutController } from './spot-character-cutout.controller';
import { SpotComposeController } from './spot-compose.controller';
import { SpotComposedEnabledGuard } from './spot-composed-enabled.guard';

const FLAGS = {
  MC_ENABLED: 'true',
  MC_FORMATS: 'spot',
  MC_SPOT_COMPOSED_ENABLED: 'true',
};

const codes = (issues: Array<{ code: string }>) => issues.map((issue) => issue.code);

/** O personagem do "Compor a peça" sobre o app montado: guards, pipe global, SQL real e cache em disco (change 61, task 1.13). */
describeIfE2eDb('Compor a peça: o personagem (e2e)', () => {
  const h = useE2eHarness({
    controllers: [SpotComposeController, SpotCharacterCutoutController],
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
  const preview = (kit: number, headers: Record<string, string> = {}) =>
    h
      .http()
      .get(`${SPOT_COMPOSE_BASE}/character-cutout`)
      .query({ kitId: spot.kits[kit].kitId, bibleVersion: 1 })
      .set({ Authorization: `Bearer ${token}`, ...headers });
  const onDisk = (url: string) => path.join(h.uploadsDir, url.replace(/^\/uploads\//, ''));

  it('sem token: 401; com o modo desligado: 404 SPOT_COMPOSED_DISABLED', async () => {
    const anonymous = await preview(0, { Authorization: '' });
    expect(anonymous.status).toBe(401);

    const restore = overrideEnv({ MC_SPOT_COMPOSED_ENABLED: 'false' });
    try {
      const off = await preview(0);
      expect(off.status).toBe(404);
      expect(off.body.error.code).toBe('SPOT_COMPOSED_DISABLED');
    } finally {
      restore();
    }
  });

  it('kitId que não é UUID: 400 BAD_REQUEST do filtro global, com a mensagem do campo (as outras bordas são do DTO)', async () => {
    const res = await h
      .http()
      .get(`${SPOT_COMPOSE_BASE}/character-cutout`)
      .query({ kitId: 'não-é-uuid', bibleVersion: 1 })
      .set({ Authorization: `Bearer ${token}` });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
    expect(res.body.error.details).toEqual([expect.stringContaining('kitId')]);
  });

  it('a prévia do kit da semente: figura com as medidas, PNG e JSON em disco, e a segunda chamada não os reescreve', async () => {
    const first = await preview(0);
    expect(first.status).toBe(200);
    const { url, width, height, neckRatio, bands } = first.body.data;
    expect(first.body.data).toMatchObject({ kitId: spot.kits[0].kitId, bibleVersion: 1 });
    expect(url).toMatch(/^\/uploads\/commercials\/spot-cutouts\/[0-9a-f]{64}\.png$/);
    expect(width).toBeGreaterThan(0);
    expect(height).toBeGreaterThan(0);
    expect(neckRatio).toBeGreaterThan(0);
    expect(bands).toHaveLength(100);

    const png = await fs.stat(onDisk(url));
    const json = await fs.stat(onDisk(url.replace(/\.png$/, '.json')));
    const second = await preview(0);
    expect(second.body.data).toEqual(first.body.data);
    expect((await fs.stat(onDisk(url))).mtimeMs).toBe(png.mtimeMs);
    expect((await fs.stat(onDisk(url.replace(/\.png$/, '.json')))).mtimeMs).toBe(json.mtimeMs);
  });

  it('kit de fundo que não é liso: 422 SPOT_CHARACTER_CUTOUT_FAILED, também na segunda chamada', async () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const res = await preview(1);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('SPOT_CHARACTER_CUTOUT_FAILED');
    }
  });

  it('salva um busto solto no meio da peça e lê a pendência SPOT_COMPOSE_CUT_LOOSE, que impede criar o vídeo', async () => {
    const draft = await created();
    const next = seededDescriptor(spot);
    Object.assign(composeBlock(next, 'character'), {
      framing: 'bust',
      rect: { x: 0.25, y: 0.2, w: 0.5, h: 0.42 },
      cut: { ratio: 0.6, touches: null },
    });

    const saved = await save(draft, { document: next });
    const reopened = (await call('get', `/drafts/${draft.id}`)).body.data;

    expect(saved.status).toBe(200);
    expect(codes(saved.body.data.issues)).toContain('SPOT_COMPOSE_CUT_LOOSE');
    expect(codes(reopened.issues)).toContain('SPOT_COMPOSE_CUT_LOOSE');
    expect(reopened.canCreate).toBe(false);
    expect(composeBlock(reopened.document, 'character')).toMatchObject({
      framing: 'bust',
      cut: { ratio: 0.6, touches: null },
    });
  });

  it('um busto com largura de 0,15: 422 SPOT_COMPOSE_CHARACTER_TOO_SMALL, sem gravar', async () => {
    const draft = await created();
    const next = seededDescriptor(spot);
    Object.assign(composeBlock(next, 'character'), {
      framing: 'bust',
      rect: { x: 0.25, y: 0.2, w: 0.15, h: 0.12 },
      cut: { ratio: 0.6, touches: { kind: 'piece_edge', edge: 'top' } },
    });

    const refused = await save(draft, { document: next });
    const reopened = (await call('get', `/drafts/${draft.id}`)).body.data;

    expect(refused.status).toBe(422);
    expect(refused.body.error.code).toBe('SPOT_COMPOSE_CHARACTER_TOO_SMALL');
    expect(reopened.revision).toBe(draft.revision);
    expect(composeBlock(reopened.document, 'character').framing).toBe('full');
  });
});
