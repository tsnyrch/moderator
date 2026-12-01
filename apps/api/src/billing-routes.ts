import { Elysia } from 'elysia';
import type postgres from 'postgres';
import Stripe from 'stripe';
import { z } from 'zod';
import { sql } from '../../../packages/storage-postgres/src';
import { auth } from './auth';
import { fail, parse, uid } from './shared';

const Configuration = z.object({
  STRIPE_SECRET_KEY: z.string().regex(/^[rs]k_(test|live)_[a-zA-Z0-9_]+$/),
  STRIPE_WEBHOOK_SECRET: z.string().regex(/^whsec_[a-zA-Z0-9_]+$/),
  STRIPE_PRICE_ID: z.string().regex(/^price_[a-zA-Z0-9]+$/),
  UI_ORIGIN: z
    .url()
    .transform((value) => new URL(value))
    .refine((url) => {
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      return (
        (url.protocol === 'https:' || (local && url.protocol === 'http:')) &&
        !url.username &&
        !url.password &&
        url.pathname === '/' &&
        !url.search &&
        !url.hash
      );
    }),
});
type BillingConfig = z.infer<typeof Configuration> & { live: boolean };
type StripeResources = Pick<
  Stripe,
  | 'prices'
  | 'customers'
  | 'checkout'
  | 'billingPortal'
  | 'webhooks'
  | 'subscriptions'
  | 'charges'
  | 'invoicePayments'
  | 'invoices'
>;

const Price = z.object({
  id: z.string(),
  active: z.literal(true),
  livemode: z.boolean(),
  currency: z.string().regex(/^[a-z]{3}$/),
  billing_scheme: z.literal('per_unit'),
  type: z.literal('recurring'),
  unit_amount: z.number().int().positive(),
  recurring: z.object({
    interval: z.literal('month'),
    interval_count: z.literal(1),
    usage_type: z.literal('licensed'),
  }),
});
const resourceId = (prefix: string) =>
  z
    .string()
    .max(128)
    .regex(new RegExp(`^${prefix}_[a-zA-Z0-9_]+$`));
const reference = (prefix: string) => {
  const id = resourceId(prefix);
  return z
    .union([id, z.object({ id })])
    .transform((value) => (typeof value === 'string' ? value : value.id));
};
const Customer = z.object({ id: resourceId('cus'), livemode: z.boolean() });
const Session = z.object({
  id: resourceId('cs'),
  customer: reference('cus'),
  livemode: z.boolean(),
  mode: z.literal('subscription'),
  status: z.enum(['open', 'complete', 'expired']),
  url: z.string().nullable(),
  expires_at: z.number().int(),
  subscription: reference('sub').nullish(),
});
const Subscription = z.object({
  id: resourceId('sub'),
  customer: reference('cus'),
  livemode: z.boolean(),
  status: z.string().min(1).max(50),
  cancel_at_period_end: z.boolean(),
  items: z.object({
    data: z
      .array(
        z.object({
          price: z.object({ id: resourceId('price') }),
          current_period_end: z.number().int().positive(),
        }),
      )
      .nonempty(),
  }),
});
const Invoice = z.object({
  customer: reference('cus').nullable(),
  livemode: z.boolean(),
  parent: z
    .object({
      type: z.string(),
      subscription_details: z.object({ subscription: reference('sub') }).nullish(),
    })
    .nullable(),
});
const StripeEvent = z.object({
  id: resourceId('evt'),
  type: z.string(),
  created: z.number().int().positive(),
  livemode: z.boolean(),
  account: z.string().optional(),
  data: z.object({ object: z.unknown() }),
});
const Empty = z.object({}).strict().optional();
const RISK_EVENTS = [
  'charge.dispute.created',
  'charge.refunded',
  'radar.early_fraud_warning.created',
] as const;
const RiskEvent = z.enum(RISK_EVENTS);
const RETRY_WINDOW_MS = 23 * 60 * 60 * 1000;
const INTEGRATION_IDENTIFIER = 'talkwarden-project-monthly-pmwxagqv';

