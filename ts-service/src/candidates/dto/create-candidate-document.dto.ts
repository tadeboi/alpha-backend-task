import {
  IsIn,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateCandidateDocumentDto {
  @IsString()
  @IsIn(['resume', 'cover_letter', 'other'])
  documentType!: 'resume' | 'cover_letter' | 'other';

  @IsString()
  @IsNotEmpty()
  @MaxLength(260)
  fileName!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  storageKey!: string;

  @IsString()
  @MinLength(1)
  rawText!: string;
}
