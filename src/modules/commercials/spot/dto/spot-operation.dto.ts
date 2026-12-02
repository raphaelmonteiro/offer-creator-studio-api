import { IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID, Min } from 'class-validator';
import { SPOT_OPERATIONS, SpotOperation } from '../domain/spot-quote';

/** `POST /commercials/spots/:id/operations/quote` (design 7.3, rota 10). */
export class SpotQuoteDto {
  @IsIn(SPOT_OPERATIONS) operation: SpotOperation;
  /** A forma de cada operação é conferida por `parseOperationParams` (400). */
  @IsOptional() @IsObject() params?: Record<string, unknown>;
}

/** `POST /commercials/spots/:id/operations/confirm` (rota 11). */
export class SpotConfirmDto {
  @IsString() @IsUUID() quoteId: string;
  @IsInt() @Min(1) expectedRevision: number;
}
