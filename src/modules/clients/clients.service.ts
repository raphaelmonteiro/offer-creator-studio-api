import { Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like } from 'typeorm';
import { Client } from './entities/client.entity';
import { ClientContact } from './entities/client-contact.entity';
import { ClientStore } from './entities/client-store.entity';
import { CreateClientDto } from './dto/create-client.dto';
import { UpdateClientDto } from './dto/update-client.dto';
import { QueryClientDto } from './dto/query-client.dto';
import { paginate, PaginationResult } from '../../common/utils/pagination.util';
import { pgErrorOf } from '../../shared/db/pg-error';
import { FlyerProClientGuardService } from '../flyer-pro/services/flyer-pro-client-guard.service';

/** Código do Postgres para a recusa por chave estrangeira (`foreign_key_violation`). */
const FOREIGN_KEY_VIOLATION = '23503';

const isForeignKeyViolation = (error: unknown): boolean =>
  pgErrorOf(error)?.code === FOREIGN_KEY_VIOLATION;

@Injectable()
export class ClientsService {
  constructor(
    @InjectRepository(Client)
    private clientRepository: Repository<Client>,
    @InjectRepository(ClientContact)
    private contactRepository: Repository<ClientContact>,
    @InjectRepository(ClientStore)
    private storeRepository: Repository<ClientStore>,
    private readonly flyerProClientGuard: FlyerProClientGuardService,
  ) {}

  async create(createClientDto: CreateClientDto): Promise<Client> {
    const existingClient = await this.clientRepository.findOne({
      where: { cnpj: createClientDto.cnpj },
    });

    if (existingClient) {
      throw new ConflictException({
        code: 'CNPJ_ALREADY_EXISTS',
        message: 'CNPJ já cadastrado',
      });
    }

    const client = this.clientRepository.create({
      name: createClientDto.name,
      cnpj: createClientDto.cnpj,
      logoUrl: createClientDto.logoUrl || null,
      email: createClientDto.email ?? null,
      address: createClientDto.address ?? null,
      phoneFixed: createClientDto.phoneFixed ?? null,
      phoneMobile: createClientDto.phoneMobile ?? null,
      footer: createClientDto.footer ?? null,
      footers: createClientDto.footers ?? null,
      headers: createClientDto.headers ?? null,
      cards: createClientDto.cards ?? null,
    });

    const savedClient = await this.clientRepository.save(client);

    if (createClientDto.contacts && createClientDto.contacts.length > 0) {
      const contacts = createClientDto.contacts.map((contactDto) =>
        this.contactRepository.create({
          ...contactDto,
          clientId: savedClient.id,
        }),
      );
      await this.contactRepository.save(contacts);
    }

    if (createClientDto.stores && createClientDto.stores.length > 0) {
      const stores = createClientDto.stores.map((storeDto) =>
        this.storeRepository.create({
          ...storeDto,
          clientId: savedClient.id,
        }),
      );
      await this.storeRepository.save(stores);
    }

    return this.findOne(savedClient.id);
  }

  async findAll(query: QueryClientDto): Promise<PaginationResult<Client>> {
    const { page = 1, limit = 20, search } = query;
    const skip = (page - 1) * limit;

    const where: any = {};

    if (search) {
      where.name = Like(`%${search}%`);
      // Also search by CNPJ
    }

    const queryBuilder = this.clientRepository
      .createQueryBuilder('client')
      .leftJoinAndSelect('client.contacts', 'contacts')
      .leftJoinAndSelect('client.stores', 'stores');

    if (search) {
      queryBuilder.where('(client.name LIKE :search OR client.cnpj LIKE :search)', {
        search: `%${search}%`,
      });
    }

    queryBuilder.skip(skip).take(limit).orderBy('client.createdAt', 'DESC');

    const [clients, total] = await queryBuilder.getManyAndCount();

    return paginate(clients, total, { page, limit });
  }

  async findOne(id: string): Promise<Client> {
    const client = await this.clientRepository.findOne({
      where: { id },
      relations: ['contacts', 'stores'],
    });

    if (!client) {
      throw new NotFoundException({
        code: 'CLIENT_NOT_FOUND',
        message: 'Cliente não encontrado',
      });
    }

    return client;
  }

