import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { generateOtp } from '../../common/otp/otp';
import type { AppConfig } from '../../config/env.validation';
import { OTP_CONSUME_SCRIPT } from '../../constants/otp.constants';
import { hashOtp } from '../../redis/redis.hash';
import { otpRedisKey, otpResendCooldownKey } from '../../redis/redis.keys';
import { RedisService } from '../../redis/redis.service';
import {
  OTP_RESEND_COOLDOWN_SECONDS,
  OTP_TTL_SECONDS,
} from '../../redis/redis.ttl';

const COOLDOWN_MARKER = '1';

@Injectable()
export class OtpService {
  private readonly secret: string;

  constructor(
    private readonly redis: RedisService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.secret = config.get('OTP_HASH_SECRET', { infer: true });
  }

  /**
   * Issues a new OTP for the user/purpose, stores only the HMAC in Redis,
   * and returns the plaintext OTP for delivery (e.g. email). Never log it.
   */
  async issue(userId: string, purpose: string): Promise<string> {
    const otp = generateOtp();
    await this.redis.set(
      otpRedisKey(userId, purpose),
      hashOtp(otp, this.secret),
      OTP_TTL_SECONDS,
    );
    return otp;
  }

  /**
   * Verifies the submitted OTP and consumes it atomically on success.
   * Incorrect, expired, missing, or already-consumed OTPs return false
   * without deleting a still-valid stored hash.
   */
  async verifyAndConsume(
    userId: string,
    purpose: string,
    otp: string,
  ): Promise<boolean> {
    const result = await this.redis.eval(
      OTP_CONSUME_SCRIPT,
      [otpRedisKey(userId, purpose)],
      [hashOtp(otp, this.secret)],
    );

    return result === 1;
  }

  /**
   * Removes a stored OTP so a failed delivery does not leave a valid code
   * that blocks immediate retry until TTL expiry.
   */
  async clear(userId: string, purpose: string): Promise<void> {
    await this.redis.del(otpRedisKey(userId, purpose));
  }

  /**
   * Atomically starts the shared resend cooldown (registration retry + resend).
   * Returns false when another caller already holds the cooldown.
   */
  async acquireResendCooldown(
    userId: string,
    purpose: string,
  ): Promise<boolean> {
    return this.redis.setIfAbsent(
      otpResendCooldownKey(userId, purpose),
      COOLDOWN_MARKER,
      OTP_RESEND_COOLDOWN_SECONDS,
    );
  }

  /**
   * Clears the resend cooldown so a failed email delivery can retry immediately.
   */
  async clearResendCooldown(userId: string, purpose: string): Promise<void> {
    await this.redis.del(otpResendCooldownKey(userId, purpose));
  }
}
