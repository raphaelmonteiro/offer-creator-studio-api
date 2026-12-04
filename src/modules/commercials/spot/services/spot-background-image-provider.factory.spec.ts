import { ConfigService } from '@nestjs/config';
import { OpenAiImageService } from '../../../ai/openai-image.service';
import { MockSceneImageProvider } from '../../../template-scenes/providers/mock-scene-image.provider';
import { OpenAiSceneImageProvider } from '../../../template-scenes/providers/openai-scene-image.provider';
import {
  createSpotBackgroundImageProvider,
  spotBackgroundImageProviderFactory,
  spotBackgroundProviderKind,
} from './spot-background-image-provider.factory';

const images = {} as OpenAiImageService;
const configOf = (env: Record<string, string>) => new ConfigService(env);

describe('createSpotBackgroundImageProvider', () => {
  it('mock devolve o mock sem ler TEMPLATE_SCENE_IMAGE_PROVIDER, mesmo com o do Template Pro em openai', () => {
    const config = configOf({ TEMPLATE_SCENE_IMAGE_PROVIDER: 'openai' });
    const getSpy = jest.spyOn(config, 'get');

    const provider = createSpotBackgroundImageProvider('mock', config, images);

    expect(provider).toBeInstanceOf(MockSceneImageProvider);
    expect(provider.name).toBe('mock');
    expect(getSpy.mock.calls.map(([key]) => key)).not.toContain('TEMPLATE_SCENE_IMAGE_PROVIDER');
  });

  it('scene com o provedor do Template Pro em mock devolve o mock dele', () => {
    const provider = createSpotBackgroundImageProvider(
      'scene',
      configOf({ TEMPLATE_SCENE_IMAGE_PROVIDER: 'mock' }),
      images,
    );
    expect(provider).toBeInstanceOf(MockSceneImageProvider);
  });

  it('scene com o provedor do Template Pro ausente também cai no mock dele (padrão que não gasta)', () => {
    expect(createSpotBackgroundImageProvider('scene', configOf({}), images).name).toBe('mock');
  });

  it('scene com o provedor do Template Pro em openai devolve o provedor real dele', () => {
    const provider = createSpotBackgroundImageProvider(
      'scene',
      configOf({ TEMPLATE_SCENE_IMAGE_PROVIDER: 'openai' }),
      images,
    );
    expect(provider).toBeInstanceOf(OpenAiSceneImageProvider);
  });
});

describe('spotBackgroundProviderKind', () => {
  it('com o módulo ligado: ausente é mock, scene é scene e outro valor derruba citando os aceitos', () => {
    expect(spotBackgroundProviderKind({ MC_ENABLED: 'true' })).toBe('mock');
    expect(
      spotBackgroundProviderKind({ MC_ENABLED: 'true', MC_SPOT_BACKGROUND_PROVIDER: 'scene' }),
    ).toBe('scene');
    expect(() =>
      spotBackgroundProviderKind({ MC_ENABLED: 'true', MC_SPOT_BACKGROUND_PROVIDER: 'openai' }),
    ).toThrow(/MC_SPOT_BACKGROUND_PROVIDER.*mock, scene/);
  });

  it('com o módulo desligado o valor mal escrito não derruba a montagem e vale mock', () => {
    expect(spotBackgroundProviderKind({ MC_SPOT_BACKGROUND_PROVIDER: 'openai' })).toBe('mock');
    expect(
      spotBackgroundProviderKind({ MC_ENABLED: 'false', MC_SPOT_BACKGROUND_PROVIDER: 'scene' }),
    ).toBe('mock');
  });
});

describe('spotBackgroundImageProviderFactory (provider do Nest)', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('lê MC_ENABLED e MC_SPOT_BACKGROUND_PROVIDER do ambiente', () => {
    process.env.MC_ENABLED = 'true';
    process.env.MC_SPOT_BACKGROUND_PROVIDER = 'scene';
    const provider = spotBackgroundImageProviderFactory(
      configOf({ TEMPLATE_SCENE_IMAGE_PROVIDER: 'openai' }),
      images,
    );
    expect(provider.name).toBe('openai');
  });
});
