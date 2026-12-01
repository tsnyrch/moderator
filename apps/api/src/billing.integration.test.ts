import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Elysia } from 'elysia';
import Stripe from 'stripe';
import { sql } from '../../../packages/storage-postgres/src';
import { createBillingRoutes } from './billing-routes';
import { HttpError } from './shared';

const suite = process.env.INTEGRATION_TESTS === '1' ? describe : describe.skip;

suite('Project billing with an isolated Stripe transport', () => {
  const suffix = crypto.randomUUID().replaceAll('-', '');
  const project = `billing-${suffix}`;
  const foreignProject = `${project}-other`;
  const customer = `cus_${suffix}`;
  const liveCustomer = `cus_live${suffix}`;
  const session = `cs_test_${suffix}`;
  const subscription = `sub_${suffix}`;
  const invoice = `in_${suffix}`;
  const price = `price_${suffix}`;
  const eventPrefix = `evt_${suffix}`;
  const checkoutUrl = `https://checkout.stripe.com/c/pay/${session}`;
  const portalUrl = `https://billing.stripe.com/p/session/${suffix}`;
  const environment = {
    STRIPE_SECRET_KEY: `rk_test_fixture_${suffix}`,
    STRIPE_WEBHOOK_SECRET: `whsec_fixture_${suffix}`,
    STRIPE_PRICE_ID: price,
    UI_ORIGIN: process.env.UI_ORIGIN ?? 'http://localhost:19100',
  };
  const admin = { user: crypto.randomUUID(), session: crypto.randomUUID(), role: 'admin' };
  const viewer = { user: crypto.randomUUID(), session: crypto.randomUUID(), role: 'viewer' };
  const csrf = crypto.randomUUID();
  const now = Math.floor(Date.now() / 1000);
  let expireAt = now + 3600;
  let sessionStatus = 'open';
  let subscriptionStatus = 'active';
  let failCheckout = true;
  const calls: { path: string; key: string | null; form: URLSearchParams }[] = [];

  function subscriptionObject(status = subscriptionStatus) {
    return {
      id: subscription,
      object: 'subscription',
      customer,
      livemode: false,
      status,
      cancel_at_period_end: status === 'past_due',
      items: { data: [{ price: { id: price }, current_period_end: now + 86400 }] },
    };
  }

  function invoiceObject() {
    return {
      id: invoice,
      object: 'invoice',
      customer,
      livemode: false,
      parent: { type: 'subscription_details', subscription_details: { subscription } },
    };
  }

  const mockedFetch: typeof fetch = Object.assign(
    async (input: RequestInfo | URL, options?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const form = new URLSearchParams(typeof options?.body === 'string' ? options.body : '');
      calls.push({
        path: url.pathname,
        key: new Headers(options?.headers).get('idempotency-key'),
        form,
      });
      if (url.pathname === `/v1/prices/${price}`)
        return Response.json({
          id: price,
          active: true,
          livemode: false,
          currency: 'czk',
          billing_scheme: 'per_unit',
          unit_amount: 49000,
          type: 'recurring',
          recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' },
        });
      if (url.pathname === '/v1/customers') return Response.json({ id: customer, livemode: false });
      if (url.pathname === '/v1/checkout/sessions') {
        expireAt = Number(form.get('expires_at'));
        if (failCheckout) {
          failCheckout = false;
          throw new TypeError('private fixture detail');
        }
      }
      if (
        url.pathname === '/v1/checkout/sessions' ||
        url.pathname === `/v1/checkout/sessions/${session}`
      ) {
        return Response.json({
          id: session,
          customer,
          livemode: false,
          mode: 'subscription',
          status: sessionStatus,
          url: sessionStatus === 'open' ? checkoutUrl : null,
          expires_at: expireAt,
          subscription: sessionStatus === 'complete' ? subscription : null,
        });
      }
      if (url.pathname === '/v1/billing_portal/sessions') return Response.json({ url: portalUrl });
      if (url.pathname === `/v1/subscriptions/${subscription}`)
        return Response.json(subscriptionObject());
      if (url.pathname === `/v1/invoices/${invoice}`) return Response.json(invoiceObject());
      if (url.pathname === '/v1/invoice_payments')
        return Response.json({
          object: 'list',
          has_more: false,
          data: [{ invoice }],
          url: '/v1/invoice_payments',
        });
      throw new Error('Unexpected fixture provider request');
    },
    { preconnect: fetch.preconnect },
  );
  const stripe = new Stripe(environment.STRIPE_SECRET_KEY, {
    httpClient: Stripe.createFetchHttpClient(mockedFetch),
    maxNetworkRetries: 0,
  });
  const app = new Elysia()
    .onError(({ error, set }) => {
      set.status = error instanceof HttpError ? error.status : 500;
      return { error: error instanceof HttpError ? error.message : 'Unhandled fixture error' };
    })
    .use(createBillingRoutes(environment, stripe));

  function request(
    path: string,
    method = 'GET',
    actor = admin,
    scope = project,
    token: string = csrf,
  ) {
    return app.handle(
      new Request(`http://localhost:3000/api/billing${path}`, {
        method,
        headers: {
          cookie: `tw_session=${actor.session}`,
          'x-project-id': scope,
          'x-csrf-token': token,
        },
      }),
    );
  }

  async function deliver(type: string, object: object, key: string, created = now, valid = true) {
    const payload = JSON.stringify(
      {
        id: `${eventPrefix}${key}`,
        type,
        created,
        livemode: false,
        data: { object },
        description: 'Původní formát těla',
      },
      null,
      2,
    );
    const signature = await stripe.webhooks.generateTestHeaderStringAsync({
      payload,
      secret: environment.STRIPE_WEBHOOK_SECRET,
    });
    return app.handle(
      new Request('http://localhost:3000/api/billing/webhook', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'stripe-signature': signature },
        body: valid ? payload : `${payload}\n`,
      }),
    );
  }

  beforeAll(async () => {
    await sql.begin(async (tx) => {
      await tx`insert into projects(id,name) values(${project},'Billing fixture'),(${foreignProject},'Foreign billing fixture')`;
      for (const actor of [admin, viewer]) {
        await tx`insert into users(id,email,password_hash) values(${actor.user},${`${actor.user}@test.invalid`},'unused')`;
        await tx`insert into sessions(id,user_id,csrf,expires_at) values(${actor.session},${actor.user},${csrf},now()+interval '1 hour')`;
        await tx`insert into project_memberships(project_id,user_id,role) values(${project},${actor.user},${actor.role})`;
      }
      await tx`insert into project_billing(project_id,stripe_livemode,stripe_customer_id,subscription_status)
        values(${project},true,${liveCustomer},'active')`;
    });
  });

  afterAll(async () => {
    await sql.begin(async (tx) => {
      await tx`delete from stripe_billing_events where left(id,${eventPrefix.length})=${eventPrefix}`;
      await tx`delete from projects where id in (${project},${foreignProject})`;
      await tx`delete from users where id in (${admin.user},${viewer.user})`;
    });
  });

  test('scopes paid state, reuses checkout safely and applies verified asynchronous updates', async () => {
    expect((await request('', 'GET', admin, foreignProject)).status).toBe(403);
    expect((await request('/checkout', 'POST', viewer)).status).toBe(403);
    expect((await request('/checkout', 'POST', admin, project, 'invalid')).status).toBe(403);
    expect((await request('/portal', 'POST')).status).toBe(409);
    const initial = await request('');
    expect(initial.status).toBe(200);
    expect(await initial.json()).toMatchObject({
      configured: true,
      mode: 'test',
      billing: null,
      canStartCheckout: true,
      canOpenPortal: false,
      plan: { amount: 49000, currency: 'czk', interval: 'month', intervalCount: 1 },
    });

    const interrupted = await request('/checkout', 'POST');
    expect(interrupted.status).toBe(503);
    expect(await interrupted.text()).not.toContain('private fixture detail');
    const retried = await request('/checkout', 'POST');
    expect(retried.status).toBe(200);
    expect(await retried.json()).toEqual({ url: checkoutUrl });
    expect(await (await request('/checkout', 'POST')).json()).toEqual({ url: checkoutUrl });
    const creates = calls.filter((call) => call.path === '/v1/checkout/sessions');
    expect(creates).toHaveLength(2);
    expect(creates.map((call) => call.key)).toEqual([creates[0].key, creates[0].key]);
    expect(creates[0].key).toStartWith('tw-checkout-');
    expect(creates[0].form.toString()).toBe(creates[1].form.toString());
    expect(creates[0].form.get('customer')).toBe(customer);
    expect(creates[0].form.get('line_items[0][price]')).toBe(price);
    expect(creates[0].form.get('success_url')).toBe(
      `${environment.UI_ORIGIN}/billing?stripe=success&project=${project}`,
    );
    expect(calls.filter((call) => call.path === '/v1/customers')).toHaveLength(1);
    expect(await (await request('/portal', 'POST')).json()).toEqual({ url: portalUrl });

    sessionStatus = 'complete';
    const completion = {
      id: session,
      customer,
      subscription,
      mode: 'subscription',
      payment_status: 'unpaid',
    };
    expect(
      (await deliver('checkout.session.completed', completion, 'bad', now, false)).status,
    ).toBe(400);
    expect((await deliver('checkout.session.completed', completion, 'unpaid')).status).toBe(200);
    expect(await (await request('')).json()).toMatchObject({
      billing: { status: null, lastInvoiceStatus: null },
    });
    expect((await request('/checkout', 'POST')).status).toBe(409);
    expect(
      (
        await deliver(
          'checkout.session.async_payment_succeeded',
          { ...completion, payment_status: 'paid' },
          'settled',
        )
      ).status,
    ).toBe(200);
    expect(await (await request('')).json()).toMatchObject({
      billing: { status: 'active', lastInvoiceStatus: null },
      canStartCheckout: false,
    });

    subscriptionStatus = 'past_due';
    expect(
      (await deliver('invoice.payment_failed', invoiceObject(), 'failed', now + 1)).status,
    ).toBe(200);
    expect(await (await request('')).json()).toMatchObject({
      billing: { status: 'past_due', lastInvoiceStatus: 'payment_failed', cancelAtPeriodEnd: true },
    });
    subscriptionStatus = 'active';
    expect((await deliver('invoice.paid', invoiceObject(), 'paid', now + 1)).status).toBe(200);
    expect(
      (await deliver('invoice.payment_failed', invoiceObject(), 'failed', now + 1)).status,
    ).toBe(200);
    expect(
      (await deliver('invoice.payment_failed', invoiceObject(), 'failedagain', now + 1)).status,
    ).toBe(200);
    expect(
      (await deliver('charge.refunded', { payment_intent: `pi_${suffix}` }, 'refund', now + 2))
        .status,
    ).toBe(200);
    const final = await request('', 'GET', viewer);
    expect(await final.json()).toMatchObject({
      canManage: false,
      canOpenPortal: false,
      billing: { status: 'active', lastInvoiceStatus: 'paid', lastRiskEvent: 'charge.refunded' },
    });
    expect(
      (
        await deliver(
          'customer.subscription.deleted',
          subscriptionObject('canceled'),
          'deleted',
          now + 3,
        )
      ).status,
    ).toBe(200);
    expect(await (await request('')).json()).toMatchObject({
      billing: { status: 'canceled' },
      canStartCheckout: true,
    });
  });
});
