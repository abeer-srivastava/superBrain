import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { BullModule } from '@nestjs/bullmq';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { env } from './config/env';
import { redisConnection } from './config/redis';
import { EventsModule } from './events/events.module';
import { MailModule } from './mail/mail.module';
import { AllExceptionsFilter } from './common/http/all-exceptions.filter';
import { OriginCheckMiddleware } from './common/http/origin.middleware';
import { AuthModule } from './auth/auth.module';
import { UserModule } from './user/user.module';
import { ContentModule } from './content/content.module';
import { AiModule } from './ai/ai.module';
import { VectorModule } from './vector/vector.module';
import { QueueModule } from './queue/queue.module';
import { ShareModule } from './share/share.module';
import { StorageModule } from './storage/storage.module';
import { IngestionModule } from './ingestion/ingestion.module';
import { SearchModule } from './search/search.module';
import { AccountModule } from './account/account.module';
import { HealthModule } from './health/health.module';
import { MaintenanceModule } from './maintenance/maintenance.module';

// Re-exported for anything that imported it from here before it moved.
export { redisConnection };

@Module({
  imports: [
    MongooseModule.forRootAsync({ useFactory: () => ({ uri: env().MONGO_URL }) }),
    BullModule.forRootAsync({ useFactory: () => ({ connection: redisConnection(), prefix: env().QUEUE_PREFIX }) }),
    ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }] }),
    EventsModule,
    MailModule,
    StorageModule,
    AiModule,
    VectorModule,
    QueueModule,
    UserModule,
    AuthModule,
    ContentModule,
    IngestionModule,
    SearchModule,
    ShareModule,
    AccountModule,
    HealthModule,
    MaintenanceModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(OriginCheckMiddleware).forRoutes('{*path}');
  }
}
