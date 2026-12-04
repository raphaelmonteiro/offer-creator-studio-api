import { HttpException } from '@nestjs/common';
import { COMPOSE_IDS } from '../domain/spot-compose-descriptor.testutil';
import { SpotRuleError } from '../domain/spot-errors';
import { httpFailure, USER } from './spot-compose-draft.testutil';
import { validRequest, VideoWorld, videoWorld } from './spot-compose-video.testutil';
import { composedPng } from './spot-composed-art.testutil';

/** O que cada recusa precisa para acontecer: o mundo, o pedido (mutável) e a configuração (mutável). */
interface Setup {
  world: VideoWorld;
  request: Awaited<ReturnType<typeof validRequest>>;
  config: VideoWorld['config'];
}

interface Step {
  name: string;
  status: number;
  code: string;
  /** Duas recusas do mesmo campo não convivem (arte, recorte e cobertura): a segunda só vale sozinha. */
  alternative?: boolean;
  apply: (setup: Setup) => unknown;
}

const refuse = (code: string, details?: Record<string, unknown>) =>
  new SpotRuleError(code, 'recusa de teste', details);

/** As recusas da criação na ordem do requisito "Recusas antes de gastar" (D-16), da primeira à última. */
const STEPS: Step[] = [
  {
    name: 'revisão velha',
    status: 409,
    code: 'REVISION_CONFLICT',
    apply: ({ request }) => void (request.expectedRevision = 99),
  },
  {
    name: 'hash diferente',
    status: 422,
    code: 'SPOT_COMPOSE_DESCRIPTOR_CHANGED',
    apply: ({ request }) => void (request.descriptorHash = 'f'.repeat(64)),
  },
  {
    name: 'pendência que a tela não viu',
    status: 422,
    code: 'SPOT_COMPOSE_NOT_READY',
    apply: ({ world }) => void world.clients.delete(COMPOSE_IDS.client),
  },
  {
    name: 'render indisponível',
    status: 422,
    code: 'RENDER_UNAVAILABLE',
    apply: ({ world }) =>
      world.commercials.assertRenderAvailable.mockRejectedValue(
        new HttpException({ code: 'RENDER_UNAVAILABLE', message: 'sem render' }, 422),
      ),
  },
  {
    name: 'arte que não é PNG',
    status: 400,
    code: 'SPOT_COMPOSE_ART_INVALID',
    apply: ({ request }) => void (request.art = Buffer.from('não é uma imagem')),
  },
  {
    name: 'arte que não confere com a peça',
    status: 422,
    code: 'SPOT_COMPOSE_ART_MISMATCH',
    alternative: true,
    apply: async ({ request }) => {
      request.art = await composedPng('9:16', { color: '#0E7A3B', alpha: 0 });
    },
  },
  {
    name: 'ficha em rascunho',
    status: 422,
    code: 'BIBLE_NOT_APPROVED',
    apply: ({ world }) => void (world.bibles[0].status = 'draft'),
  },
  {
    name: 'qualidade sem motor',
    status: 422,
    code: 'SPOT_TIER_UNAVAILABLE',
    apply: ({ world, config }) => {
      world.kits.get(world.bibles[0].kitId)['source'] = 'logo';
      config.engines.h3_max.enabled = true;
    },
  },
  {
    name: 'recorte que falha',
    status: 422,
    code: 'SPOT_CHARACTER_CUTOUT_FAILED',
    apply: ({ world }) =>
      world.coverage.assertUncovered.mockRejectedValue(refuse('SPOT_CHARACTER_CUTOUT_FAILED')),
  },
  {
    name: 'personagem sobre o preço',
    status: 422,
    code: 'SPOT_REGION_INVALID',
    alternative: true,
    apply: ({ world }) =>
      world.coverage.assertUncovered.mockRejectedValue(
        refuse('SPOT_REGION_INVALID', { reason: 'CHARACTER_COVERS' }),
      ),
  },
  {
    name: 'teto da qualidade',
    status: 422,
    code: 'SPOT_TIER_CEILING_EXCEEDED',
    apply: ({ config }) => void (config.tierCeilingUsd = { economico: 2, premium: 7 }),
  },
];

const indexOf = (code: string) => STEPS.findIndex((step) => step.code === code);

async function setupOf(): Promise<Setup> {
  const world = await videoWorld();
  return {
    world,
    request: await validRequest(world),
    config: { ...world.config, engines: structuredClone(world.config.engines) },
  };
}

