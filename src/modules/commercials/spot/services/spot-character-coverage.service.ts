import { Injectable } from '@nestjs/common';
import { assertCharacterUncovered } from '../domain/spot-character-coverage';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import { SpotComposeCharacterContextLoader } from './spot-compose-character-context.loader';

/**
 * A conferência de cobertura do personagem para quem cria o vídeo do modo "Compor a peça" (change 61, D-11): carrega o
 * contexto pelo mesmo carregador das regras e chama `assertCharacterUncovered`. Sem custo, antes de qualquer chamada
 * ao motor; a 62 a chama no `prepare`, na cotação e no `confirm`, no lugar da guarda da janela.
 */
@Injectable()
export class SpotCharacterCoverageService {
  constructor(private readonly loader: SpotComposeCharacterContextLoader) {}

  async assertUncovered(userId: string, descriptor: SpotComposeDescriptor): Promise<void> {
    const { character } = await this.loader.load({ userId, document: descriptor });
    assertCharacterUncovered(descriptor, character);
  }
}
