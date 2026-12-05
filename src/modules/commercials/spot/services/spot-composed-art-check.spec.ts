import {
  composeBlock,
  composeDescriptorFixture,
  composeId,
} from '../domain/spot-compose-descriptor.testutil';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { SpotRuleError } from '../domain/spot-errors';
import { checkComposedArt } from './spot-composed-art-check';
import { backPlane, composedPng, frontPlane } from './spot-composed-art.testutil';

/** O Fazendeiro atrás do bloco de ofertas (z 1,5): ofertas e rodapé ficam na frente dele. */
function behindOffers(): SpotComposeDescriptor {
  const descriptor = composeDescriptorFixture();
  composeBlock(descriptor, 'character').z = 1.5;
  return descriptor;
}

async function mismatchOf(check: Promise<void>): Promise<string> {
  try {
    await check;
  } catch (err) {
    expect(err).toBeInstanceOf(SpotRuleError);
    expect((err as SpotRuleError).code).toBe('SPOT_COMPOSE_ART_MISMATCH');
    return (err as SpotRuleError).message;
  }
  throw new Error('a conferência deveria recusar');
}

/** O bloco de ofertas do 9:16 em px: x 43,2, y 268,8, largura 993,6 e altura 1190,4. */
const INSIDE_OFFERS = { x: 120, y: 400, w: 300, h: 200, color: '#FFFFFF' };

describe('checkComposedArt: a coerência com a peça (422 SPOT_COMPOSE_ART_MISMATCH)', () => {
  it('personagem acima de todos os blocos: só a arte de trás, e passa', async () => {
    await expect(
      checkComposedArt(composeDescriptorFixture(), {
        art: await backPlane('9:16'),
        foreground: null,
      }),
    ).resolves.toBeUndefined();
  });

  it('personagem atrás das ofertas: a arte de trás e a da frente com os cards dentro do bloco passam', async () => {
    await expect(
      checkComposedArt(behindOffers(), {
        art: await backPlane('9:16'),
        foreground: await frontPlane('9:16', [INSIDE_OFFERS]),
      }),
    ).resolves.toBeUndefined();
  });

  it('arte de trás com transparência: "A arte de trás não pode ter partes transparentes.", e o retângulo com alfa por cima do fundo opaco não é transparência', async () => {
    const art = await backPlane('9:16', [
      { x: 10, y: 10, w: 1, h: 1, color: '#0E7A3B', alpha: 0.9 },
    ]);
    await expect(
      checkComposedArt(composeDescriptorFixture(), { art, foreground: null }),
    ).resolves.toBeUndefined();
    const hole = await composedPng('9:16', { color: '#0E7A3B', alpha: 0.99 });
    expect(
      await mismatchOf(
        checkComposedArt(composeDescriptorFixture(), { art: hole, foreground: null }),
      ),
    ).toBe('A arte de trás não pode ter partes transparentes.');
  });

  it('frente faltando: o personagem está atrás das ofertas e só a arte de trás chega', async () => {
    expect(
      await mismatchOf(
        checkComposedArt(behindOffers(), { art: await backPlane('9:16'), foreground: null }),
      ),
    ).toBe('Falta o plano da frente: há blocos na frente do personagem.');
  });

  it('frente sem bloco na frente: o personagem acima de todos e o plano da frente chega', async () => {
    expect(
      await mismatchOf(
        checkComposedArt(composeDescriptorFixture(), {
          art: await backPlane('9:16'),
          foreground: await frontPlane('9:16', [INSIDE_OFFERS]),
        }),
      ),
    ).toBe('A peça não tem blocos na frente do personagem; envie só a arte.');
  });

  it('bloco escondido não conta como "na frente": ofertas e rodapé escondidos pedem só a arte', async () => {
    const descriptor = behindOffers();
    composeBlock(descriptor, 'offers').visible = false;
    composeBlock(descriptor, 'footer').visible = false;
    await expect(
      checkComposedArt(descriptor, { art: await backPlane('9:16'), foreground: null }),
    ).resolves.toBeUndefined();
    expect(
      await mismatchOf(
        checkComposedArt(descriptor, {
          art: await backPlane('9:16'),
          foreground: await frontPlane('9:16', [INSIDE_OFFERS]),
        }),
      ),
    ).toBe('A peça não tem blocos na frente do personagem; envie só a arte.');
  });

  it('frente com desenho no canto de cima, fora do bloco de ofertas', async () => {
    const foreground = await frontPlane('9:16', [{ x: 0, y: 0, w: 120, h: 60, color: '#FFFFFF' }]);
    expect(
      await mismatchOf(
        checkComposedArt(behindOffers(), { art: await backPlane('9:16'), foreground }),
      ),
    ).toBe('O plano da frente tem desenho fora dos blocos que ficam na frente do personagem.');
  });

  it('folga de 4 px: o pixel a 4 px da borda do bloco passa e o de 5 px reprova', async () => {
    // a borda esquerda das ofertas é 43,2 px; com a folga o piso é o pixel 39
    const draw = (x: number) => frontPlane('9:16', [{ x, y: 800, w: 1, h: 1, color: '#FFFFFF' }]);
    await expect(
      checkComposedArt(behindOffers(), {
        art: await backPlane('9:16'),
        foreground: await draw(39),
      }),
    ).resolves.toBeUndefined();
    expect(
      await mismatchOf(
        checkComposedArt(behindOffers(), {
          art: await backPlane('9:16'),
          foreground: await draw(38),
        }),
      ),
    ).toBe('O plano da frente tem desenho fora dos blocos que ficam na frente do personagem.');
  });

  it('rodapé na frente: o desenho dentro dele passa; só os blocos acima do personagem valem (o topo, atrás, não)', async () => {
    const inFooter = { x: 100, y: 1600, w: 200, h: 100, color: '#171717' };
    const inHeader = { x: 100, y: 20, w: 200, h: 100, color: '#171717' };
    await expect(
      checkComposedArt(behindOffers(), {
        art: await backPlane('9:16'),
        foreground: await frontPlane('9:16', [inFooter]),
      }),
    ).resolves.toBeUndefined();
    expect(
      await mismatchOf(
        checkComposedArt(behindOffers(), {
          art: await backPlane('9:16'),
          foreground: await frontPlane('9:16', [inHeader]),
        }),
      ),
    ).toBe('O plano da frente tem desenho fora dos blocos que ficam na frente do personagem.');
  });

  it('a cauda do serrilhado (alfa 15) fora do bloco é ignorada, e o alfa 16 já conta como desenho', async () => {
    const tail = (alpha: number) =>
      frontPlane('9:16', [{ x: 10, y: 10, w: 4, h: 4, color: '#FFFFFF', alpha: alpha / 255 }]);
    await expect(
      checkComposedArt(behindOffers(), {
        art: await backPlane('9:16'),
        foreground: await tail(15),
      }),
    ).resolves.toBeUndefined();
    expect(
      await mismatchOf(
        checkComposedArt(behindOffers(), {
          art: await backPlane('9:16'),
          foreground: await tail(16),
        }),
      ),
    ).toBe('O plano da frente tem desenho fora dos blocos que ficam na frente do personagem.');
  });
});

