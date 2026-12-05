import { spawn } from 'child_process';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import * as sharp from 'sharp';
import { buildSpotCanvasProps } from './spot-canvas-props';
import { buildSpotMockArgs, featherMaskExpression } from './spot-canvas-mock-graph';
import { SpotDocument } from './spot-document';

const doc = {
  art: { kind: 'upload', widthPx: 320, heightPx: 400 },
  mode: 'over_art',
  region: { x: 0, y: 0, w: 0.5, h: 0.4 },
  coverage: {
    regions: [
      {
        id: 'p1',
        kind: 'price',
        box: { x: 0.2, y: 0.6, w: 0.4, h: 0.1 },
        offerBeatId: 'o1',
        layer: { source: 'art_pixels' },
      },
    ],
  },
  finish: { vignette: false, backgroundPreset: 'none', channel: null },
} as unknown as SpotDocument;
const compiled = {
  totalMs: 1000,
  highlights: [{ coverageRegionIds: ['p1'], fromMs: 400, toMs: 800 }],
};
const props = buildSpotCanvasProps({
  document: doc,
  compiled,
  urls: { art: 'a', clip: 'c', audio: 'm' },
});
const files = { art: '/t/art.png', clip: '/t/clip.mp4', audio: '/t/a.mp3' };

describe('buildSpotMockArgs (puro)', () => {
  it('monta o grafo: arte, clipe recortado à região com feather, destaque entre os instantes da fala', () => {
    const { args, durationMs } = buildSpotMockArgs(props, files, '/t/out.mp4');
    const graph = args[args.indexOf('-filter_complex') + 1];
    expect(durationMs).toBe(1000);
    expect(graph).toContain('geq=lum=');
    expect(graph).toContain('alphamerge');
    expect(graph).toContain("enable='between(t,0.400,0.800)'");
    expect(args).toEqual(expect.arrayContaining(['libx264rgb', '-crf', '0', 'rgb24']));
    expect(args.slice(-1)[0]).toBe('/t/out.mp4');
  });

  it('destaque lift não entra nos drawbox; frame e destaque sem style seguem com a moldura de hoje', () => {
    const base = props.highlights[0];
    const withStyles = (styles: Array<'frame' | 'lift' | undefined>) =>
      buildSpotMockArgs(
        {
          ...props,
          highlights: styles.map((style, i) => ({
            ...base,
            id: `h${i}`,
            fromFrame: 12 * (i + 1),
            toFrame: 12 * (i + 2),
            ...(style ? { style } : {}),
          })),
        },
        files,
        '/t/out.mp4',
      ).args;
    const graphOf = (args: string[]) => args[args.indexOf('-filter_complex') + 1];
    const marks = (graph: string): string[] => graph.match(/drawbox=[^,;]*t=\d+/g) ?? [];
    const lastStep = (graph: string) => graph.split(';').slice(-1)[0];

    const mixed = graphOf(withStyles(['lift', 'frame']));
    expect(marks(mixed).filter((m) => m.includes(`t=${base.thickness}`))).toHaveLength(1);
    expect(mixed).toContain("enable='between(t,0.800,1.200)'");
    expect(mixed).not.toContain("enable='between(t,0.400,0.800)'");

    const onlyLift = graphOf(withStyles(['lift']));
    expect(onlyLift).not.toContain('between(t,');
    expect(lastStep(onlyLift)).toMatch(/\]copy\[v\]$/);

    const unstyled = graphOf(withStyles([undefined]));
    expect(unstyled).toBe(graphOf(withStyles(['frame'])));
    expect(unstyled).toContain("enable='between(t,0.400,0.800)'");
  });

  it('feather só nas bordas ativas; região sem borda interna não gera máscara', () => {
    const clip = props.clip as NonNullable<typeof props.clip>;
    const expr = featherMaskExpression(clip, clip.region);
    expect(expr).toContain('(160-X)');
    expect(expr).not.toContain('(X+1)'); // esquerda coincide com o quadro
    expect(
      featherMaskExpression(
        { ...clip, feather: { left: false, top: false, right: false, bottom: false } },
        clip.region,
      ),
    ).toBeNull();
  });
});

const REAL = process.env.MC_TEST_FFMPEG === '1';
(REAL ? describe : describe.skip)(
  'SpotCanvas mock — diferença zero fora da região (ffmpeg real)',
  () => {
    const run = (cmd: string, args: string[]) =>
      new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        const p = spawn(cmd, args);
        p.stdout.on('data', (c) => chunks.push(c));
        p.on('close', (code) =>
          code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`${cmd} ${code}`)),
        );
      });

    it('pixels fora da região e do destaque são idênticos à arte, bit a bit', async () => {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'spot-mock-'));
      const W = 320;
      const H = 400;
      const noise = Buffer.alloc(W * H * 3);
      for (let i = 0; i < noise.length; i++) noise[i] = (i * 37 + (i >> 3) * 11) & 255;
      const art = path.join(dir, 'art.png');
      await sharp(noise, { raw: { width: W, height: H, channels: 3 } })
        .png()
        .toFile(art);
      const clip = path.join(dir, 'clip.mp4');
      await run('ffmpeg', [
        '-y',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=c=magenta:s=${W / 2}x${H * 0.4}:r=30:d=1`,
        '-pix_fmt',
        'yuv420p',
        clip,
      ]);
      const audio = path.join(dir, 'a.mp3');
      await run('ffmpeg', [
        '-y',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1',
        audio,
      ]);
      const out = path.join(dir, 'out.mp4');
      const { args } = buildSpotMockArgs(props, { art, clip, audio }, out);
      await run('ffmpeg', args);
      // quadro 5 (t=0,167 s: antes do destaque) em rgb24 cru
      const frame = await run('ffmpeg', [
        '-loglevel',
        'error',
        '-i',
        out,
        '-vf',
        'select=eq(n\\,5)',
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        '-',
      ]);
      const ref = await run('ffmpeg', [
        '-loglevel',
        'error',
        '-i',
        art,
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        '-',
      ]);
      const r = props.clip!.region;
      let diffOutside = 0;
      let diffInside = 0;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const at = (y * W + x) * 3;
          const same =
            frame[at] === ref[at] && frame[at + 1] === ref[at + 1] && frame[at + 2] === ref[at + 2];
          const inside = x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
          if (inside) diffInside += same ? 0 : 1;
          else diffOutside += same ? 0 : 1;
        }
      }
      expect(diffOutside).toBe(0);
      expect(diffInside).toBeGreaterThan(0); // o clipe está lá
      await fs.rm(dir, { recursive: true, force: true });
    }, 60_000);
  },
);
