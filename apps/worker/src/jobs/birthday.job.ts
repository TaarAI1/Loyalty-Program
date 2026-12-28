import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { WhatsAppService } from '../services/whatsapp.service';
import { formatPhoneNumber } from '@loyalty/shared';
import { requireTenantId } from '../tenant/tenant-context';
import { runForEachTenant } from '../tenant/run-for-tenants';

@Injectable()
export class BirthdayJob {
  private readonly logger = new Logger(BirthdayJob.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly whatsapp: WhatsAppService,
  ) {}

  /** Run daily at 6 AM */
  @Cron('0 6 * * *', { name: 'birthday-discount' })
  async handle() {
    this.logger.log({ job: 'BirthdayJob' }, 'Starting birthday job');
    const start = Date.now();
    await runForEachTenant(this.prisma, (tenantId) => this.runForTenant(tenantId));
    this.logger.log({ job: 'BirthdayJob', durationMs: Date.now() - start }, 'Birthday job complete');
  }

  private async runForTenant(tenantId: string) {
    const today = new Date();
    const month = today.getMonth() + 1;
    const day = today.getDate();

    try {
      const waConfig = await this.prisma.whatsappConfig.findFirst({ where: { id: 1 } });

      const customers = await this.prisma.$queryRaw<
        Array<{ id: string; name: string; mobile_number: string; country_code: string }>
      >`
        SELECT id::text, name, mobile_number, country_code
        FROM customers
        WHERE is_active = true
          AND tenant_id = ${requireTenantId()}::uuid
          AND EXTRACT(MONTH FROM date_of_birth) = ${month}
          AND EXTRACT(DAY FROM date_of_birth) = ${day}
      `;

      this.logger.log({ tenantId, count: customers.length, month, day }, 'Birthday customers found');

      for (const customer of customers) {
        try {
          const phone = formatPhoneNumber(customer.mobile_number, customer.country_code);

          await this.whatsapp.send({
            to: phone,
            templateName: waConfig?.templateBirthday || 'birthday',
            customerName: customer.name,
            vars: {
              order_number:     waConfig?.birthdayVarOrder      ?? '',
              dispatched_order: waConfig?.birthdayVarDispatched ?? '',
            },
            customerId: customer.id,
            notificationType: 'birthday',
          });

          this.logger.log({ customerId: customer.id, phone }, 'Birthday WhatsApp sent');
        } catch (err) {
          this.logger.error({ err, customerId: customer.id }, 'Failed to send birthday WhatsApp');
        }
      }
    } catch (err) {
      this.logger.error({ err, tenantId }, 'BirthdayJob tenant run failed');
    }
  }
}
