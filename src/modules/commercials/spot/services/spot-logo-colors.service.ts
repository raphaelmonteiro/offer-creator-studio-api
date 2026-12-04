import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as sharp from 'sharp';
import { McStorageService } from '../../services/mc-storage.service';
import { logoColorsOf, SpotLogoColor } from '../domain/spot-logo-colors';
import { SpotRuleError } from '../domain/spot-errors';
import { resolveSpotPieceClient } from './spot-piece-client';

/** A resposta da rota das cores do logo (contrato da 58). */
export interface SpotLogoColorsView {
  clientId: string;
  hasLogo: boolean;
  colors: SpotLogoColor[];
}

/** Lado maior do logo reduzido para contar as cores: 64 px bastam e o custo é fixo. */
const REDUCED_EDGE_PX = 64;
/** Quantos logos o cache em memória guarda (o mais antigo sai primeiro). */
const CACHE_MAX = 200;

/**
 * `GET …/clients/:clientId/logo-colors` (change 58, D-3): lê o logo do cliente em `uploads` e devolve até 3 cores dele.
 * Sem custo e sem chamada externa. Cliente inexistente é 404 `CLIENT_NOT_FOUND` (o mesmo de `resolveSpotPieceClient`);
 * cliente sem logo ou com o arquivo sumido é `hasLogo: false`, e logo que a imagem não abre é `hasLogo: true` sem cor.
 * O resultado fica em memória por `(clientId, logoUrl)`: trocar o logo muda a URL e, com ela, a chave.
 */
@Injectable()
export class SpotLogoColorsService {
  private readonly cache = new Map<string, SpotLogoColor[]>();

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly storage: McStorageService,
  ) {}

  async colorsOf(clientId: string): Promise<SpotLogoColorsView> {
    const client = await this.findClient(clientId);
    if (!client) return { clientId, hasLogo: false, colors: [] };
    const key = `${clientId}|${client.logoUrl}`;
    const cached = this.cache.get(key);
    if (cached) return { clientId, hasLogo: true, colors: cached };
    const file = await this.storage.readUploadsFile(client.logoUrl);
    if (!file) return { clientId, hasLogo: false, colors: [] };
    const colors = await this.readColors(file);
    this.remember(key, colors);
    return { clientId, hasLogo: true, colors };
  }

  /** O cliente com logo, `null` sem logo cadastrado (que aqui não é o 422 da peça) e 404 se o cliente não existe. */
  private async findClient(clientId: string): Promise<{ logoUrl: string } | null> {
    try {
      const client = await resolveSpotPieceClient(this.dataSource, clientId);
      return client ? { logoUrl: client.logoUrl } : null;
    } catch (err) {
      if (err instanceof SpotRuleError && err.code === 'SPOT_CLIENT_LOGO_MISSING') return null;
      throw err;
    }
  }

  /** As cores do arquivo; uma imagem que não abre não tem cor aproveitável (sem erro 500). */
  private async readColors(file: Buffer): Promise<SpotLogoColor[]> {
    try {
      const { data } = await sharp(file)
        .ensureAlpha()
        .resize(REDUCED_EDGE_PX, REDUCED_EDGE_PX, { fit: 'inside', kernel: 'nearest' })
        .raw()
        .toBuffer({ resolveWithObject: true });
      return logoColorsOf({ data });
    } catch {
      return [];
    }
  }

  private remember(key: string, colors: SpotLogoColor[]): void {
    if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value as string);
    this.cache.set(key, colors);
  }
}
