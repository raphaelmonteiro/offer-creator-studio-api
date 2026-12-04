import { BACKGROUND_PROMPT_RULES, buildBackgroundPrompt } from './spot-background-prompt';

describe('buildBackgroundPrompt', () => {
  const prompt = 'Raios de sol verdes, clima de feirão, sem nada escrito';

  it('contém a descrição, o formato e a linha de regras, nessa ordem depois da frase de abertura', () => {
    const text = buildBackgroundPrompt({ prompt, format: '9:16' });
    const lines = text.split('\n');

    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain('9:16');
    expect(lines[2]).toBe(`Descrição: ${prompt}`);
    expect(lines[3]).toBe(BACKGROUND_PROMPT_RULES);
  });

  it('a linha de regras é a do requisito', () => {
    expect(BACKGROUND_PROMPT_RULES).toBe(
      'Regras: sem texto legível, sem letras ou números, sem logotipos, sem preços, sem produtos de marcas reais e sem pessoas identificáveis.',
    );
  });

  it('o formato 4:5 troca a linha do formato e o 9:16 não aparece', () => {
    const text = buildBackgroundPrompt({ prompt, format: '4:5' });

    expect(text).toContain('Formato 4:5');
    expect(text).not.toContain('9:16');
  });

  it('a descrição entra como foi escrita, sem ser cortada', () => {
    const long = 'a'.repeat(300);

    expect(buildBackgroundPrompt({ prompt: long, format: '4:5' })).toContain(`Descrição: ${long}`);
  });
});
