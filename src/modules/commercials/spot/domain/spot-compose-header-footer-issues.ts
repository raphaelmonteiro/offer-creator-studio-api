import { composeBlocksOf } from './spot-compose-blocks-of';
import type { SpotComposeElement } from './spot-compose-descriptor';
import { composeIssue, SPOT_COMPOSE_PARTS, SpotComposeIssueRule } from './spot-compose-issue';

/** Partes da tela do topo (a do cliente, `SPOT_COMPOSE_PARTS.client`) e do rodapé. */
const HEADER_PART = SPOT_COMPOSE_PARTS.client;
const FOOTER_PART = 4;

type TextElement = Extract<SpotComposeElement, { text: string }>;

const TEXT_EMPTY_MESSAGES: Record<Exclude<TextElement['kind'], 'text'>, string> = {
  slogan: 'O slogan está vazio. Escreva o slogan ou esconda o slogan.',
  address: 'O endereço está vazio. Escreva o endereço ou esconda o endereço.',
  phone: 'O telefone está vazio. Escreva o telefone ou esconda o telefone.',
  validity: 'A validade está vazia. Escreva a validade ou esconda a validade.',
};

const FREE_TEXT_EMPTY_MESSAGES = {
  header: 'O texto livre do topo está vazio. Escreva o texto ou remova o texto livre.',
  footer: 'O texto livre do rodapé está vazio. Escreva o texto ou remova o texto livre.',
} as const;

/**
 * O logo visível de um topo visível sem cliente ou com um cliente sem logo cadastrado (D-6). Cliente apagado fica com
 * `SPOT_COMPOSE_CLIENT_GONE` (`clientGoneIssue`), e o `client` da entrada, que vem `null` nesse caso, não vira "sem logo".
 */
export const headerLogoIssues: SpotComposeIssueRule = ({ document, client }) =>
  composeBlocksOf(document, 'header')
    .filter((block) => block.visible)
    .flatMap((block) => {
      const logo = block.elements.find((element) => element.kind === 'logo' && element.visible);
      const where = {
        part: HEADER_PART,
        blockId: block.id,
        elementId: logo?.id,
        field: 'clientId',
      };
      if (!logo) return [];
      if (!document.clientId) {
        return [
          composeIssue('SPOT_COMPOSE_LOGO_CLIENT_MISSING', 'Escolha o cliente do logo.', where),
        ];
      }
      if (client?.hasLogo !== false) return [];
      return [
        composeIssue(
          'SPOT_COMPOSE_CLIENT_NO_LOGO',
          'O cliente não tem logo cadastrado. Escolha outro cliente ou esconda o logo.',
          where,
        ),
      ];
    });

/** Slogan, endereço, telefone, validade ou texto livre visível, num bloco visível, sem nada além de espaços (D-7). */
export const emptyTextIssues: SpotComposeIssueRule = ({ document }) =>
  (['header', 'footer'] as const).flatMap((type) =>
    composeBlocksOf(document, type)
      .filter((block) => block.visible)
      .flatMap((block) =>
        block.elements
          .filter((element): element is TextElement => 'text' in element)
          .filter((element) => element.visible && element.text.trim() === '')
          .map((element) =>
            composeIssue(
              'SPOT_COMPOSE_TEXT_EMPTY',
              element.kind === 'text'
                ? FREE_TEXT_EMPTY_MESSAGES[type]
                : TEXT_EMPTY_MESSAGES[element.kind],
              {
                part: type === 'header' ? HEADER_PART : FOOTER_PART,
                blockId: block.id,
                elementId: element.id,
                field: 'text',
              },
            ),
          ),
      ),
  );
