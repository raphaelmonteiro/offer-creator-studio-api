import { fakeConfig } from '../../../ai/utils/openai-chat.testutil';
import { SceneTurnSupport } from '../../../template-scenes/processors/scene-turn-support';
import { backgroundImageSettings } from './spot-background-image-settings';

const supportWith = (env: Record<string, string>) =>
  new SceneTurnSupport({} as never, {} as never, fakeConfig(env));

/**
 * Teste-guarda da PV-6: o par modelo e qualidade do fundo repete os padrões privados de `SceneTurnSupport`. Se um
 * dos dois lados mudar sozinho, este teste falha. O arquivo da classe é importado aqui, nunca o `TemplateScenesModule`.
 */
describe('backgroundImageSettings acompanha o SceneTurnSupport do Template Pro (PV-6)', () => {
  it('com o ambiente vazio, o modelo e a qualidade são os mesmos que a cena do Template Pro pede', () => {
    const support = supportWith({});

    expect(backgroundImageSettings({})).toEqual({
      model: support.model(),
      quality: support.generateQuality(),
    });
  });

  it('com as duas variáveis definidas, devolve as duas', () => {
    const env = {
      TEMPLATE_SCENE_IMAGE_MODEL: 'gpt-image-2.7-sunburst',
      TEMPLATE_SCENE_IMAGE_QUALITY: 'medium',
    };
    const support = supportWith(env);

    expect(backgroundImageSettings(env)).toEqual({
      model: 'gpt-image-2.7-sunburst',
      quality: 'medium',
    });
    expect(backgroundImageSettings(env)).toEqual({
      model: support.model(),
      quality: support.generateQuality(),
    });
  });
});
