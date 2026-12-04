import { NotFoundException } from '@nestjs/common';
import { McCharacterKit } from '../../entities/mc-character-kit.entity';
import { analyzeFigure } from '../domain/spot-character-figure';
import { descriptorWithCharacter, FARMER_MASK } from '../domain/spot-character-rules.testutil';
import { composeConfigFixture } from '../domain/spot-compose-rules.testutil';
import type { SpotComposeRect } from '../domain/spot-compose-descriptor';
import type { McCharacterBibleVersion } from '../entities/mc-character-bible-version.entity';
import { SpotComposeCharacterContextLoader } from './spot-compose-character-context.loader';
import { SpotComposeEvaluationService } from './spot-compose-evaluation.service';
import { SpotComposeKitRefCheck } from './spot-compose-kit-ref.check';
import type { SpotCharacterCutout } from './spot-character-cutout.service';

const USER = 'u1';
const rect = (x: number, y: number, w: number, h: number): SpotComposeRect => ({ x, y, w, h });

/** O salvamento de um rascunho com o personagem: o carregador e a checagem de kit reais, o recorte e o banco simulados. */
function world(opts: { kit?: boolean; cutout?: SpotCharacterCutout } = {}) {
  const { kit = true } = opts;
  const figure = analyzeFigure(FARMER_MASK);
  const cutout: SpotCharacterCutout = opts.cutout ?? {
    ok: true,
    hash: 'h',
    url: '/u/h.png',
    figure,
  };
  const dataSource = {
    getRepository: (entity: unknown) => ({
      findOneBy: async () =>
        entity === McCharacterKit
          ? kit
            ? { id: 'k', userId: USER }
            : null
          : ({ status: 'approved', masterViewAssetId: 'm' } as Partial<McCharacterBibleVersion>),
    }),
  };
  const loader = new SpotComposeCharacterContextLoader(
    dataSource as never,
    { resolve: async () => cutout, maskOf: async () => FARMER_MASK } as never,
  );
  const service = new SpotComposeEvaluationService(
    [loader],
    [new SpotComposeKitRefCheck(dataSource as never)],
  );
  return (document: ReturnType<typeof descriptorWithCharacter>) =>
    service.assertValid({
      userId: USER,
      draftId: null,
      document,
      saved: null,
      config: composeConfigFixture(),
    });
}

describe('salvar e conferir com o personagem (regras 422 da 61 pelo carregador)', () => {
  it('busto com rect.w 0,15: 422 SPOT_COMPOSE_CHARACTER_TOO_SMALL', async () => {
    await expect(
      world()(descriptorWithCharacter('bust', rect(0.3, 0.5, 0.15, 0.3), 0.44)),
    ).rejects.toMatchObject({
      code: 'SPOT_COMPOSE_CHARACTER_TOO_SMALL',
      details: { minPct: 18 },
    });
  });

  it('cortado na borda com rect.h 0,15: 422 SPOT_COMPOSE_CHARACTER_TOO_SMALL', async () => {
    await expect(
      world()(descriptorWithCharacter('edge_cut', rect(0.3, 0.9, 0.3, 0.15))),
    ).rejects.toMatchObject({
      code: 'SPOT_COMPOSE_CHARACTER_TOO_SMALL',
    });
  });

  it('busto do Fazendeiro com a linha em 0,15: 422 SPOT_COMPOSE_CUT_ON_FACE com minRatio 0,25', async () => {
    await expect(
      world()(descriptorWithCharacter('bust', rect(0.1, 0.1, 0.5, 0.4), 0.15)),
    ).rejects.toMatchObject({
      code: 'SPOT_COMPOSE_CUT_ON_FACE',
      details: { minRatio: 0.25 },
    });
  });

  it('rosto acima da borda de cima: 422 SPOT_COMPOSE_OUT_OF_FRAME com a mensagem do rosto', async () => {
    await expect(
      world()(descriptorWithCharacter('full', rect(0.3, -0.1, 0.2, 0.4))),
    ).rejects.toMatchObject({
      code: 'SPOT_COMPOSE_OUT_OF_FRAME',
      message: 'O rosto do personagem precisa ficar dentro da peça: traga-o para dentro.',
    });
  });

  it('um busto válido passa e devolve o contexto com o personagem', async () => {
    const loaded = await world()(descriptorWithCharacter('bust', rect(0.1, 0.1, 0.5, 0.4), 0.44));
    expect(loaded.character).toMatchObject({
      kitId: expect.any(String),
      cutout: { ok: true, neckRatio: 0.22 },
    });
  });

  it('recorte em falha: só o piso de 18 % (a linha sobre o rosto passa, o busto pequeno não)', async () => {
    const failed = world({ cutout: { ok: false, reason: 'BODY_TILE_BORDER_NOT_UNIFORM' } });
    const loaded = await failed(descriptorWithCharacter('bust', rect(0.1, 0.1, 0.5, 0.4), 0.15));
    expect(loaded.character.cutout).toEqual({ ok: false, reason: 'BODY_TILE_BORDER_NOT_UNIFORM' });
    await expect(
      failed(descriptorWithCharacter('bust', rect(0.3, 0.5, 0.17, 0.3), 0.44)),
    ).rejects.toMatchObject({
      code: 'SPOT_COMPOSE_CHARACTER_TOO_SMALL',
    });
  });

  it('kit apagado: character null, nenhuma regra da 61 responde, e a resposta é o 404 BIBLE_NOT_FOUND da referência da 56', async () => {
    const error: NotFoundException = await world({ kit: false })(
      descriptorWithCharacter('bust', rect(0.3, 0.5, 0.05, 0.3), 0.1),
    ).catch((e) => e);
    expect(error).toBeInstanceOf(NotFoundException);
    expect(error.getResponse()).toMatchObject({ code: 'BIBLE_NOT_FOUND' });
  });
});
