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

describe('destaques que o operador desliga', () => {
  it.each([
    ['nada desligado', undefined, ['c', 'l']],
    ['sem o produto falado', { offers: false } as const, ['l']],
    ['sem o logo no fim', { logo: false } as const, ['c']],
    ['sem os dois', { offers: false, logo: false } as const, []],
  ])('%s', (_name, highlight, expected) => {
    expect(highlightedWith(highlight)).toEqual(expected);
  });

  it('a normalização guarda só o desligado, e a peça com tudo ligado não ganha o campo', () => {
    const body = (highlight: Record<string, boolean>) =>
      ({ ...composeDescriptorFixture(), highlight }) as unknown as SpotComposeDescriptorDto;
    expect(normalizeComposeDescriptor(body({ offers: true, logo: false })).highlight).toEqual({
      logo: false,
    });
    expect(normalizeComposeDescriptor(body({ offers: true, logo: true }))).not.toHaveProperty(
      'highlight',
    );
  });
});
