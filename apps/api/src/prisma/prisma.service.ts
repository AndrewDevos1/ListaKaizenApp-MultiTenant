import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { auditContext } from '../common/audit/audit-context';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    super();
    return this.$extends({
      query: {
        appLog: {
          async create({ args, query }) {
            const context = auditContext.getStore();
            if (context) args.data = { ...args.data, operatorId: context.operatorId, impersonationSessionId: context.impersonationSessionId };
            return query(args);
          },
          async createMany({ args, query }) {
            const context = auditContext.getStore();
            if (context) args.data = Array.isArray(args.data)
              ? args.data.map((data) => ({ ...data, operatorId: context.operatorId, impersonationSessionId: context.impersonationSessionId }))
              : { ...args.data, operatorId: context.operatorId, impersonationSessionId: context.impersonationSessionId };
            return query(args);
          },
        },
      },
    }) as this;
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
