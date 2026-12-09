import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import * as request from 'supertest';
import { HttpExceptionFilter } from '../../common/filters/http-exception.filter';
import { SmartValidationPipe } from '../../common/pipes/smart-validation.pipe';
import { AuthService } from '../auth/auth.service';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { FlyerProClientGuardService } from '../flyer-pro/services/flyer-pro-client-guard.service';
import { UploadsService } from '../uploads/uploads.service';
import { ClientsController } from './clients.controller';
import { ClientsService } from './clients.service';
import { FakeClientRepository, fakeChildRepository, fakeClientGuard } from './clients.testutil';
import { ClientContact } from './entities/client-contact.entity';
import { ClientStore } from './entities/client-store.entity';
import { Client } from './entities/client.entity';

const SECRET = 'segredo-http-clients';

export interface ClientsHttpApp {
  app: INestApplication;
  /** Cabeçalho `Authorization` de um usuário logado. */
  auth: string;
  /** Cliente do servidor HTTP do app (supertest). */
  http: () => ReturnType<typeof request>;
}

/**
 * Sobe o `ClientsController` com o guard JWT real, o pipe global real (`forbidNonWhitelisted`) e o
 * repositório em memória: o fluxo HTTP dos specs de biblioteca do cliente (`headers`, `cards`).
 */
export async function createClientsHttpApp(): Promise<ClientsHttpApp> {
  const moduleRef = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [() => ({ JWT_SECRET: SECRET })],
      }),
      PassportModule,
      JwtModule.register({ secret: SECRET }),
    ],
    controllers: [ClientsController],
    providers: [
      ClientsService,
      JwtStrategy,
      { provide: getRepositoryToken(Client), useValue: new FakeClientRepository() },
      { provide: getRepositoryToken(ClientContact), useValue: fakeChildRepository() },
      { provide: getRepositoryToken(ClientStore), useValue: fakeChildRepository() },
      { provide: UploadsService, useValue: {} },
      { provide: FlyerProClientGuardService, useValue: fakeClientGuard() },
      {
        provide: AuthService,
        useValue: {
          validateUserById: async (id: string) => ({ id, email: 'a@b.c', role: 'admin' }),
        },
      },
    ],
  }).compile();
  const app = moduleRef.createNestApplication();
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalPipes(
    new SmartValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  await app.init();
  const auth = `Bearer ${moduleRef.get(JwtService).sign({ sub: 'u1' })}`;
  return { app, auth, http: () => request(app.getHttpServer()) };
}
