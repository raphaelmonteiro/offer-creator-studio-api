import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { SpotComposeDescriptor } from '../domain/spot-compose-descriptor';
import type { SpotComposeRuleContext } from '../domain/spot-compose-rule-context';
import type { SpotComposeContextLoader } from './spot-compose-tokens';
import { findSpotClient } from './spot-piece-client';

/**
 * Carregador do cliente (D-31): a única consulta do cliente da requisição. `client` é `null` sem `clientId` ou com o
 * cliente apagado (o 404 e o `SPOT_COMPOSE_CLIENT_GONE` saem da checagem de referência, que lê este resultado);
 * `hasLogo` é `logoUrl` nem nulo nem vazio.
 */
@Injectable()
export class SpotComposeClientContextLoader implements SpotComposeContextLoader {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async load(ctx: {
    userId: string;
    document: SpotComposeDescriptor;
  }): Promise<Pick<SpotComposeRuleContext, 'client'>> {
    const clientId = ctx.document.clientId;
    if (!clientId) return { client: null };
    const client = await findSpotClient(this.dataSource, clientId);
    return { client: client ? { id: client.id, hasLogo: Boolean(client.logoUrl?.trim()) } : null };
  }
}