interface BillingRow {
  project_id: string;
  stripe_customer_id: string | null;
  customer_attempted_at: Date | null;
  stripe_subscription_id: string | null;
  stripe_price_id: string | null;
  subscription_status: string | null;
  current_period_end: Date | null;
  cancel_at_period_end: boolean;
  checkout_session_id: string | null;
  checkout_attempt_id: string | null;
  checkout_attempted_at: Date | null;
  checkout_expires_at: Date | null;
  checkout_price_id: string | null;
  last_invoice_status: string | null;
  last_invoice_at: Date | null;
  last_risk_event: string | null;
  last_risk_at: Date | null;
}

function withinRetryWindow(startedAt: Date | null) {
  return startedAt !== null && Date.now() - startedAt.getTime() < RETRY_WINDOW_MS;
}

function maySubscribe(row?: BillingRow) {
  return (
    !row ||
    (!row.stripe_subscription_id && !row.subscription_status) ||
    row.subscription_status === 'canceled' ||
    row.subscription_status === 'incomplete_expired'
  );
}

function stripeUnavailable(): never {
  fail(503, 'Stripe momentálně není dostupný nebo nemá platné nastavení.');
}

async function stripeCall<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch {
    stripeUnavailable();
  }
}

function providerData<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data);
  if (!result.success) stripeUnavailable();
  return result.data;
}

function appReturn(
  config: BillingConfig,
  projectId: string,
  event: 'success' | 'cancel' | 'portal',
) {
  const target = new URL('/billing', config.UI_ORIGIN);
  target.search = new URLSearchParams({ stripe: event, project: projectId }).toString();
  return target.href;
}

function hostedUrl(value: string | null, host: 'checkout.stripe.com' | 'billing.stripe.com') {
  const url = value === null ? null : URL.parse(value);
  if (!url || url.origin !== `https://${host}` || url.username || url.password) stripeUnavailable();
  return url.href;
}

async function loadPrice(stripe: StripeResources, config: BillingConfig) {
  const price = providerData(
    Price,
    await stripeCall(() => stripe.prices.retrieve(config.STRIPE_PRICE_ID)),
  );
  if (price.id !== config.STRIPE_PRICE_ID || price.livemode !== config.live) stripeUnavailable();
  return {
    amount: price.unit_amount,
    currency: price.currency,
    interval: price.recurring.interval,
    intervalCount: price.recurring.interval_count,
  };
}

async function billingFor(project: string, live: boolean) {
  const [row] = await sql<
    BillingRow[]
  >`select * from project_billing where project_id=${project} and stripe_livemode=${live}`;
  return row;
}

async function ensureCustomer(stripe: StripeResources, config: BillingConfig, project: string) {
  // Record the reservation before HTTP. Concurrent requests use identical inputs and a
  // provider idempotency key, even if the first connection dies before the local update.
  const [row] = await sql<BillingRow[]>`
    insert into project_billing (project_id,stripe_livemode,customer_attempted_at)
    values (${project},${config.live},now())
    on conflict (project_id,stripe_livemode) do update
      set customer_attempted_at=coalesce(project_billing.customer_attempted_at,excluded.customer_attempted_at)
    returning *
  `;
  if (row.stripe_customer_id) return row.stripe_customer_id;
  if (!withinRetryWindow(row.customer_attempted_at))
    fail(409, 'Připojení zákazníka čeká na ověření v Stripe.');
  const customer = providerData(
    Customer,
    await stripeCall(() =>
      stripe.customers.create(
        { metadata: { talkwarden_project_id: project } },
        { idempotencyKey: `tw-customer-${config.live ? 'live' : 'test'}-${project}` },
      ),
    ),
  );
  if (customer.livemode !== config.live) stripeUnavailable();
  const [saved] = await sql`
    update project_billing set stripe_customer_id=${customer.id},updated_at=now()
    where project_id=${project} and stripe_livemode=${config.live}
      and (stripe_customer_id is null or stripe_customer_id=${customer.id})
    returning project_id
  `;
  if (!saved) fail(409, 'Připojení zákazníka se mezitím změnilo.');
  return customer.id;
}

