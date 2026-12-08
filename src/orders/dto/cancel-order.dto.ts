import { IsOptional, IsString, IsUUID } from 'class-validator';

export class CancelOrderDto {
  @IsUUID()
  id!: string;

  @IsOptional()
  @IsString()
  userId?: string;
}