  async update(id: string, updateClientDto: UpdateClientDto): Promise<Client> {
    const client = await this.findOne(id);

    if (updateClientDto.cnpj && updateClientDto.cnpj !== client.cnpj) {
      const existingClient = await this.clientRepository.findOne({
        where: { cnpj: updateClientDto.cnpj },
      });

      if (existingClient) {
        throw new ConflictException({
          code: 'CNPJ_ALREADY_EXISTS',
          message: 'CNPJ já cadastrado',
        });
      }
    }

    if (updateClientDto.name) {
      client.name = updateClientDto.name;
    }

    if (updateClientDto.cnpj) {
      client.cnpj = updateClientDto.cnpj;
    }

    if (updateClientDto.logoUrl !== undefined) {
      client.logoUrl = updateClientDto.logoUrl;
    }

    if (updateClientDto.email !== undefined) {
      client.email = updateClientDto.email;
    }

    if (updateClientDto.address !== undefined) {
      client.address = updateClientDto.address;
    }

    if (updateClientDto.phoneFixed !== undefined) {
      client.phoneFixed = updateClientDto.phoneFixed;
    }

    if (updateClientDto.phoneMobile !== undefined) {
      client.phoneMobile = updateClientDto.phoneMobile;
    }

    if (updateClientDto.footer !== undefined) {
      client.footer = updateClientDto.footer;
    }

    if (updateClientDto.footers !== undefined) {
      client.footers = updateClientDto.footers;
    }

    if (updateClientDto.headers !== undefined) {
      client.headers = updateClientDto.headers;
    }

    if (updateClientDto.cards !== undefined) {
      client.cards = updateClientDto.cards;
    }

    await this.clientRepository.save(client);

    // Update contacts
    if (updateClientDto.contacts) {
      // Remove existing contacts
      await this.contactRepository.delete({ clientId: id });

      // Create new contacts
      if (updateClientDto.contacts.length > 0) {
        const contacts = updateClientDto.contacts.map((contactDto) =>
          this.contactRepository.create({
            ...contactDto,
            clientId: id,
          }),
        );
        await this.contactRepository.save(contacts);
      }
    }

    // Update stores (mesmo padrão: substitui tudo — remove e recria)
    if (updateClientDto.stores) {
      await this.storeRepository.delete({ clientId: id });

      if (updateClientDto.stores.length > 0) {
        const stores = updateClientDto.stores.map((storeDto) =>
          this.storeRepository.create({
            ...storeDto,
            clientId: id,
          }),
        );
        await this.storeRepository.save(stores);
      }
    }

    return this.findOne(id);
  }

  /**
   * Expurga os encartes Pro já excluídos do cliente e remove o cliente, na mesma transação. Se o banco recusa por chave
   * estrangeira (encarte Pro vivo, documento do `/editor-v2` ou da Social Media, encarte antigo), a transação volta, o
   * expurgo junto, e a resposta é 409 `CLIENT_IN_USE`. A contagem sai depois do rollback, por fora da transação
   * abortada, que não aceita outra consulta. Qualquer outro erro segue como está.
   */
  async remove(id: string): Promise<void> {
    const client = await this.findOne(id);
    try {
      await this.clientRepository.manager.transaction(async (manager) => {
        await this.flyerProClientGuard.purgeDeletedOfClient(manager, id);
        await manager.remove(client);
      });
    } catch (error) {
      if (!isForeignKeyViolation(error)) throw error;
      throw new ConflictException({
        code: 'CLIENT_IN_USE',
        message: 'Este cliente tem encartes. Exclua os encartes antes de excluir o cliente.',
        details: { flyerProDocuments: await this.flyerProClientGuard.countLiveOfClient(id) },
      });
    }
  }

  async updateLogo(id: string, logoUrl: string): Promise<Client> {
    const client = await this.findOne(id);
    client.logoUrl = logoUrl;
    return this.clientRepository.save(client);
  }
}
