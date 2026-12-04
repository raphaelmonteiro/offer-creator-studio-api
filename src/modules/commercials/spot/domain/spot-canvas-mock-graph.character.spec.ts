import { SpotCanvasProps } from '../../spot-canvas/spot-canvas.props';
import { buildSpotMockArgs } from './spot-canvas-mock-graph';

/**
 * Grafo do render mock (change 61, task 1.12, D-10 e D-18): o clipe de hoje e as props sem os campos novos geram
 * EXATAMENTE o grafo e os argumentos de antes (o quadro do mock é função só deles, então fica igual bit a bit); o
 * personagem com alfa e o plano da frente acrescentam o que a spec pede.
 */
const files = { art: '/t/art.png', clip: '/t/clip.mp4', audio: '/t/a.mp3' };
const graphOf = (args: string[]) => args[args.indexOf('-filter_complex') + 1];
const FEATHER = { left: false, top: false, right: true, bottom: true };

const todayProps = {
  width: 360,
  height: 450,
  fps: 30,
  durationInFrames: 90,
  artSrc: 'a',
  clip: {
    src: 'c',
    region: { x: 0, y: 0, w: 170, h: 153 },
    placement: { x: 4, y: -2, w: 180, h: 160 },
    featherPx: 8,
    feather: FEATHER,
  },
  audioSrc: 'm',
  layers: [
    { id: 'p1', source: 'art_pixels', box: { x: 36, y: 220, w: 110, h: 50 } },
    {
      id: 't1',
      source: 'text',
      box: { x: 190, y: 220, w: 130, h: 50 },
      text: {
        value: 'R$ 7,49',
        style: {
          fontFamily: 'DejaVu Sans',
          weight: 700,
          colorHex: '#111111',
          bgHex: '#FFE600',
          align: 'center',
        },
      },
    },
    { id: 'i1', source: 'image', box: { x: 36, y: 310, w: 110, h: 70 }, imageSrc: 'u' },
  ],
  highlights: [
    {
      id: 'p1#0',
      box: { x: 36, y: 220, w: 110, h: 50 },
      fromFrame: 57,
      toFrame: 108,
      color: '#E11D48',
      thickness: 4,
    },
  ],
  background: 'chroma_default',
  vignette: true,
} as SpotCanvasProps;

/** O grafo que o código de antes da change gerava para `todayProps` (gravado antes da mudança). */
const TODAY_GRAPH =
  "[0:v]format=rgb24,split=2[a0][a1];[1:v]scale=180:160:force_original_aspect_ratio=increase,crop=180:160,format=rgba[clip];color=c=black@0:s=170x153:r=30,format=rgba[canvas];[canvas][clip]overlay=x=4:y=-2:format=auto:shortest=1[fit];color=c=white:s=170x153:r=30,format=gray,geq=lum='255*min(min(1,(170-X)/8),(153-Y)/8)'[mask];[fit][mask]alphamerge[fg];[a0][fg]overlay=x=0:y=0:format=auto:shortest=1[o0];[a1]crop=110:50:36:220[l0];[o0][l0]overlay=x=36:y=220[o1];[o1]drawbox=x=190:y=220:w=130:h=50:color=0xFFE600@1:t=fill[o2];[o2]drawbox=x=36:y=310:w=110:h=70:color=0xffffff@1:t=fill[o3];[o3]drawbox=x=36:y=220:w=110:h=50:color=0xE11D48@1:t=4:enable='between(t,1.900,3.600)'[v]";

const IN_ART = ['-loop', '1', '-framerate', '30', '-i', '/t/art.png'];
const IN_REST = ['-i', '/t/clip.mp4', '-i', '/t/a.mp3'];