/** Quebra a recusa `k` e todas as seguintes (menos as alternativas de outra recusa do mesmo campo). */
async function breakFrom(setup: Setup, k: number): Promise<void> {
  for (const [index, step] of STEPS.entries()) {
    if (index >= k && (!step.alternative || index === k)) await step.apply(setup);
  }
}

describe('Recusas antes de gastar: a ordem de D-16, uma recusa por vez', () => {
  it.each(STEPS.map((step, k) => [step.name, step.code, k] as const))(
    '%s (%s) vem antes de todas as seguintes juntas, e não grava nem apaga nada',
    async (_name, code, k) => {
      const setup = await setupOf();
      await breakFrom(setup, k);
      const { world } = setup;

      const refused = await httpFailure(
        world.service.create(USER, world.id, setup.request, setup.config),
      );

      expect(refused).toMatchObject({ status: STEPS[k].status, body: { code } });
      expect(world.rows).toEqual({ spots: [], versions: [], assets: [], events: [] });
      expect(world.row.spotId).toBeNull();
      expect(world.storage.saveFile).not.toHaveBeenCalled();
      expect(world.files.remove).not.toHaveBeenCalled();
      expect(world.commercials.assertRenderAvailable).toHaveBeenCalledTimes(
        k >= indexOf('RENDER_UNAVAILABLE') ? 1 : 0,
      );
      expect(world.resolve).toHaveBeenCalledTimes(k >= indexOf('SPOT_TIER_UNAVAILABLE') ? 1 : 0);
      expect(world.coverage.assertUncovered).toHaveBeenCalledTimes(
        k >= indexOf('SPOT_CHARACTER_CUTOUT_FAILED') ? 1 : 0,
      );
    },
  );

  it('o teto sozinho passa por todas as conferências e só então recusa', async () => {
    const setup = await setupOf();
    await STEPS[indexOf('SPOT_TIER_CEILING_EXCEEDED')].apply(setup);

    const refused = await httpFailure(
      setup.world.service.create(USER, setup.world.id, setup.request, setup.config),
    );

    expect(refused.body.code).toBe('SPOT_TIER_CEILING_EXCEEDED');
    expect(setup.world.coverage.assertUncovered).toHaveBeenCalledTimes(1);
    expect(setup.world.rows.spots).toEqual([]);
  });

  it('pendência e teto juntos: a recusa é NOT_READY e a lista não traz a pendência do teto', async () => {
    const setup = await setupOf();
    await breakFrom(setup, indexOf('SPOT_COMPOSE_NOT_READY'));

    const refused = await httpFailure(
      setup.world.service.create(USER, setup.world.id, setup.request, setup.config),
    );

    const issues = (refused.body.details as { issues: Array<{ code: string }> }).issues;
    expect(refused.body.message).toBe('A peça tem pendências. Resolva-as para criar o vídeo.');
    expect(issues.map((issue) => issue.code)).toEqual(['SPOT_COMPOSE_CLIENT_GONE']);
  });

  it('Premium desligado depois do último salvamento: NOT_READY com SPOT_COMPOSE_TIER_UNAVAILABLE, antes da checagem de SPOT_TIER_UNAVAILABLE', async () => {
    const setup = await setupOf();
    setup.world.row.tier = 'premium';

    const refused = await httpFailure(
      setup.world.service.create(USER, setup.world.id, setup.request, setup.config),
    );

    const issues = (refused.body.details as { issues: Array<{ code: string }> }).issues;
    expect(refused.body.code).toBe('SPOT_COMPOSE_NOT_READY');
    expect(issues.map((issue) => issue.code)).toContain('SPOT_COMPOSE_TIER_UNAVAILABLE');
    expect(setup.world.resolve).not.toHaveBeenCalled();
  });

  it('ficha substituída (a v3 do Fazendeiro, com a v4 aprovada depois): a criação aceita e o spot fica com bibleVersion 3', async () => {
    const setup = await setupOf();
    setup.world.bibles[0].status = 'superseded';

    const result = await setup.world.service.create(
      USER,
      setup.world.id,
      setup.request,
      setup.config,
    );

    expect(result.replayed).toBe(false);
    expect(setup.world.rows.spots[0]).toMatchObject({ bibleVersion: 3 });
  });
});
