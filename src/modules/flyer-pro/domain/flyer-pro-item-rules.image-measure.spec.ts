import { itemRow } from '../services/flyer-pro-documents.service.testutil';
import { photoMeasure } from '../testing/flyer-pro-photo-measure.testutil';
import { PHOTO_GROUP } from '../testing/flyer-pro-photo-group.testutil';
import { draftOf } from './flyer-pro-item-merge';
import { validateItem } from './flyer-pro-item-rules';
import { FlyerProItemEntry } from './flyer-pro-item.types';
import { PhotoMeasure } from './flyer-pro-photo-measure';

const ID = '7d0c2a1e-5f3b-4c8e-9a10-2b4d6f8a0c11';
const MEASURE = photoMeasure() as unknown as PhotoMeasure;

const stored = () => itemRow({ id: ID, imageMeasure: MEASURE });
const draft = (entry: Partial<FlyerProItemEntry>) => draftOf({ id: ID, ...entry }, stored(), false);
const issuesOf = (entry: Partial<FlyerProItemEntry>) => validateItem(draft(entry), new Set());

describe('a medida da foto no item (change 71)', () => {
  it('mandada sozinha passa, sem IMAGE_GROUP_PARTIAL, e é o que fica', () => {
    const other = photoMeasure({ background: 'transparent' }) as unknown as PhotoMeasure;

    expect(issuesOf({ imageMeasure: other })).toEqual([]);
    expect(draft({ imageMeasure: other }).merged.imageMeasure).toEqual(other);
  });

  it('null apaga; ausente não muda o gravado', () => {
    expect(issuesOf({ imageMeasure: null })).toEqual([]);
    expect(draft({ imageMeasure: null }).merged.imageMeasure).toBeNull();
    expect(draft({ name: 'X' }).merged.imageMeasure).toEqual(MEASURE);
  });

  it('os cinco campos da foto sem a medida passam, e a medida antiga fica', () => {
    expect(issuesOf(PHOTO_GROUP)).toEqual([]);
    expect(draft(PHOTO_GROUP).merged.imageMeasure).toEqual(MEASURE);
  });

  it.each([
    ['fora da forma', photoMeasure({ box: { x: 0, y: 0, w: 0, h: 1 } })],
    ['texto no lugar do objeto', 'medida'],
    ['lista no lugar do objeto', []],
  ])('%s: IMAGE_MEASURE_INVALID no campo imageMeasure', (_name, value) => {
    expect(issuesOf({ imageMeasure: value as unknown as PhotoMeasure })).toEqual([
      { itemId: ID, field: 'imageMeasure', code: 'IMAGE_MEASURE_INVALID' },
    ]);
  });
});
