import { z } from 'zod';

export const billingSchema = z.object({
  configured: z.boolean(),
  mode: z.enum(['test', 'live']).nullable(),
  plan: z
    .object({
      amount: z.number().int().nonnegative().nullable(),
      currency: z.string().regex(/^[a-z]{3}$/i),
      interval: z.enum(['day', 'week', 'month', 'year']),
      intervalCount: z.number().int().positive(),
    })
    .nullable(),
  billing: z
    .object({
      status: z.string().nullable(),
      currentPeriodEnd: z.iso.datetime().nullable(),
      cancelAtPeriodEnd: z.boolean(),
      lastInvoiceStatus: z.enum(['paid', 'payment_failed']).nullish(),
      lastInvoiceAt: z.iso.datetime().nullish(),
      lastRiskEvent: z
        .enum(['charge.dispute.created', 'charge.refunded', 'radar.early_fraud_warning.created'])
        .nullish(),
      lastRiskAt: z.iso.datetime().nullish(),
    })
    .nullable(),
  canManage: z.boolean(),
  canStartCheckout: z.boolean(),
  canOpenPortal: z.boolean(),
});

export type BillingSummary = z.infer<typeof billingSchema>;
export type BillingAction = 'checkout' | 'portal';

const hostedSessionSchema = z.object({ url: z.url() });
const stripeHost: Record<BillingAction, string> = {
  checkout: 'checkout.stripe.com',
  portal: 'billing.stripe.com',
};

export function stripeSessionUrl(payload: unknown, action: BillingAction): string | null {
  const parsed = hostedSessionSchema.safeParse(payload);
  if (!parsed.success) return null;
  const url = new URL(parsed.data.url);
  if (url.protocol !== 'https:' || url.host !== stripeHost[action] || url.username || url.password)
    return null;
  return url.href;
}
