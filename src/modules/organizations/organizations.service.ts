import { Injectable } from '@nestjs/common';
import {
  PARTICIPATION_TYPES,
  type ParticipationTypeOption,
} from './organization-participation.catalog';

export interface OrganizationTypesResult {
  participationTypes: ParticipationTypeOption[];
}

@Injectable()
export class OrganizationsService {
  listTypes(): OrganizationTypesResult {
    return {
      participationTypes: PARTICIPATION_TYPES,
    };
  }
}
