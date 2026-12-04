import { randomUUID } from 'crypto';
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

const codes = (issues: Array<{ code: string }>) => issues.map((issue) => issue.code);

/** Topo e rodapé do "Compor a peça" sobre o app montado: guards, pipe global e SQL real (change 59, task 1.3). */
describeIfE2eDb('Compor a peça: topo e rodapé (e2e)', () => {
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
      suffix: `h${Date.now().toString(36)}`,
    });
    h.onCleanup(() => spot.cleanup());
    token = h.app.jwt.sign({ sub: spot.user.id, email: spot.user.email });
  });

  const { call, created, save } = composeApi(
    h,
    () => token,
    () => spot,
  );
  const draftCount = async () =>
    Number(
      (
        await h.dataSource.query(
          `SELECT count(*) FROM mc_spot_compose_drafts WHERE "userId" = $1`,
          [spot.user.id],
        )
      )[0].count,
    );

  it('salva o topo e o rodapé das pranchas com o Mercado Bom Preço e lê igual, com o alinhamento', async () => {
    const draft = await created();
    const next = seededDescriptor(spot);
    const header = composeBlock(next, 'header');
    const footer = composeBlock(next, 'footer');
    Object.assign(header.elements[1], { align: 'center', size: 'G' });
    footer.elements.forEach((element) => {
      if (element.kind === 'phone')
        Object.assign(element, { text: '(11) 3333-4444', visible: true });
      if (element.kind === 'validity') Object.assign(element, { align: 'right' });
    });

    const saved = await save(draft, { document: next });
    const reopened = (await call('get', `/drafts/${draft.id}`)).body.data;

    expect(saved.status).toBe(200);
    expect(saved.body.data.issues).toEqual([]);
    expect(composeBlock(reopened.document, 'header')).toEqual(header);
    expect(composeBlock(reopened.document, 'footer')).toEqual(footer);
    expect(composeBlock(reopened.document, 'header').elements[1]).toMatchObject({
      align: 'center',
    });
    expect(reopened).toMatchObject({ canCreate: true, issues: [] });
  });

  it('cliente sem logo: salva e devolve SPOT_COMPOSE_CLIENT_NO_LOGO; o logo que sai do cadastro depois aparece na leitura', async () => {
    const withoutLogo = seededDescriptor(spot);
    withoutLogo.clientId = spot.clients[1].id;
    const noLogoDraft = await save(await created(), { document: withoutLogo });
    expect(noLogoDraft.status).toBe(200);
    expect(noLogoDraft.body.data.issues).toEqual([
      expect.objectContaining({
        code: 'SPOT_COMPOSE_CLIENT_NO_LOGO',
        part: 2,
        field: 'clientId',
        message: 'O cliente não tem logo cadastrado. Escolha outro cliente ou esconda o logo.',
        blocksCreate: true,
      }),
    ]);
    expect(noLogoDraft.body.data.canCreate).toBe(false);

    const draft = await created();
    const logoUrl = spot.clients[0].logoUrl;
    await h.dataSource.query(`UPDATE clients SET "logoUrl" = NULL WHERE id = $1`, [
      spot.clients[0].id,
    ]);
    try {
      const reopened = await call('get', `/drafts/${draft.id}`);
      expect(reopened.status).toBe(200);
      expect(codes(reopened.body.data.issues)).toEqual(['SPOT_COMPOSE_CLIENT_NO_LOGO']);
    } finally {
      await h.dataSource.query(`UPDATE clients SET "logoUrl" = $2 WHERE id = $1`, [
        spot.clients[0].id,
        logoUrl,
      ]);
    }
  });

  it('POST /validate com o slogan vazio traz SPOT_COMPOSE_TEXT_EMPTY e não grava', async () => {
    const before = await draftCount();
    const document = seededDescriptor(spot);
    Object.assign(composeBlock(document, 'header').elements[1], { text: '' });

    const result = await call('post', '/validate', { document });

    expect(result.status).toBe(200);
    expect(result.body.data.issues).toEqual([
      expect.objectContaining({
        code: 'SPOT_COMPOSE_TEXT_EMPTY',
        part: 2,
        field: 'text',
        message: 'O slogan está vazio. Escreva o slogan ou esconda o slogan.',
      }),
    ]);
    expect(result.body.data.canCreate).toBe(false);
    expect(await draftCount()).toBe(before);
  });

  it('o slogan com quebra de linha é 400 SPOT_COMPOSE_DOCUMENT_INVALID com o caminho, e nada é gravado', async () => {
    const draft = await created();
    const document = seededDescriptor(spot);
    Object.assign(composeBlock(document, 'header').elements[1], {
      text: 'Ofertas que\ncabem no bolso',
    });

    const refused = await save(draft, { document, mutationId: randomUUID() });

    expect(refused.status).toBe(400);
    expect(refused.body.error).toMatchObject({
      code: 'SPOT_COMPOSE_DOCUMENT_INVALID',
      message: 'O texto não pode ter quebra de linha.',
      details: { path: 'blocks[1].elements[1].text' },
    });
    const kept = (await call('get', `/drafts/${draft.id}`)).body.data;
    expect(kept.revision).toBe(draft.revision);
  });
});
