import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaService } from './prisma.service';
import { AppController } from './app.controller';
import { JwtGuard } from './auth';

@Module({
  imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }])],
  controllers: [AppController],
  providers: [PrismaService, JwtGuard, { provide: APP_GUARD, useClass: ThrottlerGuard }]
})
export class AppModule {}