async function reserveCheckout(project: string, config: BillingConfig, expiredId?: string) {
  return sql.begin(async (tx) => {
    const [row] = await tx<BillingRow[]>`
      select * from project_billing where project_id=${project} and stripe_livemode=${config.live} for update
    `;
    if (!row || !maySubscribe(row))
      fail(409, 'Tento projekt už má předplatné. Otevřete správu plateb.');
    if (row.checkout_session_id && row.checkout_session_id !== expiredId)
      fail(409, 'Platební relace projektu se mezitím změnila. Zkuste ji načíst znovu.');
    if (row.checkout_attempt_id && !row.checkout_session_id) {
      if (
        !withinRetryWindow(row.checkout_attempted_at) ||
        row.checkout_price_id !== config.STRIPE_PRICE_ID
      )
        fail(409, 'Předchozí platební relace čeká na ověření v Stripe.');
      return row;
    }
    const [reserved] = await tx<BillingRow[]>`
      update project_billing set checkout_attempt_id=${uid()},checkout_attempted_at=now(),
        checkout_price_id=${config.STRIPE_PRICE_ID},checkout_session_id=null,checkout_url=null,
        checkout_expires_at=date_trunc('second',now())+interval '1 hour',updated_at=now()
      where project_id=${project} and stripe_livemode=${config.live}
      returning *
    `;
    return reserved;
  });
}

async function startCheckout(stripe: StripeResources, config: BillingConfig, project: string) {
  await loadPrice(stripe, config);
  if (!maySubscribe(await billingFor(project, config.live)))
    fail(409, 'Tento projekt už má předplatné. Otevřete správu plateb.');
  const customer = await ensureCustomer(stripe, config, project);
  const current = await billingFor(project, config.live);
  if (!maySubscribe(current)) fail(409, 'Tento projekt už má předplatné. Otevřete správu plateb.');

  let expiredId: string | undefined;
  const existingId = current?.checkout_session_id;
  if (existingId) {
    const existing = providerData(
      Session,
      await stripeCall(() => stripe.checkout.sessions.retrieve(existingId)),
    );
    if (
      existing.id !== existingId ||
      existing.customer !== customer ||
      existing.livemode !== config.live
    )
      stripeUnavailable();
    if (existing.status === 'open' && existing.expires_at * 1000 > Date.now())
      return hostedUrl(existing.url, 'checkout.stripe.com');
    const completedAndEnded =
      existing.status === 'complete' &&
      !!existing.subscription &&
      existing.subscription === current.stripe_subscription_id;
    if (existing.status !== 'expired' && !completedAndEnded)
      fail(409, 'Předchozí platební relace čeká na potvrzení z Stripe.');
    expiredId = existing.id;
  }

  const reserved = await reserveCheckout(project, config, expiredId);
  if (!reserved.checkout_expires_at || !reserved.checkout_attempt_id) stripeUnavailable();
  const expires = Math.floor(reserved.checkout_expires_at.getTime() / 1000);
  const session = providerData(
    Session,
    await stripeCall(() =>
      stripe.checkout.sessions.create(
        {
          mode: 'subscription',
          customer,
          line_items: [{ price: config.STRIPE_PRICE_ID, quantity: 1 }],
          client_reference_id: project,
          integration_identifier: INTEGRATION_IDENTIFIER,
          expires_at: expires,
          success_url: appReturn(config, project, 'success'),
          cancel_url: appReturn(config, project, 'cancel'),
        },
        { idempotencyKey: `tw-checkout-${reserved.checkout_attempt_id}` },
      ),
    ),
  );
  if (session.customer !== customer || session.livemode !== config.live) stripeUnavailable();
  const url = session.status === 'open' ? hostedUrl(session.url, 'checkout.stripe.com') : null;
  const [saved] = await sql<BillingRow[]>`
    update project_billing set checkout_session_id=${session.id},checkout_url=${url},
      checkout_expires_at=to_timestamp(${session.expires_at}::double precision),updated_at=now()
    where project_id=${project} and stripe_livemode=${config.live}
      and checkout_attempt_id=${reserved.checkout_attempt_id}
    returning *
  `;
  if (!saved || !maySubscribe(saved) || !url)
    fail(409, 'Platební relace se změnila. Obnovte její stav.');
  return url;
}

