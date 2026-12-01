import { expect, test } from 'bun:test';
import { TelegramAdapter, executeDemo, type FetchLike } from './index';
const token = '123456:fixture_only';
function fixtures(options: { deleteError?: string; permissions?: boolean; webhook?: string } = {}) {
  const calls: string[] = [];
  const fetcher: FetchLike = async (input, _init) => {
    const method = String(input).split('/').at(-1)!;
    calls.push(method);
    if (method === 'deleteMessage' && options.deleteError === 'timeout')
      throw new DOMException('token must not escape', 'TimeoutError');
    if (method === 'deleteMessage' && options.deleteError === 'server')
      return Response.json({ ok: false, error_code: 500 }, { status: 500 });
    if (method === 'deleteMessage' && options.deleteError === 'malformed') return Response.json({});
    if (method === 'deleteMessage' && options.deleteError === 'forbidden')
      return Response.json(
        { ok: false, error_code: 403, description: 'sensitive provider detail' },
        { status: 403 },
      );
    const values: Record<string, unknown> = {
      getMe: { id: 123456, is_bot: true },
      getChat: { id: -100123, type: 'supergroup', title: 'Fixture group' },
      getChatMember: {
        status: 'administrator',
        can_delete_messages: options.permissions !== false,
      },
      getWebhookInfo: { url: options.webhook ?? '' },
      deleteMessage: true,
      getUpdates: [
        {
          update_id: 3,
          message: {
            message_id: 10,
            date: 1,
            chat: { id: -100123, type: 'supergroup' },
            text: 'hello',
          },
        },
      ],
    };
    return Response.json({ ok: true, result: values[method] });
  };
  return { adapter: new TelegramAdapter(fetcher), calls };
}
test('Telegram verifies exact group, bot permissions and no competing webhook', async () => {
  const { adapter, calls } = fixtures();
  expect((await adapter.verify(token, '-100123')).verified).toBe(true);
  expect(calls).toEqual(['getMe', 'getChat', 'getChatMember', 'getWebhookInfo']);
  await expect(fixtures({ permissions: false }).adapter.verify(token, '-100123')).rejects.toThrow(
    'DELETE_PERMISSION_REQUIRED',
  );
  await expect(
    fixtures({ webhook: 'https://other.example' }).adapter.verify(token, '-100123'),
  ).rejects.toThrow('EXISTING_WEBHOOK');
  await expect(adapter.verify(token, '123')).rejects.toThrow('GROUP_ID_REQUIRED');
});
test('unsupported hide never turns into Telegram delete', async () => {
  const { adapter, calls } = fixtures();
  expect((await adapter.execute(token, '-100123', '10', 'hide')).code).toBe('UNSUPPORTED_ACTION');
  expect(calls).toHaveLength(0);
});
test('an unsafe numeric Telegram message ID never dispatches to a rounded target', async () => {
  const { adapter, calls } = fixtures();
  expect(await adapter.prepareDeletion(token, '-100123', '9007199254740993', 'delete')).toEqual({
    status: 'failed',
    code: 'INVALID_TARGET',
  });
  expect(calls).toHaveLength(0);
});
test('Telegram deletion preparation only reads and the verified intent dispatches once', async () => {
  const { adapter, calls } = fixtures();
  const prepared = await adapter.prepareDeletion(token, '-100123', '10', 'delete');
  expect(calls).toEqual(['getMe', 'getChat', 'getChatMember', 'getWebhookInfo']);
  if (prepared.status !== 'ready') throw new Error('Expected verified deletion intent');

  const results = await Promise.all([prepared.dispatch(), prepared.dispatch()]);
  expect(results).toEqual([{ status: 'succeeded' }, { status: 'succeeded' }]);
  expect(calls.slice(4)).toEqual(['deleteMessage']);
});
test('a failed Telegram permission check exposes no deletion dispatch', async () => {
  const { adapter, calls } = fixtures({ permissions: false });
  expect(await adapter.prepareDeletion(token, '-100123', '10', 'delete')).toEqual({
    status: 'failed',
    code: 'DELETE_PERMISSION_REQUIRED',
  });
  expect(calls).toEqual(['getMe', 'getChat', 'getChatMember']);
});
test('provider acknowledgement required; timeout is unknown and forbidden fails', async () => {
  expect((await fixtures().adapter.execute(token, '-100123', '10', 'delete')).status).toBe(
    'succeeded',
  );
  expect(
    (await fixtures({ deleteError: 'timeout' }).adapter.execute(token, '-100123', '10', 'delete'))
      .status,
  ).toBe('unknown');
  expect(
    (await fixtures({ deleteError: 'server' }).adapter.execute(token, '-100123', '10', 'delete'))
      .status,
  ).toBe('unknown');
  expect(
    await fixtures({ deleteError: 'malformed' }).adapter.execute(token, '-100123', '10', 'delete'),
  ).toEqual({ status: 'unknown', code: 'RESPONSE_UNKNOWN' });
  expect(
    await fixtures({ deleteError: 'forbidden' }).adapter.execute(token, '-100123', '10', 'delete'),
  ).toEqual({ status: 'failed', code: 'FORBIDDEN' });
});
test('poll normalized updates and capability distinctions', async () => {
  expect((await fixtures().adapter.poll(token, 0))[0]?.update_id).toBe(3);
  expect(executeDemo('facebook', 'hide').status).toBe('succeeded');
  expect(executeDemo('facebook', 'unhide').status).toBe('succeeded');
  expect(executeDemo('telegram', 'delete').status).toBe('succeeded');
  expect(executeDemo('telegram', 'unhide').status).toBe('failed');
});

test('malformed Telegram update payload fails at the HTTP boundary', async () => {
  const adapter = new TelegramAdapter(async () =>
    Response.json({
      ok: true,
      result: [{ update_id: 3, message: { message_id: 'untrusted-string', chat: {} } }],
    }),
  );
  await expect(adapter.poll(token, 0)).rejects.toThrow('INVALID_UPDATES');
});
