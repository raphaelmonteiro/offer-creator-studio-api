import type { ImageVerdict } from '../providers/flyer-pro-enrich.port';
import type { PhotoMeasureEntry } from '../services/flyer-pro-photo-measure.service';
import { photoMeasure } from '../testing/flyer-pro-photo-measure.testutil';
import { PHOTO_MEASURE_BATCH_TIMEOUT_MS, withPhotoMeasures } from './enrich-photo-measures';
import { itemRow } from './flyer-pro-enrich.writes.testutil';
import type { PhaseWork } from './flyer-pro-enrich.types';

const photo = (galleryImageId: string) => ({
  galleryImageId,
  url: `http://cdn/uploads/gallery/${galleryImageId}.png`,
  thumbnailUrl: null,
  score: 1,
  reasons: [],
  isClientPreferred: false,
  width: 800,
  height: 640,
});
const VERDICTS: ImageVerdict[] = [
  { itemId: 'i1', action: 'apply', photo: photo('g1') },
  { itemId: 'i2', action: 'apply', photo: photo('g2') },
  { itemId: 'i3', action: 'not_found' },
];
const work: PhaseWork = { phase: 'image_match', items: [itemRow()], verdicts: VERDICTS };

const MEASURE = photoMeasure({ galleryImageId: 'g1' });
/** `g1` medida e `g2` com o arquivo ilegível. */
const entries = [
  { galleryImageId: 'g1', measure: MEASURE, error: null },
  { galleryImageId: 'g2', measure: null, error: 'PHOTO_UNREADABLE' },
] as unknown as PhotoMeasureEntry[];

const measurerOf = (measure: () => Promise<PhotoMeasureEntry[]> = async () => entries) => ({
  measure: jest.fn(measure),
});
const measuresIn = (result: PhaseWork | null) =>
  (result?.verdicts as Array<{ measure?: unknown }>).map((verdict) => verdict.measure);

describe('withPhotoMeasures', () => {
  afterEach(() => jest.useRealTimers());

  it('mede só as fotos a aplicar; a ilegível fica sem medida e a foto continua no veredito', async () => {
    const measurer = measurerOf();

    const result = await withPhotoMeasures(work, true, measurer, jest.fn());

    expect(measurer.measure).toHaveBeenCalledWith(['g1', 'g2']);
    expect(measuresIn(result)).toEqual([MEASURE, null, undefined]);
    expect(result?.verdicts).toMatchObject(VERDICTS);
  });

  it('medida que falha: as fotos seguem sem medida, com o aviso', async () => {
    const warn = jest.fn();
    const measurer = measurerOf(async () => Promise.reject(new Error('banco fora')));

    const result = await withPhotoMeasures(work, true, measurer, warn);

    expect(measuresIn(result)).toEqual([null, null, undefined]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('banco fora'));
  });

  it('medida que não volta no prazo: as fotos seguem sem medida, com o aviso', async () => {
    jest.useFakeTimers();
    const warn = jest.fn();
    const measurer = measurerOf(() => new Promise<PhotoMeasureEntry[]>(() => undefined));

    const pending = withPhotoMeasures(work, true, measurer, warn);
    await jest.advanceTimersByTimeAsync(PHOTO_MEASURE_BATCH_TIMEOUT_MS);

    expect(measuresIn(await pending)).toEqual([null, null, undefined]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('prazo'));
  });

  it.each<[string, PhaseWork | null, boolean]>([
    ['sem autoApply, que só manda para revisão', work, false],
    ['lote sem foto a aplicar', { ...work, verdicts: [VERDICTS[2]] } as PhaseWork, true],
    ['outra fase', { phase: 'spellcheck', items: [], verdicts: [] }, true],
    ['sem trabalho do provedor', null, true],
  ])('%s: nada é medido e o trabalho passa como veio', async (_name, input, autoApply) => {
    const measurer = measurerOf();

    expect(await withPhotoMeasures(input, autoApply, measurer, jest.fn())).toBe(input);
    expect(measurer.measure).not.toHaveBeenCalled();
  });
});
