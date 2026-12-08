import { asDescriptorDto } from '../dto/spot-compose-dto.testutil';
import {
  clientCardCopy,
  snapshotOfBytes,
  withClientCard,
} from './spot-compose-client-card.testutil';
import { composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import { SpotComposeInvalidError } from './spot-compose-errors';
import { SPOT_COMPOSE_CLIENT_CARD_SNAPSHOT_MAX_BYTES } from './spot-compose-limits';
import { assertComposeStructure } from './spot-compose-structure';

const refusalOf = (snapshot: Record<string, unknown>): SpotComposeInvalidError | null => {
  const descriptor = withClientCard(composeDescriptorFixture(), clientCardCopy({ snapshot }));
  try {
    assertComposeStructure(asDescriptorDto(descriptor));
  } catch (error) {
    if (error instanceof SpotComposeInvalidError) return error;
    throw error;
  }
  return null;
};

describe('assertComposeStructure: o teto do snapshot da cópia do card do cliente (D-10)', () => {
  it('o teto é de 65 536 bytes', () => {
    expect(SPOT_COMPOSE_CLIENT_CARD_SNAPSHOT_MAX_BYTES).toBe(65_536);
  });

  it('exatamente no teto passa', () => {
    expect(refusalOf(snapshotOfBytes(65_536))).toBeNull();
  });

  it('um byte acima é recusado, com o caminho no snapshot da cópia do bloco de ofertas', () => {
    const refusal = refusalOf(snapshotOfBytes(65_537));

    expect(refusal).toBeInstanceOf(SpotComposeInvalidError);
    expect(refusal?.path).toBe('blocks[2].style.clientCard.snapshot');
    expect(refusal?.message).toContain('grande demais para o vídeo');
  });

  it('conta bytes em UTF-8, não caracteres: 32 769 letras acentuadas passam de 65 536 bytes', () => {
    const accented = { theme: { pad: 'é'.repeat(32_769) } };

    expect(JSON.stringify(accented).length).toBeLessThan(65_536);
    expect(refusalOf(accented)?.path).toBe('blocks[2].style.clientCard.snapshot');
  });

  it('sem cópia, não há o que conferir', () => {
    expect(() => assertComposeStructure(asDescriptorDto(composeDescriptorFixture()))).not.toThrow();
  });
});
