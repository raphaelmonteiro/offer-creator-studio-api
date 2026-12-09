import {
  refuseBackgroundPrompt,
  spotBackgroundRefusalMessage,
} from './spot-background-prompt-refusal';

describe('refuseBackgroundPrompt: recusa da descrição do fundo (D-7)', () => {
  it.each([
    ['Preço na descrição', 'fundo azul escrito OFERTA R$ 9,90', 'price', 'R$ 9,90'],
    ['Pedido de texto escrito', 'parede de tijolo com a frase promoção', 'text', 'frase'],
    ['Texto entre aspas', 'faixa com "Black Friday" no alto', 'text', 'Black Friday'],
    ['Pedido de logo', 'fundo vermelho com o logo do mercado', 'logo', 'logo'],
    ['Pedido de pessoa', 'feira com um vendedor sorrindo', 'person', 'vendedor'],
    ["marca d'água é logo", "fundo liso com marca d'água", 'logo', 'marca'],
    ['Plural também conta', 'feira com vendedores sorrindo', 'person', 'vendedores'],
    ['Plural de logo', 'fundo com os logos dos parceiros', 'logo', 'logos'],
    ['Plural de texto', 'cartaz com textos grandes', 'text', 'textos'],
    [
      'Valor com número continua preço',
      'bancada de feira com 10 reais na placa',
      'price',
      '10 reais',
    ],
  ])('%s: %p', (_name, prompt, category, match) => {
    expect(refuseBackgroundPrompt(prompt)).toEqual({ category, match });
  });

  it.each([
    'Raios de sol verdes, clima de feirão, sem nada escrito',
    'sem nada escrito',
    'nenhuma pessoa',
    'não quero logo',
    'nada de pessoas',
    'sem texto',
    'sem nenhum logotipo nem marca',
    'mercado',
    'textura de papel amassado, supermercado ao fundo',
    'gentileza e marcado por riscos, marcenaria',
    'Fundo verde com degradê, clima de feirão',
    'Mesa de madeira real, luz de fim de tarde',
    'estilo real com muitos reais de brilho',
    'centavos de luz dourada na bancada',
  ])('passa: %p', (prompt) => {
    expect(refuseBackgroundPrompt(prompt)).toBeNull();
  });

  describe('texto entre aspas', () => {
    it.each([
      ['curvas', 'faixa com “Super Oferta” no alto', 'Super Oferta'],
      ['francesas', 'faixa com «Liquidação» no alto', 'Liquidação'],
      ['com espaços de borda', 'placa "  Hoje  " na parede', 'Hoje'],
    ])('aspas %s', (_name, prompt, match) => {
      expect(refuseBackgroundPrompt(prompt)).toEqual({ category: 'text', match });
    });

    it('a negação não desfaz o texto entre aspas', () => {
      expect(refuseBackgroundPrompt('sem fundo liso, com "Black Friday"')).toEqual({
        category: 'text',
        match: 'Black Friday',
      });
    });

    it('vale o trecho que vem primeiro: a palavra antes das aspas', () => {
      expect(refuseBackgroundPrompt('a frase "Hoje" em destaque')).toEqual({
        category: 'text',
        match: 'frase',
      });
    });
  });

  describe('negação: até 3 palavras depois de sem, nenhum, nenhuma, nada de e não', () => {
    it('a 3ª palavra depois do negador ainda é negada', () => {
      expect(refuseBackgroundPrompt('sem brilho nem texto')).toBeNull();
    });

    it('a 4ª palavra depois do negador volta a contar', () => {
      expect(refuseBackgroundPrompt('sem muito brilho nem texto')).toEqual({
        category: 'text',
        match: 'texto',
      });
    });

    it('"nada" sozinho não nega; "nada de" nega', () => {
      expect(refuseBackgroundPrompt('nada pessoas')).toEqual({
        category: 'person',
        match: 'pessoas',
      });
      expect(refuseBackgroundPrompt('nada de pessoas')).toBeNull();
    });

    it('a negação vale só para o termo que ela alcança: o seguinte conta', () => {
      expect(refuseBackgroundPrompt('sem texto, mas com a frase promoção')).toEqual({
        category: 'text',
        match: 'frase',
      });
    });

    it('o negador depois do termo não nega', () => {
      expect(refuseBackgroundPrompt('logo, não')).toEqual({ category: 'logo', match: 'logo' });
    });

    it('"sem" e "não" valem sem acento e em maiúsculas', () => {
      expect(refuseBackgroundPrompt('NÃO QUERO LOGO')).toBeNull();
      expect(refuseBackgroundPrompt('Nao quero Pessoas')).toBeNull();
    });
  });

  describe('sem acento e sem diferença de maiúsculas, com o trecho como foi escrito', () => {
    it.each([
      ['TÍTULO grande', 'text', 'TÍTULO'],
      ['Familia feliz', 'person', 'Familia'],
      ['uma CRIANÇA brincando', 'person', 'CRIANÇA'],
      ['MARCA famosa', 'logo', 'MARCA'],
      ['fundo com oferta escrita', 'text', 'oferta escrita'],
    ])('%p', (prompt, category, match) => {
      expect(refuseBackgroundPrompt(prompt)).toEqual({ category, match });
    });

    it('"sem oferta escrita" passa', () => {
      expect(refuseBackgroundPrompt('sem oferta escrita')).toBeNull();
    });
  });

  describe('ordem das categorias: preço, texto, logo, pessoa', () => {
    it('preço antes de texto, de logo e de pessoa, em qualquer posição', () => {
      expect(refuseBackgroundPrompt('pessoas com o logo e a frase por R$ 5,00')).toEqual({
        category: 'price',
        match: 'R$ 5,00',
      });
    });

    it('texto antes de logo e de pessoa', () => {
      expect(refuseBackgroundPrompt('logo e pessoas com a frase promoção')).toEqual({
        category: 'text',
        match: 'frase',
      });
    });

    it('logo antes de pessoa', () => {
      expect(refuseBackgroundPrompt('pessoas com o logo')).toEqual({
        category: 'logo',
        match: 'logo',
      });
    });

    it('os valores com número que o spot recusa valem aqui, e a palavra solta de dinheiro não (D-22)', () => {
      for (const prompt of ['fundo com 9,90', 'fundo de 10 reais', 'fundo com 90 centavos']) {
        expect(refuseBackgroundPrompt(prompt)?.category).toBe('price');
      }
      expect(refuseBackgroundPrompt('fundo com centavos')).toBeNull();
    });
  });
});

describe('spotBackgroundRefusalMessage: mensagens da D-7', () => {
  it.each([
    [
      { category: 'price', match: 'R$ 9,90' },
      'O fundo não leva texto nem preço. Eles vão nos cards, no cabeçalho e no rodapé. Tire da descrição: "R$ 9,90".',
    ],
    [
      { category: 'text', match: 'frase' },
      'O fundo não leva texto nem preço. Eles vão nos cards, no cabeçalho e no rodapé. Tire da descrição: "frase".',
    ],
    [
      { category: 'logo', match: 'logo' },
      'O fundo não leva logo. O logo do cliente vai no cabeçalho. Tire da descrição: "logo".',
    ],
    [
      { category: 'person', match: 'vendedor' },
      'O fundo não leva pessoas. O personagem entra por cima, na parte Personagem. Tire da descrição: "vendedor".',
    ],
  ] as const)('%j', (refusal, message) => {
    expect(spotBackgroundRefusalMessage({ ...refusal })).toBe(message);
  });
});
