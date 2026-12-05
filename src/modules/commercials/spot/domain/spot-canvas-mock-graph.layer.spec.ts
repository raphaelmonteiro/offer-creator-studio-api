import { composeBlock, composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { composedSpotDocument } from './spot-composed-document.testutil';
import { buildSpotCanvasProps } from './spot-canvas-props';
import { buildSpotMockArgs } from './spot-canvas-mock-graph';
import type { SpotDocument } from './spot-document';

const files = {
  art: '/t/back.png',
  clip: '/t/clip.webm',
  audio: '/t/a.mp3',
  foreground: '/t/front.png',
};

function mockArgsOf(z: { offers: number; character: number }, withForeground = true) {
  const descriptor = composeDescriptorFixture();
  composeBlock(descriptor, 'offers').z = z.offers;
  composeBlock(descriptor, 'character').z = z.character;
  const document: SpotDocument = composedSpotDocument(descriptor);
  const photo = document.coverage.regions.find((r) => r.kind === 'photo' && r.offerBeatId);
  const props = buildSpotCanvasProps({
    document,
    compiled: {
      totalMs: 4000,
      highlights: [{ coverageRegionIds: [photo?.id as string], fromMs: 1000, toMs: 2000 }],
    },
    urls: {
      art: 'http://x/back.png',
      clip: 'http://x/clip.webm',
      audio: 'http://x/a.mp3',
      foreground: withForeground ? 'http://x/front.png' : null,
      highlight: 'http://x/flat.png',
    },
  });
  return { props, ...buildSpotMockArgs(props, files, '/t/out.mp4') };
}

describe('grafo do mock do spot composto (D-20, D-24): a camada do destaque não muda o mock', () => {
  it('under_clip e over_clip dão o mesmo grafo: o mock não desenha o destaque lift', () => {
    const under = mockArgsOf({ offers: 2, character: 4 });
    const over = mockArgsOf({ offers: 5, character: 4 });

    expect(under.props.highlights[0].layer).toBe('under_clip');
    expect(over.props.highlights[0].layer).toBe('over_clip');
    expect(under.args).toEqual(over.args);
  });

  it('com plano da frente o mock lê o quarto arquivo e o grafo leva o personagem com alfa em VP9', () => {
    const { args } = mockArgsOf({ offers: 2, character: 4 });

    expect(args).toContain('/t/front.png');
    expect(args).toContain('libvpx-vp9');
  });

  it('sem plano da frente (null) o quarto arquivo não entra', () => {
    const { args } = mockArgsOf({ offers: 2, character: 4 }, false);

    expect(args).not.toContain('/t/front.png');
  });
});