type BillingLink = { customer: string; subscription: string };

function invoiceLink(value: unknown, live: boolean) {
  const invoice = providerData(Invoice, value);
  if (
    invoice.livemode !== live ||
    invoice.parent?.type !== 'subscription_details' ||
    !invoice.customer ||
    !invoice.parent.subscription_details
  )
    return null;
  return {
    customer: invoice.customer,
    subscription: invoice.parent.subscription_details.subscription,
  };
}

async function billingRiskLinks(
  stripe: StripeResources,
  type: string,
  value: unknown,
  live: boolean,
) {
  const paymentFields = z.object({
    payment_intent: reference('pi').nullish(),
    charge: reference('ch').nullish(),
  });
  const object = providerData(paymentFields, value);
  let intent = object.payment_intent;
  if (!intent && object.charge && type !== 'charge.refunded') {
    const chargeId = object.charge;
    const charge = providerData(
      paymentFields,
      await stripeCall(() => stripe.charges.retrieve(chargeId)),
    );
    intent = charge.payment_intent;
  }
  if (!intent) return [];
  const paymentIntent = intent;
  return stripeCall(async () => {
    const links = new Map<string, BillingLink>();
    const invoiceIds = new Set<string>();
    for await (const payment of stripe.invoicePayments.list({
      payment: { type: 'payment_intent', payment_intent: paymentIntent },
      status: 'paid',
      limit: 100,
    })) {
      const invoiceId = providerData(reference('in'), payment.invoice);
      if (invoiceIds.has(invoiceId)) continue;
      invoiceIds.add(invoiceId);
      const link = invoiceLink(await stripe.invoices.retrieve(invoiceId), live);
      if (link) links.set(link.subscription, link);
    }
    return [...links.values()].sort((a, b) => a.customer.localeCompare(b.customer));
  });
}

async function syncSubscription(
  tx: postgres.TransactionSql,
  stripe: StripeResources,
  config: BillingConfig,
  link: BillingLink,
  ended?: z.infer<typeof Subscription>,
) {
  const [row] = await tx<BillingRow[]>`
    select * from project_billing where stripe_customer_id=${link.customer}
      and stripe_livemode=${config.live} for update
  `;
  if (
    !row ||
    (row.stripe_subscription_id &&
      row.stripe_subscription_id !== link.subscription &&
      !maySubscribe(row))
  )
    return false;

  // Fetch the current object while this one project's state is locked. Delayed
  // delivery cannot overwrite a newer subscription snapshot with an old payload.
  const subscription =
    ended ??
    providerData(
      Subscription,
      await stripeCall(() => stripe.subscriptions.retrieve(link.subscription)),
    );
  if (
    subscription.id !== link.subscription ||
    subscription.customer !== link.customer ||
    subscription.livemode !== config.live
  )
    stripeUnavailable();
  const product = subscription.items.data[0];
  const sameSubscription = row.stripe_subscription_id === subscription.id;
  if (
    !sameSubscription &&
    (subscription.items.data.length !== 1 ||
      ![config.STRIPE_PRICE_ID, row.checkout_price_id, row.stripe_price_id].includes(
        product.price.id,
      ))
  )
    return false;
  if (
    row.stripe_subscription_id &&
    !sameSubscription &&
    ['canceled', 'incomplete_expired'].includes(subscription.status)
  )
    return false;
  await tx`
    update project_billing set stripe_subscription_id=${subscription.id},stripe_price_id=${product.price.id},
      subscription_status=${subscription.status},current_period_end=to_timestamp(${product.current_period_end}::double precision),
      cancel_at_period_end=${subscription.cancel_at_period_end},
      last_invoice_status=case when ${sameSubscription} then last_invoice_status end,
      last_invoice_at=case when ${sameSubscription} then last_invoice_at end,updated_at=now()
    where project_id=${row.project_id} and stripe_livemode=${config.live}
  `;
  return true;
}

