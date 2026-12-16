import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { RateLimitGuard } from '../../common/rate-limit/rate-limit.guard';
import { ResponseMessage } from '../../common/response/response.interceptor';
import {
  CHECK_AVAILABILITY_SUCCESS_MESSAGE,
  CHECK_AVAILABILITY_SUMMARY,
  FORGOT_PASSWORD_SUCCESS_MESSAGE,
  FORGOT_PASSWORD_SUMMARY,
  LOGIN_INVALID_MESSAGE,
  LOGIN_SUCCESS_MESSAGE,
  LOGIN_SUMMARY,
  LOGOUT_SUCCESS_MESSAGE,
  LOGOUT_SUMMARY,
  OTP_RESEND_COOLDOWN_MESSAGE,
  PROFILE_SUCCESS_MESSAGE,
  PROFILE_SUMMARY,
  RATE_LIMIT_EXCEEDED_MESSAGE,
  RATE_LIMIT_UNAVAILABLE_MESSAGE,
  REGISTER_CONFLICT_MESSAGE,
  REGISTER_EMAIL_DELIVERY_MESSAGE,
  REGISTER_SUCCESS_MESSAGE,
  REGISTER_SUMMARY,
  RESEND_OTP_SUCCESS_MESSAGE,
  RESEND_OTP_SUMMARY,
  RESET_PASSWORD_INVALID_MESSAGE,
  RESET_PASSWORD_SUCCESS_MESSAGE,
  RESET_PASSWORD_SUMMARY,
  SESSION_UNAUTHORIZED_MESSAGE,
  VALIDATION_FAILED_MESSAGE,
  VERIFY_OTP_INVALID_MESSAGE,
  VERIFY_OTP_SUCCESS_MESSAGE,
  VERIFY_OTP_SUMMARY,
  VERIFY_PASSWORD_RESET_OTP_INVALID_MESSAGE,
  VERIFY_PASSWORD_RESET_OTP_SUCCESS_MESSAGE,
  VERIFY_PASSWORD_RESET_OTP_SUMMARY,
} from '../../constants/messages.constants';
import {
  AuthService,
  type CheckAvailabilityResult,
  type ForgotPasswordResult,
  type LoginResult,
  type ProfileResult,
  type RegisterResult,
  type ResendOtpResult,
  type VerifyOtpResult,
  type VerifyPasswordResetOtpResult,
} from './auth.service';
import { LOGIN_RATE_LIMIT, REGISTER_RATE_LIMIT } from './auth.rate-limit';
import { CheckAvailabilityDto } from './dto/check-availability.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { ResendOtpDto } from './dto/resend-otp.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { VerifyPasswordResetOtpDto } from './dto/verify-password-reset-otp.dto';
import { CurrentAuth, SessionAuthGuard } from './session-auth.guard';
import type { AuthenticatedSessionContext } from './session-auth.types';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(RateLimitGuard)
  @RateLimit(REGISTER_RATE_LIMIT)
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
    description:
      'Verification email could not be delivered, or rate-limit storage is unavailable.',
    schema: {
      example: {
        success: false,
        message: REGISTER_EMAIL_DELIVERY_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiTooManyRequestsResponse({
    description:
      'Registration rate limit exceeded, or shared OTP resend cooldown is still active.',
    schema: {
      example: {
        success: false,
        message: RATE_LIMIT_EXCEEDED_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(REGISTER_SUCCESS_MESSAGE)
  register(@Body() body: RegisterDto): Promise<RegisterResult> {
    return this.auth.register(body);
  }

  @Get('check-availability')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: CHECK_AVAILABILITY_SUMMARY })
  @ApiOkResponse({
    description:
      'Reports whether the provided email or phone is available for registration. Pending OTP accounts are unavailable.',
    schema: {
      example: {
        success: true,
        message: CHECK_AVAILABILITY_SUCCESS_MESSAGE,
        data: {
          identifier: 'email',
          available: true,
        },
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Missing/invalid identifier or both email and phone provided.',
    schema: {
      example: {
        success: false,
        message: VALIDATION_FAILED_MESSAGE,
        errors: ['Provide exactly one of email or phone'],
      },
    },
  })
  @ResponseMessage(CHECK_AVAILABILITY_SUCCESS_MESSAGE)
  checkAvailability(
    @Query() query: CheckAvailabilityDto,
  ): Promise<CheckAvailabilityResult> {
    return this.auth.checkAvailability(query);
  }

  @Post('resend-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: RESEND_OTP_SUMMARY })
  @ApiOkResponse({
    description:
      'Generic response for eligible and ineligible emails. OTP emailed only when the purpose-specific eligibility rules match.',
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
    description: 'Purpose-specific OTP resend cooldown is still active.',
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

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: FORGOT_PASSWORD_SUMMARY })
  @ApiOkResponse({
    description:
      'Generic response for eligible and ineligible emails. OTP emailed only for verified ACTIVE users.',
    schema: {
      example: {
        success: true,
        message: FORGOT_PASSWORD_SUCCESS_MESSAGE,
        data: {
          email: 'ada@example.com',
        },
      },
    },
  })
  @ApiTooManyRequestsResponse({
    description: 'Password-reset OTP resend cooldown is still active.',
    schema: {
      example: {
        success: false,
        message: OTP_RESEND_COOLDOWN_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiServiceUnavailableResponse({
    description: 'Password reset email could not be delivered.',
    schema: {
      example: {
        success: false,
        message: REGISTER_EMAIL_DELIVERY_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(FORGOT_PASSWORD_SUCCESS_MESSAGE)
  forgotPassword(
    @Body() body: ForgotPasswordDto,
  ): Promise<ForgotPasswordResult> {
    return this.auth.forgotPassword(body);
  }

  @Post('verify-password-reset-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: VERIFY_PASSWORD_RESET_OTP_SUMMARY })
  @ApiOkResponse({
    description:
      'Password-reset OTP accepted; short-lived opaque reset token issued.',
    schema: {
      example: {
        success: true,
        message: VERIFY_PASSWORD_RESET_OTP_SUCCESS_MESSAGE,
        data: {
          resetToken: 'opaque-password-reset-token',
          expiresAt: '2026-12-12T12:10:00.000Z',
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Invalid, expired, or ineligible password-reset OTP.',
    schema: {
      example: {
        success: false,
        message: VERIFY_PASSWORD_RESET_OTP_INVALID_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(VERIFY_PASSWORD_RESET_OTP_SUCCESS_MESSAGE)
  verifyPasswordResetOtp(
    @Body() body: VerifyPasswordResetOtpDto,
  ): Promise<VerifyPasswordResetOtpResult> {
    return this.auth.verifyPasswordResetOtp(body);
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: RESET_PASSWORD_SUMMARY })
  @ApiOkResponse({
    description:
      'Password updated and all sessions revoked. Client should navigate to login.',
    schema: {
      example: {
        success: true,
        message: RESET_PASSWORD_SUCCESS_MESSAGE,
        data: null,
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Invalid, expired, or already-used password-reset token.',
    schema: {
      example: {
        success: false,
        message: RESET_PASSWORD_INVALID_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(RESET_PASSWORD_SUCCESS_MESSAGE)
  resetPassword(@Body() body: ResetPasswordDto): Promise<null> {
    return this.auth.resetPassword(body);
  }

  @Post('verify-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: VERIFY_OTP_SUMMARY })
  @ApiOkResponse({
    description: 'OTP accepted; opaque session token issued.',
    schema: {
      example: {
        success: true,
        message: VERIFY_OTP_SUCCESS_MESSAGE,
        data: {
          sessionToken: 'opaque-session-token',
          expiresAt: '2027-01-10T14:18:10.899Z',
          user: {
            id: '11111111-1111-4111-8111-111111111111',
            fullName: 'Ada Lovelace',
            email: 'ada@example.com',
            phone: '+14155552671',
            platformRole: 'USER',
            status: 'ACTIVE',
            otpVerifiedAt: '2026-12-11T14:18:10.899Z',
          },
          organizations: [],
          onboarding: {
            status: 'INCOMPLETE',
            nextStep: 'SELECT_PARTICIPATION_TYPE',
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Invalid, expired, missing, or already-consumed OTP.',
    schema: {
      example: {
        success: false,
        message: VERIFY_OTP_INVALID_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(VERIFY_OTP_SUCCESS_MESSAGE)
  verifyOtp(@Body() body: VerifyOtpDto): Promise<VerifyOtpResult> {
    return this.auth.verifyOtp(body);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RateLimitGuard)
  @RateLimit(LOGIN_RATE_LIMIT)
  @ApiOperation({ summary: LOGIN_SUMMARY })
  @ApiOkResponse({
    description: 'Credentials accepted; opaque session token issued.',
    schema: {
      example: {
        success: true,
        message: LOGIN_SUCCESS_MESSAGE,
        data: {
          sessionToken: 'opaque-session-token',
          expiresAt: '2027-01-10T14:18:10.899Z',
          user: {
            id: '11111111-1111-4111-8111-111111111111',
            fullName: 'Ada Lovelace',
            email: 'ada@example.com',
            phone: '+14155552671',
            platformRole: 'USER',
            status: 'ACTIVE',
            otpVerifiedAt: '2026-12-11T14:18:10.899Z',
          },
          organizations: [
            {
              id: '22222222-2222-4222-8222-222222222222',
              name: 'ABC Restaurant',
              type: 'RESTAURANT',
              capability: 'DONATE',
              status: 'ACTIVE',
              membershipRole: 'OWNER',
              hasLocation: true,
            },
          ],
          onboarding: {
            status: 'COMPLETE',
            nextStep: 'HOME',
          },
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description:
      'Invalid credentials, unverified account, or suspended account.',
    schema: {
      example: {
        success: false,
        message: LOGIN_INVALID_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiTooManyRequestsResponse({
    description: 'Login rate limit exceeded.',
    schema: {
      example: {
        success: false,
        message: RATE_LIMIT_EXCEEDED_MESSAGE,
        errors: [],
      },
    },
  })
  @ApiServiceUnavailableResponse({
    description: 'Rate-limit storage is unavailable.',
    schema: {
      example: {
        success: false,
        message: RATE_LIMIT_UNAVAILABLE_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(LOGIN_SUCCESS_MESSAGE)
  login(@Body() body: LoginDto): Promise<LoginResult> {
    return this.auth.login(body);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  @ApiOperation({ summary: LOGOUT_SUMMARY })
  @ApiOkResponse({
    description: 'Current session revoked.',
    schema: {
      example: {
        success: true,
        message: LOGOUT_SUCCESS_MESSAGE,
        data: null,
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Missing, invalid, expired, or revoked session.',
    schema: {
      example: {
        success: false,
        message: SESSION_UNAUTHORIZED_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(LOGOUT_SUCCESS_MESSAGE)
  logout(@CurrentAuth() auth: AuthenticatedSessionContext): Promise<null> {
    return this.auth.logout(auth);
  }

  @Get('profile')
  @UseGuards(SessionAuthGuard)
  @ApiOperation({ summary: PROFILE_SUMMARY })
  @ApiOkResponse({
    description: 'Authenticated user profile and organization context.',
    schema: {
      example: {
        success: true,
        message: PROFILE_SUCCESS_MESSAGE,
        data: {
          user: {
            id: '11111111-1111-4111-8111-111111111111',
            fullName: 'Ada Lovelace',
            email: 'ada@example.com',
            phone: '+14155552671',
            profilePicUrl: null,
            platformRole: 'USER',
            status: 'ACTIVE',
            otpVerifiedAt: '2026-12-11T14:18:10.899Z',
          },
          organizations: [
            {
              id: '22222222-2222-4222-8222-222222222222',
              name: 'ABC Restaurant',
              type: 'RESTAURANT',
              capability: 'DONATE',
              status: 'PENDING_VERIFICATION',
              membership: {
                id: '33333333-3333-4333-8333-333333333333',
                role: 'OWNER',
                status: 'ACTIVE',
              },
              location: {
                isConfigured: true,
              },
              onboarding: {
                status: 'COMPLETE',
                nextStep: null,
              },
            },
          ],
        },
      },
    },
  })
  @ApiUnauthorizedResponse({
    description: 'Missing, invalid, expired, or revoked session.',
    schema: {
      example: {
        success: false,
        message: SESSION_UNAUTHORIZED_MESSAGE,
        errors: [],
      },
    },
  })
  @ResponseMessage(PROFILE_SUCCESS_MESSAGE)
  getProfile(
    @CurrentAuth() auth: AuthenticatedSessionContext,
  ): Promise<ProfileResult> {
    return this.auth.getProfile(auth);
  }
}
