import { IsBoolean, IsIn, IsInt, IsNotEmpty, IsString, Matches, MaxLength, Min, Validate, ValidateIf, ValidationArguments, ValidatorConstraint, ValidatorConstraintInterface } from 'class-validator';
import { isIntactPng } from '../png-integrity';

const MAX_SIGNATURE_BYTES = 64 * 1024;

@ValidatorConstraint({ name: 'methodFieldsCompatible', async: false })
class MethodFieldsCompatibleConstraint implements ValidatorConstraintInterface {
  validate(_: unknown, args: ValidationArguments) {
    const object = args.object as AceitarTermoEpiDto;
    return (object.metodo === 'ASSINATURA_DESENHADA' && object.senha === undefined)
      || (object.metodo === 'REAUTENTICACAO_SENHA' && object.assinatura === undefined);
  }
  defaultMessage() { return 'assinatura e senha são exclusivos do método de aceite'; }
}

@ValidatorConstraint({ name: 'pngDataUrl', async: false })
class PngDataUrlConstraint implements ValidatorConstraintInterface {
  validate(value: unknown) {
    if (typeof value !== 'string') return false;
    const match = /^data:image\/png;base64,((?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?)$/.exec(value);
    if (!match) return false;
    const encoded = match[1]; const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
    if (encoded.length > Math.ceil(MAX_SIGNATURE_BYTES / 3) * 4 || (encoded.length / 4) * 3 - padding > MAX_SIGNATURE_BYTES) return false;
    return isIntactPng(Buffer.from(encoded, 'base64'));
  }
  defaultMessage() { return 'assinatura deve ser PNG base64 válido de até 64 KiB'; }
}

export class AceitarTermoEpiDto {
  @IsInt() @Min(1) termoId: number;
  @Matches(/^[a-f0-9]{64}$/i, { message: 'hashTermo deve ser SHA-256 hexadecimal' }) hashTermo: string;
  @IsBoolean() lido: boolean;
  @IsIn(['ASSINATURA_DESENHADA', 'REAUTENTICACAO_SENHA']) @Validate(MethodFieldsCompatibleConstraint) metodo: 'ASSINATURA_DESENHADA' | 'REAUTENTICACAO_SENHA' = 'ASSINATURA_DESENHADA';
  @ValidateIf((o) => o.metodo === 'ASSINATURA_DESENHADA') @IsNotEmpty() @Validate(PngDataUrlConstraint) assinatura?: string;
  @ValidateIf((o) => o.metodo === 'REAUTENTICACAO_SENHA') @IsString() @IsNotEmpty() @MaxLength(256) senha?: string;
}
