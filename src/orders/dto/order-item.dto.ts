import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsPositive, Max, Min } from 'class-validator';

export class OrderItemDto {
  @IsOptional()
  @IsInt()
  @IsPositive()
  @Type(() => Number)
  movieId?: number;

  @IsOptional()
  @IsInt()
  @IsPositive()
  @Type(() => Number)
  productId?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(60)
  @Type(() => Number)
  rentalDays?: number;

  @IsOptional()
  @IsInt()
  @IsPositive()
  @Type(() => Number)
  quantity?: number;
}
