import { SpotComposeDescriptorDto } from '../dto/spot-compose-descriptor.dto';
import { composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { normalizeComposeDescriptor } from './spot-compose-normalize';
import type { SpotComposeHighlight } from './spot-compose-descriptor';
import { buildHighlights } from './spot-timeline';

const region = (id: string, kind: string, offerBeatId: string | null) => ({
  id,
  kind,
  offerBeatId,
});
const beats = ['card', 'end'].map((beatId, i) => ({
  beatId,
  speechStartMs: i * 1000,
  speechEndMs: i * 1000 + 800,
}));
const highlightedWith = (highlight?: SpotComposeHighlight) =>
  buildHighlights(
    {
      beats: [
        { id: 'card', kind: 'offer' },
        { id: 'end', kind: 'closing', text: 'Venha' },
      ],
      coverage: { regions: [region('c', 'price', 'card'), region('l', 'logo', null)] },
      art: { composed: { descriptor: { highlight } } },
    } as never,
    beats as never,
  ).flatMap((item) => item.coverageRegionIds);

describe('destaques do vídeo composto', () => {
  it.each([
    ['no padrão, só o produto falado', undefined, ['c']],
    ['com o logo ligado', { logo: true } as const, ['c', 'l']],
    ['sem o produto falado', { offers: false } as const, []],
    ['só o logo', { offers: false, logo: true } as const, ['l']],
  ])('%s', (_name, highlight, expected) => {
    expect(highlightedWith(highlight)).toEqual(expected);
  });

  it('o vídeo que não é de peça composta segue destacando o logo', () => {
    const ids = buildHighlights(
      {
        beats: [{ id: 'end', kind: 'closing', text: 'Venha' }],
        coverage: { regions: [region('l', 'logo', null)] },
      } as never,
      [beats[1]] as never,
    ).flatMap((item) => item.coverageRegionIds);
    expect(ids).toEqual(['l']);
  });

  it('a normalização guarda só o que sai do padrão', () => {
    const body = (highlight: Record<string, boolean>) =>
      ({ ...composeDescriptorFixture(), highlight }) as unknown as SpotComposeDescriptorDto;
    expect(normalizeComposeDescriptor(body({ offers: false, logo: true })).highlight).toEqual({
      offers: false,
      logo: true,
    });
    expect(normalizeComposeDescriptor(body({ offers: true, logo: false }))).not.toHaveProperty(
      'highlight',
    );
  });
});
