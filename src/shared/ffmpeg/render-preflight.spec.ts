import {
  RenderRequirementCheck,
  RenderRequirementId,
  renderMissingFor,
  summarizeRenderPreflight,
} from './render-preflight';
import { renderRequirementChecks } from './render-requirement-checks.testutil';

const at = '2026-10-12T00:00:00.000Z';
const ok = (id: RenderRequirementId, version: string = id): RenderRequirementCheck => ({
  id,
  ok: true,
  version,
});
const missing = (id: RenderRequirementId): RenderRequirementCheck => ({
  id,
  ok: false,
  version: null,
  detail: `${id}: não encontrado`,
});

/** Os sete requisitos passando, menos os que o caso derruba. */
const checksWithout = (...failing: RenderRequirementId[]): RenderRequirementCheck[] =>
  renderRequirementChecks(Object.fromEntries(failing.map((id) => [id, `${id}: não encontrado`])));

/** Spec render-preflight — "Requisitos de render por formato". */
describe('preflight de render por formato', () => {
  it('worker completo: os cinco formatos ficam disponíveis, com missing vazio', () => {
    const p = summarizeRenderPreflight(checksWithout(), at);
    expect(p.formats).toEqual({
      scenes: { available: true, missing: [] },
      talking_art: { available: true, missing: [] },
      offer_carousel: { available: true, missing: [] },
      offer_piece: { available: true, missing: [] },
      spot: { available: true, missing: [] },
    });
    expect(p.details).toEqual({});
  });

  it('pacotes do Remotion ausentes: spot, carrossel e peça saem, e cenas e arte que fala seguem', () => {
    const p = summarizeRenderPreflight(checksWithout('remotion'), at);
    expect(p.formats.spot).toEqual({ available: false, missing: ['remotion'] });
    expect(p.formats.offer_carousel).toEqual({ available: false, missing: ['remotion'] });
    expect(p.formats.offer_piece).toEqual({ available: false, missing: ['remotion'] });
    expect(p.formats.scenes.available).toBe(true);
    expect(p.formats.talking_art.available).toBe(true);
    expect(p.details).toEqual({ remotion: 'remotion: não encontrado' });
  });

  it('compositor que não roda: spot e carrossel saem, a peça, as cenas e a arte que fala seguem', () => {
    const p = summarizeRenderPreflight(checksWithout('compositor'), at);
    expect(p.formats.spot).toEqual({ available: false, missing: ['compositor'] });
    expect(p.formats.offer_carousel).toEqual({ available: false, missing: ['compositor'] });
    expect(p.formats.offer_piece).toEqual({ available: true, missing: [] });
    expect(p.formats.scenes.available).toBe(true);
    expect(p.formats.talking_art.available).toBe(true);
  });

  it('pacote de templates ausente: carrossel e peça saem, o spot usa a composição do backend e segue', () => {
    const p = summarizeRenderPreflight(checksWithout('templates'), at);
    expect(p.formats.offer_carousel).toEqual({ available: false, missing: ['templates'] });
    expect(p.formats.offer_piece).toEqual({ available: false, missing: ['templates'] });
    expect(p.formats.spot).toEqual({ available: true, missing: [] });
    expect(p.formats.scenes.available).toBe(true);
    expect(p.formats.talking_art.available).toBe(true);
  });

  it('ferramenta de vídeo ausente: os cinco formatos ficam indisponíveis, cenas inclusive', () => {
    const p = summarizeRenderPreflight(checksWithout('ffmpeg'), at);
    for (const format of Object.values(p.formats)) {
      expect(format).toEqual({ available: false, missing: ['ffmpeg'] });
    }
    expect(p.checkedAt).toBe(at);
  });

  it('navegador ausente: só os formatos do Remotion ficam indisponíveis', () => {
    const p = summarizeRenderPreflight(checksWithout('browser'), at);
    expect(p.formats.talking_art).toEqual({ available: true, missing: [] });
    expect(p.formats.scenes).toEqual({ available: true, missing: [] });
    expect(p.formats.offer_carousel).toEqual({ available: false, missing: ['browser'] });
    expect(p.formats.offer_piece).toEqual({ available: false, missing: ['browser'] });
    expect(p.formats.spot).toEqual({ available: false, missing: ['browser'] });
    expect(p.versions.ffmpeg).toBe('ffmpeg');
  });

  it('requisito sem checagem conta como faltante, na ordem da matriz, e o motivo acompanha o que falhou', () => {
    const p = summarizeRenderPreflight([ok('ffmpeg'), ok('ffprobe'), missing('fonts')], at);
    expect(p.formats.talking_art.missing).toEqual(['fonts']);
    expect(p.formats.spot.missing).toEqual(['fonts', 'browser', 'remotion', 'compositor']);
    expect(p.formats.offer_carousel.missing).toEqual([
      'fonts',
      'browser',
      'remotion',
      'compositor',
      'templates',
    ]);
    expect(p.details).toEqual({ fonts: 'fonts: não encontrado' });
  });

  it('renderMissingFor: preflight desconhecido devolve null; conhecido devolve a lista', () => {
    expect(renderMissingFor('talking_art', null)).toBeNull();
    expect(renderMissingFor('talking_art', undefined)).toBeNull();
    const p = summarizeRenderPreflight([ok('ffmpeg'), ok('ffprobe'), ok('fonts')], at);
    expect(renderMissingFor('talking_art', p)).toEqual([]);
    expect(renderMissingFor('offer_piece', p)).toEqual(['browser', 'remotion', 'templates']);
  });
});