describe('mock: os padrões mantêm o grafo e os argumentos de antes (task 1.12)', () => {
  it('clipe de hoje com camadas, destaque, brilho e vinheta: os mesmos argumentos e o mesmo grafo', () => {
    const { args, durationMs } = buildSpotMockArgs(todayProps, files, '/t/out.mp4');
    expect(durationMs).toBe(3000);
    expect(args).toEqual([
      ...['-y', '-hide_banner', '-loglevel', 'error', ...IN_ART, ...IN_REST],
      ...['-filter_complex', TODAY_GRAPH, '-map', '[v]', '-map', '2:a', '-t', '3.000'],
      ...['-c:v', 'libx264rgb', '-crf', '0', '-pix_fmt', 'rgb24', '-r', '30'],
      ...['-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '/t/out.mp4'],
    ]);
  });

  it('sem clipe: só a arte, como antes', () => {
    const { args } = buildSpotMockArgs(
      { ...todayProps, clip: null, layers: [], highlights: [] },
      files,
      '/t/out.mp4',
    );
    expect(graphOf(args)).toBe('[0:v]format=rgb24[a0];[a0]copy[v]');
  });

  it('foreground null, ausente ou alpha false valem o clipe de hoje', () => {
    const today = buildSpotMockArgs(todayProps, files, '/t/out.mp4').args;
    const nulled = buildSpotMockArgs({ ...todayProps, foreground: null }, files, '/t/out.mp4').args;
    const alphaOff = {
      ...todayProps,
      clip: { ...(todayProps.clip as object), alpha: false },
    } as SpotCanvasProps;
    expect(nulled).toEqual(today);
    expect(buildSpotMockArgs(alphaOff, files, '/t/out.mp4').args).toEqual(today);
  });
});

describe('mock: personagem com alfa e plano da frente', () => {
  const alphaProps = {
    ...todayProps,
    clip: {
      src: 'c',
      region: { x: 0, y: 0, w: 360, h: 450 },
      placement: { x: 0, y: 0, w: 360, h: 450 },
      featherPx: 8,
      feather: { left: false, top: false, right: false, bottom: false },
      alpha: true,
      box: { x: 60, y: 200, w: 300, h: 300 },
    },
    layers: [{ id: 'p1', source: 'art_pixels', box: { x: 36, y: 220, w: 110, h: 50 } }],
    highlights: [],
    foreground: { src: 'f' },
  } as SpotCanvasProps;
  const withFront = { ...files, clip: '/t/clip.webm', foreground: '/t/front.png' };

  it('o clipe cabe na caixa sem cortar, na base e no centro, sem feather nem recorte "cover"', () => {
    const { args } = buildSpotMockArgs(alphaProps, withFront, '/t/out.mp4');
    expect(graphOf(args)).toBe(
      '[0:v]format=rgb24,split=2[a0][a1];' +
        '[1:v]scale=300:300:force_original_aspect_ratio=decrease,format=rgba[fg];' +
        '[a0][fg]overlay=x=60+(300-w)/2:y=200+300-h:format=auto:shortest=1[o0];' +
        '[o0][3:v]overlay=x=0:y=0:format=auto:shortest=1[of];' +
        '[a1]crop=110:50:36:220[l0];[of][l0]overlay=x=36:y=220[o1];[o1]copy[v]',
    );
  });

  it('o WebM é lido pelo libvpx (o decodificador nativo descarta o alfa), só na entrada do clipe', () => {
    const { args } = buildSpotMockArgs(alphaProps, withFront, '/t/out.mp4');
    expect(args.slice(4, 14)).toEqual([...IN_ART, '-c:v', 'libvpx-vp9', '-i', '/t/clip.webm']);
  });

  it('o plano da frente é a quarta entrada, em loop, e as camadas de cobertura saem dele', () => {
    const { args } = buildSpotMockArgs(alphaProps, withFront, '/t/out.mp4');
    expect(args.slice(16, 22)).toEqual(['-loop', '1', '-framerate', '30', '-i', '/t/front.png']);
    expect(args).toEqual(expect.arrayContaining(['-map', '2:a'])); // o áudio segue na terceira entrada
    const graph = graphOf(args);
    expect(graph.indexOf('[3:v]overlay')).toBeGreaterThan(graph.indexOf('[o0]'));
    expect(graph.indexOf('[3:v]overlay')).toBeLessThan(graph.indexOf('[of][l0]'));
  });

  it('plano da frente sem clipe fica por cima da arte', () => {
    const { args } = buildSpotMockArgs(
      { ...alphaProps, clip: null, layers: [] },
      withFront,
      '/t/out.mp4',
    );
    expect(graphOf(args)).toBe(
      '[0:v]format=rgb24[a0];[a0][3:v]overlay=x=0:y=0:format=auto:shortest=1[of];[of]copy[v]',
    );
  });

  it('props com plano da frente e sem o arquivo: recusa em vez de desenhar sem ele', () => {
    expect(() => buildSpotMockArgs(alphaProps, files, '/t/out.mp4')).toThrow(
      'Plano da frente sem arquivo para o render mock',
    );
  });
});
