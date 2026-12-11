import { MiddlewareConsumer, NestModule } from '@nestjs/common';
import { redisConnection } from './config/redis';
export { redisConnection };
export declare class AppModule implements NestModule {
    configure(consumer: MiddlewareConsumer): void;
}
