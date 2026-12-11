import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ResponseMessage } from '../../common/response/response.interceptor';
import {
  REGISTER_CONFLICT_MESSAGE,
  REGISTER_EMAIL_DELIVERY_MESSAGE,
  REGISTER_SUCCESS_MESSAGE,
  REGISTER_SUMMARY,
} from '../../constants/messages.constants';
import { AuthService, type RegisterResult } from './auth.service';
import { RegisterDto } from './dto/register.dto';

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
  @ResponseMessage(REGISTER_SUCCESS_MESSAGE)
  register(@Body() body: RegisterDto): Promise<RegisterResult> {
    return this.auth.register(body);
  }
}
