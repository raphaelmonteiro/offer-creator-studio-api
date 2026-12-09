import type { SpotComposeClientCard, SpotComposeDescriptor } from './spot-compose-descriptor';
import { composeBlock } from './spot-compose-descriptor.testutil';

/** A cópia do "Card Promo Amarelo" do Piccin Supermercado (os valores do spec `spot-compose-document`). */
export function clientCardCopy(over: Partial<SpotComposeClientCard> = {}): SpotComposeClientCard {
  return {
    id: 'c-amarelo',
    name: 'Card Promo Amarelo',
    lookHash: '3f9a1c0b7d2e4a65',
    capturedAt: '2026-12-08T14:30:00.000Z',
    snapshot: {
      theme: { colors: { cardBg: '#FFFFFF', badgeBg: '#0E7A3B', priceText: '#FFE600' } },
      fonts: {},
    },
    ...over,
  };
}

/** Um `snapshot` cujo JSON tem exatamente `bytes` bytes em UTF-8 (o enchimento é ASCII). */
export function snapshotOfBytes(bytes: number): Record<string, unknown> {
  const empty = JSON.stringify({ theme: { pad: '' } });
  const snapshot = { theme: { pad: 'x'.repeat(bytes - empty.length) } };
  if (Buffer.byteLength(JSON.stringify(snapshot), 'utf8') !== bytes) {
    throw new Error(`não dá para montar um snapshot de ${bytes} bytes`);
  }
  return snapshot;
}

/** Põe a cópia no estilo do bloco de ofertas do descritor de teste e devolve o mesmo descritor. */
export function withClientCard(
  descriptor: SpotComposeDescriptor,
  copy: SpotComposeClientCard = clientCardCopy(),
): SpotComposeDescriptor {
  composeBlock(descriptor, 'offers').style.clientCard = copy;
  return descriptor;
}
