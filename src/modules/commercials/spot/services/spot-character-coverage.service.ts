import { Injectable } from '@nestjs/common';
import { assertCharacterUncovered } from '../domain/spot-character-coverage';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotDocument } from '../domain/spot-document';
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

  /**
   * A guarda do personagem do spot (C-6, change 62): no spot composto confere o descritor congelado em `art.composed`; nos
   * outros modos não faz nada, porque a guarda deles é a da janela (`assertRegionFree`, que já roda nos mesmos pontos).
   */
  async assertSpotUncovered(userId: string, document: SpotDocument): Promise<void> {
    if (document.art.kind !== 'composed') return;
    await this.assertUncovered(userId, document.art.composed.descriptor);
  }
}
