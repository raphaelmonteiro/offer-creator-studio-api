import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { composeIssuesOf } from './spot-compose-issue-rules';
import { tierCeilingIssue } from './spot-compose-issues-video';
import { composeConfigFixture, composeIssueInput } from './spot-compose-rules.testutil';
import { speechExampleDescriptor } from './spot-compose-speech.testutil';

const MESSAGE =
  'O vídeo passa do limite da qualidade escolhida. Tire uma oferta falada ou encurte o texto da abertura ou do fechamento.';
const lowCeiling = () => composeConfigFixture({ tierCeilingUsd: { economico: 2, premium: 7 } });

describe('tierCeilingIssue (SPOT_TIER_CEILING_EXCEEDED)', () => {
  it('acima do teto: a pendência sem parte, em "tier", que bloqueia, e canCreate cai', () => {
    const input = composeIssueInput({ config: lowCeiling() });
    expect(tierCeilingIssue(input)).toEqual([
      {
        code: 'SPOT_TIER_CEILING_EXCEEDED',
        part: null,
        blockId: null,
        elementId: null,
        field: 'tier',
        message: MESSAGE,
        blocksCreate: true,
      },
    ]);
    expect(composeIssuesOf(input)).toMatchObject({
      issues: [expect.objectContaining({ code: 'SPOT_TIER_CEILING_EXCEEDED' })],
      canCreate: false,
    });
  });

  it('abaixo do teto: o descritor de teste (26 s, US$ 2,60 de clipes) cabe no US$ 3 do Econômico', () => {
    expect(tierCeilingIssue(composeIssueInput())).toEqual([]);
  });

  it('o teto é o da qualidade do rascunho: baixar só o do Premium não pesa no Econômico', () => {
    const config = composeConfigFixture({ tierCeilingUsd: { economico: 3, premium: 1 } });
    expect(tierCeilingIssue(composeIssueInput({ config }))).toEqual([]);
  });

  it('sem estimativa não há teto a passar: sem oferta falada, fala fora de 15 a 30 s e qualidade indisponível', () => {
    const silent = composeDescriptorFixture();
    composeBlock(silent, 'offers').cards.forEach((card) => (card.spokenOrder = null));
    expect(tierCeilingIssue(composeIssueInput({ document: silent, config: lowCeiling() }))).toEqual(
      [],
    );
    // 31,3 s: fora da faixa, mesmo com o teto baixo
    expect(
      tierCeilingIssue(
        composeIssueInput({ document: speechExampleDescriptor(), config: lowCeiling() }),
      ),
    ).toEqual([]);
    // Premium sem o motor liberado: sem número, sem pendência do teto
    expect(
      tierCeilingIssue(
        composeIssueInput({
          tier: 'premium',
          config: composeConfigFixture({ tierCeilingUsd: { economico: 3, premium: 1 } }),
        }),
      ),
    ).toEqual([]);
  });
});
