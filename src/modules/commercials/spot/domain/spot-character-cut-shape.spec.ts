import { plainToInstance } from 'class-transformer';
import { assertCharacterCutShape } from './spot-character-cut-shape';
import { assertComposeStructure } from './spot-compose-structure';
import { composeDescriptorFixture, COMPOSE_IDS } from './spot-compose-descriptor.testutil';
import { SpotComposeDescriptorDto } from '../dto/spot-compose-descriptor.dto';
import type { SpotComposeCharacterBlockDto } from '../dto/spot-compose-character-block.dto';
import { SpotComposeInvalidError } from './spot-compose-errors';

type Cut = SpotComposeCharacterBlockDto['cut'];
const PATH = 'blocks[4]';
const blockOf = (framing: SpotComposeCharacterBlockDto['framing'], cut: Cut) =>
  ({ framing, cut }) as SpotComposeCharacterBlockDto;
const invalid = (
  framing: SpotComposeCharacterBlockDto['framing'],
  cut: Cut,
): SpotComposeInvalidError => {
  try {
    assertCharacterCutShape(blockOf(framing, cut), PATH);
  } catch (err) {
    return err as SpotComposeInvalidError;
  }
  throw new Error('a forma deveria ser recusada');
};
const valid = (framing: SpotComposeCharacterBlockDto['framing'], cut: Cut) =>
  expect(() => assertCharacterCutShape(blockOf(framing, cut), PATH)).not.toThrow();

describe('assertCharacterCutShape (400, D-1 e D-2)', () => {
  it('busto e meio corpo exigem cut.ratio; null e ausente são recusados', () => {
    expect(invalid('bust', { ratio: null, touches: null })).toMatchObject({
      path: 'blocks[4].cut.ratio',
    });
    expect(invalid('half_body', {})).toMatchObject({ path: 'blocks[4].cut.ratio' });
    valid('bust', { ratio: 0.44, touches: null });
    valid('half_body', { ratio: 0.7 });
  });

  it('a linha vai até 0,95 da altura: 0,95 vale e 0,96 não', () => {
    valid('bust', { ratio: 0.95 });
    expect(invalid('bust', { ratio: 0.96 })).toMatchObject({ path: 'blocks[4].cut.ratio' });
  });

  it('a linha do busto e do meio corpo só encosta em borda de cima ou de baixo', () => {
    valid('bust', { ratio: 0.44, touches: { kind: 'piece_edge', edge: 'bottom' } });
    valid('bust', {
      ratio: 0.44,
      touches: { kind: 'block_edge', edge: 'top', blockId: COMPOSE_IDS.offers },
    });
    expect(
      invalid('bust', { ratio: 0.44, touches: { kind: 'piece_edge', edge: 'left' } }),
    ).toMatchObject({
      path: 'blocks[4].cut.touches.edge',
    });
    expect(
      invalid('half_body', { ratio: 0.7, touches: { kind: 'piece_edge', edge: 'right' } }),
    ).toMatchObject({
      path: 'blocks[4].cut.touches.edge',
    });
  });

  it('o inteiro e o cortado na borda não têm ratio; o touches deles a tela grava e o servidor não confere', () => {
    valid('full', { ratio: null, touches: null });
    valid('full', {});
    valid('edge_cut', { ratio: null, touches: { kind: 'piece_edge', edge: 'left' } });
    valid('full', { ratio: null, touches: { kind: 'piece_edge', edge: 'bottom' } });
    const blockEdge = { kind: 'block_edge', edge: 'top', blockId: COMPOSE_IDS.offers } as const;
    valid('full', { ratio: null, touches: blockEdge });
    valid('edge_cut', { ratio: null, touches: blockEdge });
    expect(invalid('full', { ratio: 0.5 })).toMatchObject({ path: 'blocks[4].cut.ratio' });
    expect(invalid('edge_cut', { ratio: 0.5 })).toMatchObject({ path: 'blocks[4].cut.ratio' });
  });
});

describe('a estrutura do descritor chama a forma do corte', () => {
  it('um busto sem linha no descritor inteiro é 400 SPOT_COMPOSE_DOCUMENT_INVALID, com o caminho do bloco', () => {
    const body = composeDescriptorFixture();
    const character = body.blocks[4] as { framing: string; cut: Cut };
    character.framing = 'bust';
    const dto = plainToInstance(SpotComposeDescriptorDto, body);
    expect(() => assertComposeStructure(dto)).toThrow(
      expect.objectContaining({ path: 'blocks[4].cut.ratio' }),
    );
  });

  it('o descritor de teste (inteiro, sem linha) passa', () => {
    const dto = plainToInstance(SpotComposeDescriptorDto, composeDescriptorFixture());
    expect(() => assertComposeStructure(dto)).not.toThrow();
  });
});
