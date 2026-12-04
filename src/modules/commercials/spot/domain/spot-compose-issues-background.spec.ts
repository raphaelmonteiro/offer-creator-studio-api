import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { composeIssuesOf } from './spot-compose-issue-rules';
import type { SpotComposeMissingRef } from './spot-compose-missing-ref';
import { composeIssueInput } from './spot-compose-rules.testutil';

const BACKGROUND_ID = composeBlock(composeDescriptorFixture(), 'background').id;
const IN_USE = '5c1f0a52-8f3e-4b1d-9a77-0d6c2a8e1b01';
const OTHER = '5c1f0a52-8f3e-4b1d-9a77-0d6c2a8e1b02';

const ref = (id: string, over: Partial<SpotComposeMissingRef> = {}): SpotComposeMissingRef => ({
  kind: 'background',
  id,
  blockId: BACKGROUND_ID,
  elementId: null,
  notFound: { code: 'SPOT_COMPOSE_BACKGROUND_NOT_FOUND', message: 'Fundo gerado não encontrado' },
  ...over,
});

/** As pendências do descritor de teste com o fundo `fill` e os ids da lista dados. */
function issuesWith(fill: unknown, generated: string[], missingRefs: SpotComposeMissingRef[]) {
  const document = composeDescriptorFixture();
  const background = composeBlock(document, 'background');
  background.fill = fill as never;
  background.ai.generatedIds = generated;
  return composeIssuesOf(composeIssueInput({ document, missingRefs }));
}

describe('backgroundGoneIssue (SPOT_COMPOSE_BACKGROUND_GONE)', () => {
  it('o fundo gerado em uso que falta é pendência da parte 1 que bloqueia, no campo fill', () => {
    const { issues, canCreate } = issuesWith(
      { kind: 'ai', imageId: IN_USE },
      [IN_USE],
      [ref(IN_USE)],
    );

    expect(issues).toEqual([
      {
        code: 'SPOT_COMPOSE_BACKGROUND_GONE',
        part: 1,
        blockId: BACKGROUND_ID,
        elementId: null,
        field: 'fill',
        message: 'O fundo gerado em uso não existe mais. Escolha outro fundo.',
        blocksCreate: true,
      },
    ]);
    expect(canCreate).toBe(false);
  });

  it('um id só da lista que falta não é pendência, porque o fundo em uso é outro e existe', () => {
    expect(issuesWith({ kind: 'ai', imageId: IN_USE }, [IN_USE, OTHER], [ref(OTHER)])).toEqual({
      issues: [],
      canCreate: true,
    });
  });

  it.each<[string, unknown]>([
    ['cor', { kind: 'solid', color: '#FFFFFF' }],
    ['degradê', { kind: 'gradient', from: '#FFFFFF', to: '#000000', angleDeg: 90 }],
  ])(
    'fundo de %s nunca tem pendência de fundo, mesmo com um id da lista faltando',
    (_name, fill) => {
      expect(issuesWith(fill, [OTHER], [ref(OTHER)])).toEqual({ issues: [], canCreate: true });
    },
  );

  it('nenhum id faltando: nenhuma pendência; referência de outro tipo com o mesmo id também não conta', () => {
    expect(issuesWith({ kind: 'ai', imageId: IN_USE }, [IN_USE], [])).toEqual({
      issues: [],
      canCreate: true,
    });
    expect(
      issuesWith(
        { kind: 'ai', imageId: IN_USE },
        [IN_USE],
        [ref(IN_USE, { kind: 'gallery_image' })],
      ).issues.map((issue) => issue.code),
    ).toEqual(['SPOT_COMPOSE_IMAGE_GONE']);
  });
});
