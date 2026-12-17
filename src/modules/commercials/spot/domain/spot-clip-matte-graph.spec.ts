import { buildCutoutKeyChain } from '../../domain/mc-cutout-graph';
import { buildSpotMatteArgs, SPOT_MATTE_CLIP } from './spot-clip-matte-graph';

const graphOf = (args: string[]): string => args[args.indexOf('-filter_complex') + 1];

describe('buildSpotMatteArgs (o matte do clipe do modo novo)', () => {
  it('o grafo é a cadeia de cor-chave dos formatos antigos, seguida do formato com alfa', () => {
    const args = buildSpotMatteArgs({ input: 'in.mp4', output: 'out.webm', keyColor: '#00B140' });
    expect(graphOf(args)).toBe(
      `${buildCutoutKeyChain('0:v', '#00B140', 's', 'keyed')};[keyed]format=yuva420p[v]`,
    );
    expect(graphOf(args)).toContain('chromakey=color=0x00B140');
    expect(graphOf(args)).toContain('despill=type=green');
  });

  it('com a chave azul, a cadeia tira o azul e o despill é o azul', () => {
    const graph = graphOf(
      buildSpotMatteArgs({ input: 'in.mp4', output: 'out.webm', keyColor: '#0047BB' }),
    );
    expect(graph).toContain('chromakey=color=0x0047BB');
    expect(graph).toContain('despill=type=blue');
  });

  it('grava VP9 com alfa e áudio Opus (se o clipe tiver áudio), do arquivo de entrada ao de saída', () => {
    const args = buildSpotMatteArgs({ input: 'in.mp4', output: 'out.webm', keyColor: '#00B140' });
    expect(args.slice(args.indexOf('-i'), args.indexOf('-i') + 2)).toEqual(['-i', 'in.mp4']);
    expect(args[args.indexOf('-c:v') + 1]).toBe('libvpx-vp9');
    expect(args[args.indexOf('-pix_fmt') + 1]).toBe('yuva420p');
    expect(args[args.indexOf('-c:a') + 1]).toBe('libopus');
    expect(args).toContain('0:a?');
    expect(args[args.length - 1]).toBe('out.webm');
  });

  it('codifica na velocidade que cabe no prazo da VM (realtime, cpu-used 6)', () => {
    const args = buildSpotMatteArgs({ input: 'in.mp4', output: 'out.webm', keyColor: '#00B140' });
    expect(args[args.indexOf('-deadline') + 1]).toBe('realtime');
    expect(args[args.indexOf('-cpu-used') + 1]).toBe('6');
  });

  it('o clipe com alfa é WebM', () => {
    expect(SPOT_MATTE_CLIP).toEqual({ extension: 'webm', mimeType: 'video/webm' });
  });
});
