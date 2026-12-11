import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthToken, AuthTokenSchema } from './tokens/auth-token.schema';
import { AuthTokenService } from './tokens/auth-token.service';
import { RecoveryService } from './recovery.service';
import { PassportModule } from '@nestjs/passport';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { UserModule } from '../user/user.module';
import { JwtStrategy } from './strategies/jwt.strategy';
import { env } from '../config/env';
import { OAuthService } from './oauth/oauth.service';
import { OAuthController } from './oauth/oauth.controller';

@Module({
  imports: [
    UserModule,
    PassportModule,
    MongooseModule.forFeature([{ name: AuthToken.name, schema: AuthTokenSchema }]),
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: env().JWT_SECRET,
        signOptions: { expiresIn: `${env().SESSION_TTL_DAYS}d` },
      }),
    }),
  ],
  providers: [AuthService, JwtStrategy, OAuthService, AuthTokenService, RecoveryService],
  controllers: [AuthController, OAuthController],
  exports: [AuthService, AuthTokenService, RecoveryService],
})
export class AuthModule {}
