import { spotComposedConfig, SpotComposedConfig } from './spot-compose-config';
import { COMPOSE_IDS } from './spot-compose-descriptor.testutil';
import { composeDescriptorFixture } from './spot-compose-descriptor.testutil';
import type { SpotComposeIssueInput } from './spot-compose-issue';
import type { SpotComposeDocumentRuleContext } from './spot-compose-rule-context';

/** A configuração do modo com os padrões (12 cards, logo 20%, personagem 18%), o limite de fundos em 4 (o produto usa 15; os testes do limite contam com um número pequeno) e o token `spot` ligado. */
export function composeConfigFixture(
  overrides: Partial<SpotComposedConfig> = {},
): SpotComposedConfig {
  const config = spotComposedConfig({
    MC_FORMATS: 'spot',
    MC_SPOT_COMPOSED_ENABLED: 'true',
    MC_SPOT_BACKGROUND_MAX_PER_PIECE: '4',
  } as NodeJS.ProcessEnv);
  return { ...config, ...overrides };
}

/** O contexto das regras: cliente com logo, sem descritor salvo. */
export function composeRuleContext(
  overrides: Partial<SpotComposeDocumentRuleContext> = {},
): SpotComposeDocumentRuleContext {
  return {
    config: composeConfigFixture(),
    saved: null,
    client: { id: COMPOSE_IDS.client, hasLogo: true },
    galleryUrls: new Map(),
    ...overrides,
  };
}

/** A entrada das pendências: o descritor de teste, qualidade `economico`, gesto `apresenta`, nenhuma referência faltando. */
export function composeIssueInput(
  overrides: Partial<SpotComposeIssueInput> = {},
): SpotComposeIssueInput {
  return {
    document: composeDescriptorFixture(),
    tier: 'economico',
    preset: 'apresenta',
    config: composeConfigFixture(),
    missingRefs: [],
    client: { id: COMPOSE_IDS.client, hasLogo: true },
    galleryUrls: new Map(),
    ...overrides,
  };
}
