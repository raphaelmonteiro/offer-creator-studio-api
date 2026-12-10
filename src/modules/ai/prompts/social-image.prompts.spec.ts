import {
  buildSocialImageTranslationSystemPrompt,
  SOCIAL_IMAGE_REFERENCE_VISION_PROMPT,
} from './social-image.prompts';

const none = { previousImage: false, referenceCount: 0 };

describe('buildSocialImageTranslationSystemPrompt', () => {
  it('edição: começa pela regra de preservação e não traz zonas de encarte', () => {
    const prompt = buildSocialImageTranslationSystemPrompt({
      widthCm: 1080,
      heightCm: 1080,
      useEditEndpoint: true,
      inputImages: { previousImage: true, referenceCount: 0 },
      referenceStyleDescription: '',
    });
    expect(prompt).toContain('PRESERVE EVERYTHING EXACTLY AS IS. ONLY change:');
    expect(prompt).toContain('image 1, the only input');
    expect(prompt).not.toMatch(/header|footer|flyer|25%/i);
  });

  it('geração sem entradas: não lista imagens de entrada e pede área limpa para o texto', () => {
    const prompt = buildSocialImageTranslationSystemPrompt({
      widthCm: 1080,
      heightCm: 1080,
      useEditEndpoint: false,
      inputImages: none,
      referenceStyleDescription: '',
    });
    expect(prompt).not.toContain('INPUT IMAGES');
    expect(prompt).toContain('calm, uncluttered area');
    expect(prompt).toContain('No readable text');
    expect(prompt).not.toMatch(/supermarket flyer|3 vertical zones|top 25%/i);
  });

  it('numera as imagens na ordem do envio: versão anterior primeiro, depois as referências', () => {
    const prompt = buildSocialImageTranslationSystemPrompt({
      widthCm: 1080,
      heightCm: 1350,
      useEditEndpoint: false,
      inputImages: { previousImage: true, referenceCount: 2 },
      referenceStyleDescription: '',
    });
    expect(prompt).toContain('Image 1 is the current version of the post.');
    expect(prompt).toContain('Image 2 is user reference 1.');
    expect(prompt).toContain('Image 3 is user reference 2.');
    expect(prompt.indexOf('Image 1 is')).toBeLessThan(prompt.indexOf('Image 2 is'));
  });

  it('sem versão anterior, a primeira referência é a imagem 1', () => {
    const prompt = buildSocialImageTranslationSystemPrompt({
      widthCm: 1080,
      heightCm: 1080,
      useEditEndpoint: false,
      inputImages: { previousImage: false, referenceCount: 1 },
      referenceStyleDescription: '',
    });
    expect(prompt).toContain('Image 1 is user reference 1.');
    expect(prompt).not.toContain('current version');
  });

  it.each([
    [1080, 1080, 'square'],
    [1080, 1350, 'portrait'],
    [1080, 1920, 'portrait'],
    [1920, 1080, 'landscape'],
  ])('formato %sx%s é descrito como %s', (w, h, orientation) => {
    const prompt = buildSocialImageTranslationSystemPrompt({
      widthCm: w,
      heightCm: h,
      useEditEndpoint: false,
      inputImages: none,
      referenceStyleDescription: '',
    });
    expect(prompt).toContain(`a ${orientation} frame`);
  });

  it('a análise de visão do social não fala em zonas de encarte', () => {
    expect(SOCIAL_IMAGE_REFERENCE_VISION_PROMPT).not.toMatch(/HEADER|top 30%|FOOTER/);
  });
});
