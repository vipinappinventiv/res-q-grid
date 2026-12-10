import { HttpException, HttpStatus } from '@nestjs/common';
import { SERVICE_UNAVAILABLE_MESSAGE } from '../../constants/messages.constants';
import type { HealthReport } from './health.types';

/**
 * Thrown when a required health check is down.
 * Task 6 will pass {@link report} through as error-response `data`.
 */
export class HealthUnavailableException extends HttpException {
  constructor(readonly report: HealthReport) {
    super(
      {
        message: SERVICE_UNAVAILABLE_MESSAGE,
        data: report,
      },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