async function handleWebhook(stripe: StripeResources, config: BillingConfig, request: Request) {
  const sig = request.headers.get('stripe-signature');
  if (!sig) fail(400, 'Chybí podpis Stripe.');
  let verified: unknown;
  try {
    verified = await stripe.webhooks.constructEventAsync(
      await request.text(),
      sig,
      config.STRIPE_WEBHOOK_SECRET,
    );
  } catch {
    fail(400, 'Podpis Stripe není platný.');
  }
  const event = parse(StripeEvent, verified);
  if (event.livemode !== config.live || event.account)
    fail(400, 'Stripe událost nepatří k tomuto prostředí.');
  if ((await sql`select id from stripe_billing_events where id=${event.id}`).length)
    return { received: true };

  const object = event.data.object;
  const source = z.object({
    customer: reference('cus').nullable(),
    subscription: reference('sub').nullable(),
    mode: z.string(),
    id: resourceId('cs'),
    payment_status: z.enum(['paid', 'unpaid', 'no_payment_required']).optional(),
  });
  let link: BillingLink | null = null;
  let sessionId: string | undefined;
  let expiredCustomer: string | undefined;
  let ended: z.infer<typeof Subscription> | undefined;
  let invoiceStatus: 'paid' | 'payment_failed' | undefined;
  const risk = RiskEvent.safeParse(event.type);
  const selectedRisk = risk.success ? risk.data : undefined;
  let riskLinks: BillingLink[] = [];

  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
    case 'checkout.session.expired': {
      const session = providerData(source, object);
      if (session.mode !== 'subscription' || !session.customer) break;
      sessionId = session.id;
      if (event.type === 'checkout.session.expired') expiredCustomer = session.customer;
      else if (session.subscription && session.payment_status === 'paid')
        link = { customer: session.customer, subscription: session.subscription };
      break;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      const subscription = providerData(Subscription, object);
      link = { customer: subscription.customer, subscription: subscription.id };
      if (event.type === 'customer.subscription.deleted' && subscription.status === 'canceled')
        ended = subscription;
      break;
    }
    case 'invoice.paid':
    case 'invoice.payment_failed':
      link = invoiceLink(object, config.live);
      invoiceStatus = event.type === 'invoice.paid' ? 'paid' : 'payment_failed';
      break;
    default:
      if (!selectedRisk) return { received: true };
      riskLinks = await billingRiskLinks(stripe, selectedRisk, object, config.live);
  }

  await sql.begin(async (tx) => {
    const [seen] =
      await tx`insert into stripe_billing_events(id) values(${event.id}) on conflict do nothing returning id`;
    if (!seen) return;
    const clearCheckout = sql`checkout_session_id=null,checkout_url=null,checkout_expires_at=null,
      checkout_attempt_id=null,checkout_attempted_at=null,checkout_price_id=null,updated_at=now()`;
    if (expiredCustomer) {
      await tx`update project_billing set ${clearCheckout} where stripe_customer_id=${expiredCustomer}
        and stripe_livemode=${config.live} and checkout_session_id=${sessionId ?? ''}`;
    }
    if (link && (await syncSubscription(tx, stripe, config, link, ended))) {
      if (sessionId) {
        await tx`update project_billing set ${clearCheckout} where stripe_customer_id=${link.customer}
          and stripe_livemode=${config.live} and checkout_session_id=${sessionId}`;
      }
      if (invoiceStatus) {
        await tx`update project_billing set last_invoice_status=${invoiceStatus},
          last_invoice_at=to_timestamp(${event.created}::double precision),updated_at=now()
          where stripe_customer_id=${link.customer} and stripe_livemode=${config.live}
          and (last_invoice_at is null or last_invoice_at < to_timestamp(${event.created}::double precision)
            or (last_invoice_at=to_timestamp(${event.created}::double precision) and ${invoiceStatus}='paid'))`;
      }
    }
    if (selectedRisk) {
      for (const target of riskLinks) {
        await tx`update project_billing set last_risk_event=${selectedRisk},
          last_risk_at=to_timestamp(${event.created}::double precision),updated_at=now()
          where stripe_customer_id=${target.customer} and stripe_livemode=${config.live}
            and (last_risk_at is null or last_risk_at < to_timestamp(${event.created}::double precision))`;
      }
    }
  });
  return { received: true };
}

