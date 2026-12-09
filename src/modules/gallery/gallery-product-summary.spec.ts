import { productSummaryOf, splitProductFilename } from './gallery-product-summary';

describe('splitProductFilename', () => {
  it('separa a marca do resto no primeiro " - " e tira a extensão', () => {
    expect(splitProductFilename('Quaker - aveia em flocos 165g.png')).toEqual({
      brand: 'Quaker',
      rest: 'aveia em flocos 165g',
    });
  });

  it('mantém o nome inteiro, sem marca, quando não há separador', () => {
    expect(splitProductFilename('berinjela 002.png')).toEqual({
      brand: null,
      rest: 'berinjela 002',
    });
  });

  it('só o primeiro separador conta', () => {
    expect(splitProductFilename('Gran Bodega - malbec - safra 2020.jpg')).toEqual({
      brand: 'Gran Bodega',
      rest: 'malbec - safra 2020',
    });
  });
});

describe('productSummaryOf', () => {
  const quaker = {
    title: 'Aveia em Flocos',
    brand: 'Quaker',
    quantity: { unit: 'g', value: 165 },
    packageType: 'caixa',
    ean: '7892840815752',
    eanStatus: 'resolved',
    categoryPath: ['Mercearia', 'Cereais matinais e granola'],
  };

  it('usa os campos da leitura da foto', () => {
    expect(productSummaryOf('Quaker - aveia em flocos 165g.png', quaker)).toEqual({
      title: 'Aveia em Flocos',
      brand: 'Quaker',
      quantity: '165 g',
      packageType: 'caixa',
      ean: '7892840815752',
      eanStatus: 'resolved',
      category: 'Mercearia › Cereais matinais e granola',
    });
  });

  it('sem leitura, nome e marca saem do arquivo e o resto fica nulo', () => {
    expect(productSummaryOf('Tio Joao - tipo 1 5kg.jpg', null)).toEqual({
      title: 'tipo 1 5kg',
      brand: 'Tio Joao',
      quantity: null,
      packageType: null,
      ean: null,
      eanStatus: null,
      category: null,
    });
  });

  it('marca nula ou vazia na leitura cai para a do arquivo', () => {
    const summary = productSummaryOf('Nivea - cream care 90g.png', { ...quaker, brand: '  ' });
    expect(summary.brand).toBe('Nivea');
  });

  it('quantidade decimal sai com vírgula', () => {
    const summary = productSummaryOf('x.png', { quantity: { unit: 'kg', value: 1.5 } });
    expect(summary.quantity).toBe('1,5 kg');
  });

  it('quantidade sem unidade ou com valor que não é número fica nula', () => {
    expect(productSummaryOf('x.png', { quantity: { value: 2 } }).quantity).toBeNull();
    expect(
      productSummaryOf('x.png', { quantity: { unit: 'g', value: '165' } }).quantity,
    ).toBeNull();
  });

  it('categoria vazia fica nula', () => {
    expect(productSummaryOf('x.png', { categoryPath: [] }).category).toBeNull();
  });
});
