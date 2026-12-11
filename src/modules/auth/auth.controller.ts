import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { ResponseMessage } from '../../common/response/response.interceptor';
import {
  OTP_RESEND_COOLDOWN_MESSAGE,
  REGISTER_CONFLICT_MESSAGE,
  REGISTER_EMAIL_DELIVERY_MESSAGE,
  REGISTER_SUCCESS_MESSAGE,
  REGISTER_SUMMARY,
  RESEND_OTP_SUCCESS_MESSAGE,
  RESEND_OTP_SUMMARY,
} from '../../constants/messages.constants';
import {
  AuthService,
  type RegisterResult,
  type ResendOtpResult,
} from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { ResendOtpDto } from './dto/resend-otp.dto';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: REGISTER_SUMMARY })
  @ApiCreatedResponse({
    description: 'Pending registration; verification OTP emailed.',
    schema: {
      example: {
        success: true,
        message: REGISTER_SUCCESS_MESSAGE,
        data: {
          registrationStatus: 'pending_otp',
          email: 'ada@example.com',
        },
      },
    },
  })
  @ApiConflictResponse({
    description: 'Email/phone already verified or conflict across users.',
    schema: {
      example: {
        success: false,
        message: REGISTER_CONFLICT_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiServiceUnavailableResponse({
    description: 'Verification email could not be delivered.',
    schema: {
      example: {
        success: false,
        message: REGISTER_EMAIL_DELIVERY_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiTooManyRequestsResponse({
    description: 'Shared OTP resend cooldown is still active.',
    schema: {
      example: {
        success: false,
        message: OTP_RESEND_COOLDOWN_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(REGISTER_SUCCESS_MESSAGE)
  register(@Body() body: RegisterDto): Promise<RegisterResult> {
    return this.auth.register(body);
  }

  @Post('resend-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: RESEND_OTP_SUMMARY })
  @ApiOkResponse({
    description:
      'Generic response for pending, verified, and unknown emails. OTP emailed only for pending registrations.',
    schema: {
      example: {
        success: true,
        message: RESEND_OTP_SUCCESS_MESSAGE,
        data: {
          email: 'ada@example.com',
        },
      },
    },
  })
  @ApiTooManyRequestsResponse({
    description: 'Shared OTP resend cooldown is still active.',
    schema: {
      example: {
        success: false,
        message: OTP_RESEND_COOLDOWN_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiServiceUnavailableResponse({
    description: 'Verification email could not be delivered.',
    schema: {
      example: {
        success: false,
        message: REGISTER_EMAIL_DELIVERY_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(RESEND_OTP_SUCCESS_MESSAGE)
  resendOtp(@Body() body: ResendOtpDto): Promise<ResendOtpResult> {
    return this.auth.resendOtp(body);
  }
}
