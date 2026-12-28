import { createServer } from 'node:http2';
import * as restate from '@restatedev/restate-sdk';

const workForever = (ctx: restate.Context) =>
  ctx.run('long work', () => new Promise<never>(() => undefined));

const options = {
  journalRetention: { days: 1 },
  inactivityTimeout: { hours: 1 },
  abortTimeout: { hours: 1 },
};
const suspendAtOnce = { ...options, inactivityTimeout: { milliseconds: 1 } };

const reports = restate.service({
  name: 'Reports',
  handlers: { build: workForever },
  options,
});

const checkout = restate.service({
  name: 'acme.Checkout',
  handlers: {
    pay: async (ctx: restate.Context, amount: number) => {
      const receipt = await ctx.run('charge card', () => `receipt-${amount}`);
      if (amount < 0) throw new restate.TerminalError('Card declined');
      return receipt;
    },
    refund: async (ctx: restate.Context) => {
      await ctx.sleep({ days: 30 }, 'wait for the bank');
    },
  },
  options: suspendAtOnce,
});

const shipping = restate.service({
  name: 'Shipping',
  handlers: {
    deliver: async () => {
      throw new Error('Courier is offline');
    },
    label: restate.handlers.handler(
      { retryPolicy: { maxAttempts: 1, onMaxAttempts: 'pause' } },
      async () => {
        throw new Error('Printer is out of paper');
      },
    ),
  },
  options: {
    ...options,
    retryPolicy: { initialInterval: { hours: 6 }, maxInterval: { hours: 6 } },
  },
});

const cart = restate.object({
  name: 'acme.Cart',
  handlers: {
    add: async (ctx: restate.ObjectContext, item: string) => {
      ctx.set(item, ((await ctx.get<number>(item)) ?? 0) + 1);
      ctx.set('status', 'open');
    },
    hold: workForever,
  },
  options,
});

const signup = restate.workflow({
  name: 'Signup',
  handlers: {
    run: async (ctx: restate.WorkflowContext, plan: string) => {
      ctx.set('plan', plan);
      if (plan === 'trial') await ctx.promise('approved');
      return ctx.serviceClient(checkout).pay(20);
    },
  },
  options: { ...suspendAtOnce, workflowRetention: { days: 1 } },
});

const port = Number(process.env['SERVICES_PORT']);
const deployments = [
  [reports, checkout, shipping, cart, signup],
  [reports],
  [reports],
];
deployments.forEach((services, index) => {
  createServer(restate.createEndpointHandler({ services })).listen(
    port + index,
    '127.0.0.1',
  );
});
