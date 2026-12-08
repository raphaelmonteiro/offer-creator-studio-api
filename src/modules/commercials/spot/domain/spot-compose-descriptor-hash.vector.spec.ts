import { createHash } from 'crypto';
import type { SpotComposeDescriptor } from './spot-compose-descriptor';
import { clientCardCopy, withClientCard } from './spot-compose-client-card.testutil';
import { composeDescriptorHash } from './spot-compose-descriptor-hash';

/**
 * Vetor de referência do `descriptorHash` (change 62, `design.md`, "Vetor de referência do hash"): o frontend afirma o
 * mesmo hexadecimal sobre o mesmo JSON. O texto abaixo é o que o `design.md` mostra, com as chaves FORA da ordem
 * alfabética de propósito, um objeto aninhado, listas, texto com acento, emoji, espaço duplo e quebra de linha, números
 * com casas decimais, campos `null` e campos opcionais ausentes (o logo sem `text`, `color`, `size` e `align`; o corte
 * `piece_edge` sem `blockId`).
 */
const VECTOR_JSON = `{
  "speech": {
    "opening": { "source": "operator", "text": "Ofertas  que cabem\\nno bolso 🛒 é só chegar!" },
    "closing": { "text": "Volte sempre, até amanhã.", "source": "suggested" }
  },
  "schemaVersion": 1,
  "format": "4:5",
  "clientId": null,
  "arrangement": null,
  "blocks": [
    {
      "z": 1, "id": "00000000-0000-4000-8000-000000000011", "type": "header", "visible": true,
      "rect": { "h": 0.12, "w": 1, "y": 0, "x": 0 },
      "band": { "kind": "none" },
      "sloganInOpening": true,
      "elements": [
        { "visible": true, "kind": "logo", "id": "00000000-0000-4000-8000-000000000020",
          "rect": { "x": 0.05, "y": 0.03, "w": 0.35, "h": 0.07 } }
      ]
    },
    {
      "type": "offers", "id": "00000000-0000-4000-8000-000000000012", "z": 2, "visible": true,
      "rect": { "x": 0.04, "y": 0.14, "w": 0.92, "h": 0.62 },
      "panel": { "enabled": false, "color": "#FFFFFF", "corners": "rounded" },
      "style": { "model": "red_seal", "cardBg": "#FFFFFF", "sealBg": "#D7261E", "priceColor": "#FFE600",
        "showOriginalPrice": true, "showUnit": true, "showBadge": false },
      "cards": [
        { "spokenOrder": 1, "price": "24,90", "originalPrice": null, "name": "Café Torrado 500g",
          "id": "00000000-0000-4000-8000-000000000031", "galleryImageId": "00000000-0000-4000-8000-000000000041",
          "unit": null, "badge": null, "rect": { "w": 0.42, "h": 0.18, "x": 0.06, "y": 0.12 } }
      ]
    },
    {
      "id": "00000000-0000-4000-8000-000000000014", "type": "character", "z": 4, "visible": true,
      "rect": { "x": 0.05, "y": 0.82, "w": 0.1675, "h": 0.18 },
      "kitId": "00000000-0000-4000-8000-000000000002", "bibleVersion": 3, "framing": "bust",
      "cut": { "ratio": 0.55, "touches": { "kind": "piece_edge", "edge": "bottom" } }
    }
  ]
}`;

/** O JSON canônico dessa peça, byte a byte (UTF-8): é a entrada do sha-256. */
const CANONICAL =
  '{"arrangement":null,"blocks":[' +
  '{"band":{"kind":"none"},"elements":[{"id":"00000000-0000-4000-8000-000000000020","kind":"logo","rect":{"h":0.07,"w":0.35,"x":0.05,"y":0.03},"visible":true}],"id":"00000000-0000-4000-8000-000000000011","rect":{"h":0.12,"w":1,"x":0,"y":0},"sloganInOpening":true,"type":"header","visible":true,"z":1},' +
  '{"cards":[{"badge":null,"galleryImageId":"00000000-0000-4000-8000-000000000041","id":"00000000-0000-4000-8000-000000000031","name":"Café Torrado 500g","originalPrice":null,"price":"24,90","rect":{"h":0.18,"w":0.42,"x":0.06,"y":0.12},"spokenOrder":1,"unit":null}],"id":"00000000-0000-4000-8000-000000000012","panel":{"color":"#FFFFFF","corners":"rounded","enabled":false},"rect":{"h":0.62,"w":0.92,"x":0.04,"y":0.14},"style":{"cardBg":"#FFFFFF","model":"red_seal","priceColor":"#FFE600","sealBg":"#D7261E","showBadge":false,"showOriginalPrice":true,"showUnit":true},"type":"offers","visible":true,"z":2},' +
  '{"bibleVersion":3,"cut":{"ratio":0.55,"touches":{"edge":"bottom","kind":"piece_edge"}},"framing":"bust","id":"00000000-0000-4000-8000-000000000014","kitId":"00000000-0000-4000-8000-000000000002","rect":{"h":0.18,"w":0.1675,"x":0.05,"y":0.82},"type":"character","visible":true,"z":4}' +
  '],"clientId":null,"format":"4:5","schemaVersion":1,' +
  '"speech":{"closing":{"source":"suggested","text":"Volte sempre, até amanhã."},"opening":{"source":"operator","text":"Ofertas que cabem no bolso 🛒 é só chegar!"}}}';