export function createBillingRoutes(
  environment: Readonly<Record<string, string | undefined>>,
  resources?: StripeResources,
) {
  const parsed = Configuration.safeParse(environment);
  const config = parsed.success
    ? { ...parsed.data, live: /^[rs]k_live_/.test(parsed.data.STRIPE_SECRET_KEY) }
    : null;
  const stripe = config
    ? (resources ?? new Stripe(config.STRIPE_SECRET_KEY, { timeout: 6500, maxNetworkRetries: 0 }))
    : null;
  return new Elysia()
    .get('/api/billing', async ({ request }) => {
      const user = await auth(request);
      const canManage = user.role === 'admin';
      const [row, plan] =
        config && stripe
          ? await Promise.all([
              billingFor(user.tenant_id, config.live),
              loadPrice(stripe, config).catch(() => null),
            ])
          : [undefined, null];
      return {
        configured: !!config,
        mode: config ? (config.live ? 'live' : 'test') : null,
        plan,
        billing: row
          ? {
              status: row.subscription_status,
              currentPeriodEnd: row.current_period_end?.toISOString() ?? null,
              cancelAtPeriodEnd: row.cancel_at_period_end,
              lastInvoiceStatus: row.last_invoice_status,
              lastInvoiceAt: row.last_invoice_at?.toISOString() ?? null,
              lastRiskEvent: row.last_risk_event,
              lastRiskAt: row.last_risk_at?.toISOString() ?? null,
            }
          : null,
        canManage,
        canOpenPortal: canManage && !!row?.stripe_customer_id,
        canStartCheckout: canManage && !!plan && maySubscribe(row),
      };
    })
    .post('/api/billing/checkout', async ({ request, body }) => {
      const user = await auth(request, ['admin']);
      parse(Empty, body);
      if (!config || !stripe) stripeUnavailable();
      return { url: await startCheckout(stripe, config, user.tenant_id) };
    })
    .post('/api/billing/portal', async ({ request, body }) => {
      const user = await auth(request, ['admin']);
      parse(Empty, body);
      if (!config || !stripe) stripeUnavailable();
      const row = await billingFor(user.tenant_id, config.live);
      if (!row?.stripe_customer_id) fail(409, 'Projekt zatím nemá zákazníka v Stripe.');
      const customer = row.stripe_customer_id;
      const portal = providerData(
        z.object({ url: z.string() }),
        await stripeCall(() =>
          stripe.billingPortal.sessions.create({
            customer,
            return_url: appReturn(config, user.tenant_id, 'portal'),
          }),
        ),
      );
      return { url: hostedUrl(portal.url, 'billing.stripe.com') };
    })
    .post(
      '/api/billing/webhook',
      async ({ request }) => {
        if (!config || !stripe) stripeUnavailable();
        return handleWebhook(stripe, config, request);
      },
      { parse: 'none' },
    );
}

export const routes = createBillingRoutes(process.env);
