import {
  escapeXml,
  fitName,
  glueUnits,
  inkFor,
  priceLabel,
  SPOT_PRICE_MIN_FONT_PX,
  textWidthEm,
} from './spot-piece-text';

describe('spot-piece-text', () => {
  it('escapeXml remove caracteres proibidos em XML 1.0 e mantém tab/quebra de linha (R1)', () => {
    expect(escapeXml('Arroz \u0007 Tio\u0000')).toBe('Arroz  Tio');
    expect(escapeXml('a\tb\nc')).toBe('a\tb\nc');
  });

  it('escapeXml protege o SVG', () => {
    expect(escapeXml(`Tom & Jerry <b> "x" 'y'`)).toBe(
      'Tom &amp; Jerry &lt;b&gt; &quot;x&quot; &apos;y&apos;',
    );
  });

  it('inkFor: fundo claro → tinta escura; fundo escuro → tinta clara', () => {
    expect(inkFor('#FFFFFF').ink).toBe('#111111');
    expect(inkFor('#1F4E79').ink).toBe('#FFFFFF');
    expect(inkFor('#FFD400').ink).toBe('#111111');
  });

  it('textWidthEm é determinístico e cresce com o texto', () => {
    expect(textWidthEm('Arroz')).toBe(textWidthEm('Arroz'));
    expect(textWidthEm('Arroz Tio João')).toBeGreaterThan(textWidthEm('Arroz'));
  });

  describe('unidade inseparável do número (O8)', () => {
    it('glueUnits junta unidade ao número anterior e preserva o resto', () => {
      expect(glueUnits(['Arroz', 'Tipo', '1', '5', 'kg'])).toEqual(['Arroz', 'Tipo', '1', '5 kg']);
      expect(glueUnits(['Leite', 'Integral', '1', 'L'])).toEqual(['Leite', 'Integral', '1 L']);
      expect(glueUnits(['Feijão', 'kg'])).toEqual(['Feijão', 'kg']);
      expect(glueUnits(['Café', '500', 'g'])).toEqual(['Café', '500 g']);
      expect(glueUnits(['Café', '500', 'gr'])).toEqual(['Café', '500 gr']);
      expect(glueUnits(['Óleo', '2', 'lts'])).toEqual(['Óleo', '2 lts']);
      expect(glueUnits(['Açúcar', '5', 'kgs'])).toEqual(['Açúcar', '5 kgs']);
      expect(glueUnits(['Ovos', '12', 'unid'])).toEqual(['Ovos', '12 unid']);
      expect(glueUnits(['Pão', '6', 'pc'])).toEqual(['Pão', '6 pc']);
    });

    it.each([
      'Arroz Tipo 1 5 kg',
      'Leite Integral 1 L',
      'Café Torrado 500 g',
      'Azeite Extra 1,5 L',
    ])('"%s": nenhuma linha termina isolada na unidade, em nenhuma largura', (name) => {
      for (let width = 140; width <= 520; width += 4) {
        const { lines } = fitName(name, width, 100);
        for (const line of lines)
          expect(line.trim()).not.toMatch(/^(kg|kgs|g|gr|l|lt|lts|ml|unid|pc)$/i);
      }
    });
  });

  describe('fitName', () => {
    it('nome curto cabe em 1 linha com fonte grande', () => {
      const fitted = fitName('Arroz', 460, 100);
      expect(fitted.lines).toEqual(['Arroz']);
      expect(fitted.fontPx).toBeGreaterThan(30);
    });

    it('nome longo quebra em até 2 linhas dentro da largura', () => {
      const fitted = fitName('Arroz Branco Tipo 1 Tio João Pacote 5kg', 300, 90);
      expect(fitted.lines.length).toBeLessThanOrEqual(2);
      for (const line of fitted.lines) {
        expect(textWidthEm(line) * fitted.fontPx).toBeLessThanOrEqual(300 + 1);
      }
    });

    it('nome gigante vira reticências no tamanho mínimo, sem estourar a caixa', () => {
      const name = 'Superlongonomedeprodutoquenuncacabe '.repeat(6).trim();
      const fitted = fitName(name, 250, 60);
      expect(fitted.fontPx).toBe(18);
      expect(fitted.lines.length).toBeLessThanOrEqual(2);
      expect(fitted.lines.join('')).toContain('…');
      for (const line of fitted.lines) {
        expect(textWidthEm(line) * fitted.fontPx).toBeLessThanOrEqual(250 + 1);
      }
    });

    it('é determinístico', () => {
      expect(fitName('Leite Integral 1L', 280, 70)).toEqual(fitName('Leite Integral 1L', 280, 70));
    });
  });

  describe('priceLabel', () => {
    it('preço >= 40 px, com R$ e sem unidade', () => {
      const label = priceLabel('24,90', null, 460, 120);
      expect(label.main).toBe('R$ 24,90');
      expect(label.unit).toBeNull();
      expect(label.mainPx).toBeGreaterThanOrEqual(SPOT_PRICE_MIN_FONT_PX);
    });

    it('unidade vira sufixo menor "/ kg" (sem duplicar a barra)', () => {
      const a = priceLabel('24,90', 'kg', 460, 120);
      expect(a.unit).toBe('/ kg');
      expect(a.unitPx).toBeLessThan(a.mainPx);
      expect(priceLabel('24,90', '/ kg', 460, 120).unit).toBe('/ kg');
    });

    it('pior caso (4 dígitos, célula estreita) mantém 40 px', () => {
      expect(priceLabel('1234,90', null, 268, 52).mainPx).toBe(40);
    });
  });
});
