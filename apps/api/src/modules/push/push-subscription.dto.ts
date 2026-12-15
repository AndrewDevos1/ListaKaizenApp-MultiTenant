import { Type } from 'class-transformer';
import { Equals, IsInt, IsObject, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';

class PushKeysDto {
  @IsString()
  @MaxLength(88)
  p256dh!: string;

  @IsString()
  @MaxLength(24)
  auth!: string;
}

export class PushEndpointDto {
  @IsString()
  @MaxLength(4096)
  endpoint!: string;
}

export class PushSubscriptionDto extends PushEndpointDto {
  @IsObject()
  @ValidateNested()
  @Type(() => PushKeysDto)
  keys!: PushKeysDto;

  // Campo padrão de PushSubscription.toJSON(); não altera a validade no servidor.
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  expirationTime?: number | null;
}

export class PushTestDto {
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  subscriptionId!: number;
}

export class OperatorPushTestDto extends PushTestDto {
  @Equals(true)
  consent!: boolean;
}
