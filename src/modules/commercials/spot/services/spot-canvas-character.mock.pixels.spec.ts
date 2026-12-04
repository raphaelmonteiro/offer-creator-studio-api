import { FFMPEG_FIXTURES_ENABLED } from '../../domain/__fixtures__/mc-ffmpeg-fixture.helpers';
import { changedBox } from './spot-canvas-changed-box.testutil';
import { CharacterScene, openCharacterScene, SCENE } from './spot-canvas-character-scene.testutil';
import { expectBoxNear, expectNear } from './spot-canvas-frame-expect.testutil';
import { mockFrameOf } from './spot-canvas-mock-frame.testutil';
import { rgbAt } from './spot-canvas-raw-frame.testutil';

/**
 * Render mock do personagem com alfa e do plano da frente (change 61, task 1.12, D-10 e D-18), com ffmpeg real: a figura
 * cai na caixa que a conta do `contain` na base e no centro dá (`SCENE.expected`, a mesma do Remotion; a comparação com o
 * `renderStill` está em `spot-canvas-character.pixels.spec.ts`) e a faixa do plano da frente fica por cima dela. Pulada
 * sem `MC_TEST_FFMPEG=1` (o host não tem ffmpeg).
 */
(FFMPEG_FIXTURES_ENABLED ? describe : describe.skip)(
  'SpotCanvas no mock: personagem e plano da frente',
  () => {
    let scene: CharacterScene;

    beforeAll(async () => {
      scene = await openCharacterScene();
    }, 180_000);

    afterAll(() => scene?.close());

    it('a figura cai na caixa esperada a 1 px por lado, e a arte fica onde o alfa é zero', async () => {
      const frame = await mockFrameOf(scene, scene.characterProps());
      expectBoxNear(changedBox(frame, scene.art), SCENE.expected);
      expectNear(rgbAt(frame, 200, 300), [255, 0, 0]);
      expect(rgbAt(frame, 120, 400)).toEqual(rgbAt(scene.art, 120, 400));
    }, 120_000);

    it('plano da frente: a faixa azul cobre a base do personagem', async () => {
      const frame = await mockFrameOf(
        scene,
        scene.characterProps({ foreground: { src: 'front' } }),
      );
      expectNear(rgbAt(frame, 200, 350), [0, 0, 255]);
      expectNear(rgbAt(frame, 200, 280), [255, 0, 0]);
      expect(rgbAt(frame, 10, 10)).toEqual(rgbAt(scene.art, 10, 10));
    }, 120_000);
  },
);
