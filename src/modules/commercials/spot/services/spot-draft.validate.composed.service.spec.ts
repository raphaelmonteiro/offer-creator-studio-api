import { composedSpotDocument } from '../domain/spot-composed-document.testutil';
import { McSpot } from '../entities/mc-spot.entity';
import { McSpotVersion } from '../entities/mc-spot-version.entity';
import { SpotDraftService } from './spot-draft.service';

function setup(document: Record<string, unknown>) {
  const spot = { id: 's1', userId: 'u1', currentVersionId: 'v1', revision: 3 };
  const version = { id: 'v1', spotId: 's1', version: 1, status: 'draft', document };
  const repos = new Map<unknown, unknown>([
    [McSpot, { findOneBy: jest.fn().mockResolvedValue(spot) }],
    [McSpotVersion, { findOneBy: jest.fn().mockResolvedValue(version) }],
  ]);
  const dataSource = { getRepository: (entity: unknown) => repos.get(entity) };
  return new SpotDraftService(
    dataSource as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
}

const REGION = { x: 0.1, y: 0.1, w: 0.3, h: 0.3 };

describe('SpotDraftService.validate: região no spot composto (D-18)', () => {
  it('422 SPOT_COMPOSED_OPERATION_UNAVAILABLE com "as regiões vêm da peça"', async () => {
    const service = setup(composedSpotDocument() as never);

    await expect(service.validate('u1', 's1', { region: REGION })).rejects.toMatchObject({
      status: 422,
      response: {
        code: 'SPOT_COMPOSED_OPERATION_UNAVAILABLE',
        message: 'Na peça composta, as regiões vêm da peça e não mudam aqui.',
      },
    });
  });

  it('em full_frame de arte enviada segue como hoje: válido, sem avisos', async () => {
    const document = composedSpotDocument() as unknown as Record<string, unknown>;
    document.art = { ...(document.art as object), kind: 'upload' };
    document.mode = 'full_frame';

    await expect(setup(document).validate('u1', 's1', { region: REGION })).resolves.toEqual({
      valid: true,
      issues: [],
      warnings: [],
    });
  });
});
