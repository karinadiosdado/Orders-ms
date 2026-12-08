import { IsString, IsUrl, IsUUID } from 'class-validator';

export class PaidOrderDto {
  @IsString()
  stripePaymentId!: string;
  @IsString()
  @IsUrl({ require_tld: false })
  receipUrl!: string;

  @IsString()
  @IsUUID()
  orderId!: string;
}