const VECTOR_HASH = 'b5141fda3bc575b53d0a02540e4e4611bd67aaecc8a062432117d974e5cdf5e2';

const vector = () => JSON.parse(VECTOR_JSON) as SpotComposeDescriptor;
const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

describe('composeDescriptorHash: vetor de referência para o frontend', () => {
  it('o hash do vetor é o hexadecimal fixado', () => {
    expect(composeDescriptorHash(vector())).toBe(VECTOR_HASH);
  });

  it('o hexadecimal é o sha-256 do JSON canônico escrito acima, em UTF-8', () => {
    expect(sha256(CANONICAL)).toBe(VECTOR_HASH);
  });

  it('espaço duplo e quebra de linha dentro de um texto viram um espaço só; as chaves não são normalizadas', () => {
    const opening = vector().speech.opening.text;

    expect(opening).toBe('Ofertas  que cabem\nno bolso 🛒 é só chegar!');
    expect(CANONICAL).toContain('"text":"Ofertas que cabem no bolso 🛒 é só chegar!"');
  });

  it('campo com undefined some do hash, como se não existisse (o logo sem text)', () => {
    const withUndefined = vector();
    Object.assign(withUndefined.blocks[0], { ghost: undefined });

    expect(composeDescriptorHash(withUndefined)).toBe(VECTOR_HASH);
  });
});

/**
 * O mesmo vetor com `style.clientCard` (change 64): a cópia do "Card Promo Amarelo" entra no JSON canônico, com as chaves
 * em ordem alfabética em todos os níveis (`clientCard` fica entre `cardBg` e `model`). O frontend afirma o mesmo
 * hexadecimal sobre o mesmo JSON. O vetor de cima não muda: sem `clientCard`, o hash é o de antes.
 */
const CARD_CANONICAL =
  '{"capturedAt":"2026-12-08T14:30:00.000Z","id":"c-amarelo","lookHash":"3f9a1c0b7d2e4a65","name":"Card Promo Amarelo",' +
  '"snapshot":{"fonts":{},"theme":{"colors":{"badgeBg":"#0E7A3B","cardBg":"#FFFFFF","priceText":"#FFE600"}}}}';
const CANONICAL_WITH_CARD = CANONICAL.replace(
  '"style":{"cardBg":"#FFFFFF","model"',
  `"style":{"cardBg":"#FFFFFF","clientCard":${CARD_CANONICAL},"model"`,
);
const VECTOR_HASH_WITH_CARD = '796142444574a56e48d18e23b75acf7f5ebd34971f4f073be7828e6fa02a1a01';

describe('composeDescriptorHash: vetor com a cópia do card do cliente', () => {
  it('o hash do vetor com a cópia é o hexadecimal fixado, e o sha-256 do JSON canônico escrito acima', () => {
    expect(CANONICAL_WITH_CARD).not.toBe(CANONICAL);
    expect(composeDescriptorHash(withClientCard(vector()))).toBe(VECTOR_HASH_WITH_CARD);
    expect(sha256(CANONICAL_WITH_CARD)).toBe(VECTOR_HASH_WITH_CARD);
  });

  it('o vetor sem a cópia segue com o hash de antes, byte a byte', () => {
    expect(composeDescriptorHash(vector())).toBe(VECTOR_HASH);
    expect(sha256(CANONICAL)).toBe(VECTOR_HASH);
  });

  it('com a cópia o hash muda com o conteúdo, e o sem cópia é diferente dos dois', () => {
    const yellow = composeDescriptorHash(withClientCard(vector()));
    const green = composeDescriptorHash(
      withClientCard(
        vector(),
        clientCardCopy({
          snapshot: {
            theme: { colors: { cardBg: '#FFFFFF', badgeBg: '#0E7A3B', priceText: '#00A651' } },
            fonts: {},
          },
        }),
      ),
    );

    expect(yellow).not.toBe(green);
    expect([yellow, green]).not.toContain(composeDescriptorHash(vector()));
  });
});