describe('checkComposedArt: o fundo sólido num ponto livre (D-14)', () => {
  const MESSAGE = 'A arte não confere com o fundo da peça. Atualize a página e tente de novo.';
  const white = () => composedPng('9:16', { color: '#FFFFFF' });
  const offByte = (delta: number) =>
    composedPng('9:16', { color: `#${(0x0e + delta).toString(16).padStart(2, '0')}7A3B` });

  it('fundo #0E7A3B no descritor e #FFFFFF no ponto livre da arte', async () => {
    expect(
      await mismatchOf(
        checkComposedArt(composeDescriptorFixture(), { art: await white(), foreground: null }),
      ),
    ).toBe(MESSAGE);
  });

  it('a diferença de 3 por canal passa e a de 4 reprova', async () => {
    await expect(
      checkComposedArt(composeDescriptorFixture(), { art: await offByte(3), foreground: null }),
    ).resolves.toBeUndefined();
    expect(
      await mismatchOf(
        checkComposedArt(composeDescriptorFixture(), { art: await offByte(4), foreground: null }),
      ),
    ).toBe(MESSAGE);
  });

  it('a cor dos blocos não conta: o ponto é um que nenhum bloco visível cobre, mesmo com o verde coberto de branco', async () => {
    const covered = await backPlane('9:16', [
      { x: 0, y: 0, w: 1080, h: 230, color: '#FFFFFF' },
      { x: 0, y: 270, w: 1080, h: 1190, color: '#FFFFFF' },
      { x: 0, y: 1540, w: 1080, h: 380, color: '#FFFFFF' },
    ]);
    await expect(
      checkComposedArt(composeDescriptorFixture(), { art: covered, foreground: null }),
    ).resolves.toBeUndefined();
  });

  it('fundo em gradiente, de IA ou escondido: sem conferência de cor', async () => {
    const gradient = composeDescriptorFixture();
    composeBlock(gradient, 'background').fill = {
      kind: 'gradient',
      from: '#000000',
      to: '#FFFFFF',
      angleDeg: 90,
    };
    const ai = composeDescriptorFixture();
    composeBlock(ai, 'background').fill = { kind: 'ai', imageId: composeId(99) };
    const hidden = composeDescriptorFixture();
    composeBlock(hidden, 'background').visible = false;
    for (const descriptor of [gradient, ai, hidden]) {
      await expect(
        checkComposedArt(descriptor, { art: await white(), foreground: null }),
      ).resolves.toBeUndefined();
    }
  });

  it('sem ponto livre (blocos cobrem a peça toda): nada a conferir, a arte passa', async () => {
    const descriptor = composeDescriptorFixture();
    composeBlock(descriptor, 'header').rect = { x: 0, y: 0, w: 1, h: 1 };
    await expect(
      checkComposedArt(descriptor, { art: await white(), foreground: null }),
    ).resolves.toBeUndefined();
  });

  it('o bloco escondido libera a área: com o rodapé escondido o ponto livre passa a ser o do rodapé, e a cor dele vale', async () => {
    const descriptor = composeDescriptorFixture();
    composeBlock(descriptor, 'header').rect = { x: 0, y: 0, w: 1, h: 0.8 };
    composeBlock(descriptor, 'header').elements.forEach((element) => (element.visible = false));
    composeBlock(descriptor, 'offers').rect = { x: 0, y: 0, w: 1, h: 0.8 };
    composeBlock(descriptor, 'offers').cards.forEach(
      (card) => (card.rect = { x: 0.1, y: 0.1, w: 0.2, h: 0.1 }),
    );
    composeBlock(descriptor, 'footer').visible = false;
    const wrongOnlyAtFooter = await backPlane('9:16', [
      { x: 0, y: 1500, w: 1080, h: 420, color: '#FFFFFF' },
    ]);
    expect(
      await mismatchOf(checkComposedArt(descriptor, { art: wrongOnlyAtFooter, foreground: null })),
    ).toBe(MESSAGE);
  });
});
