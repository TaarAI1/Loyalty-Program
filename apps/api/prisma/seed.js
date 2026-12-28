"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const client_1 = require("@prisma/client");
const prisma = new client_1.PrismaClient();
const TENANT_ID = '00000000-0000-4000-8000-000000000001';
async function main() {
    console.log('🌱 Seeding database...');
    await prisma.tenant.upsert({
        where: { id: TENANT_ID },
        update: {},
        create: { id: TENANT_ID, name: 'Default Client', slug: 'default', status: 'active' },
    });
    await prisma.loyaltyTier.upsert({
        where: { tenantId_name: { tenantId: TENANT_ID, name: 'Classic' } },
        update: {},
        create: {
            tenantId: TENANT_ID,
            name: 'Classic',
            pointsFrom: 0,
            pointsTo: 2000,
            spendFrom: 1,
            spendTo: 50001,
            rewardPercentage: 4,
            benefits: {
                description: 'Welcome tier with 4% points reward',
                perks: ['Birthday discount', 'Points on every purchase'],
            },
        },
    });
    await prisma.loyaltyTier.upsert({
        where: { tenantId_name: { tenantId: TENANT_ID, name: 'Silver' } },
        update: {},
        create: {
            tenantId: TENANT_ID,
            name: 'Silver',
            pointsFrom: 2001,
            pointsTo: 5501,
            spendFrom: 50002,
            spendTo: 100002,
            rewardPercentage: 7,
            benefits: {
                description: 'Silver tier with 7% points reward',
                perks: ['Birthday discount', 'Priority customer service', 'Exclusive Silver offers'],
            },
        },
    });
    await prisma.loyaltyTier.upsert({
        where: { tenantId_name: { tenantId: TENANT_ID, name: 'Gold' } },
        update: {},
        create: {
            tenantId: TENANT_ID,
            name: 'Gold',
            pointsFrom: 5502,
            pointsTo: 20502,
            spendFrom: 100003,
            spendTo: 250003,
            rewardPercentage: 10,
            benefits: {
                description: 'Gold tier with 10% points reward',
                perks: ['Birthday discount', 'Dedicated account manager', 'Early access to sales', 'Free alterations'],
            },
        },
    });
    await prisma.loyaltyTier.upsert({
        where: { tenantId_name: { tenantId: TENANT_ID, name: 'Platinum' } },
        update: {},
        create: {
            tenantId: TENANT_ID,
            name: 'Platinum',
            pointsFrom: 20503,
            pointsTo: null,
            spendFrom: 250004,
            spendTo: null,
            rewardPercentage: 15,
            benefits: {
                description: 'Platinum tier with 15% points reward — top tier',
                perks: [
                    'Birthday discount',
                    'VIP lounge access',
                    'Personal stylist',
                    'Free home delivery',
                    'Invitation to exclusive events',
                ],
            },
        },
    });
    await prisma.whatsappConfig.upsert({
        where: { tenantId: TENANT_ID },
        update: {},
        create: {
            tenantId: TENANT_ID,
            apiProvider: 'meta',
            templateExpiry: 'points_expiry_notification',
            templateBirthday: 'birthday_discount',
            templatePointsEarned: 'points_earned_confirmation',
            templateTierUpgrade: 'tier_upgrade_congratulations',
            isActive: false,
        },
    });
    await prisma.smsConfig.upsert({
        where: { tenantId: TENANT_ID },
        update: {},
        create: { tenantId: TENANT_ID, provider: 'twilio', isActive: false },
    });
    await prisma.emailConfig.upsert({
        where: { tenantId: TENANT_ID },
        update: {},
        create: { tenantId: TENANT_ID, provider: 'sendgrid', isActive: false },
    });
    console.log('✅ Seeding complete');
}
main()
    .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
})
    .finally(async () => {
    await prisma.$disconnect();
});
//# sourceMappingURL=seed.js.map