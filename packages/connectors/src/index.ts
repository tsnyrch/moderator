import { z } from 'zod';
/** Public adapters contain no persistence or application permissions. */
export type ActionResult = {
  status: 'succeeded' | 'failed' | 'unknown';
  code?: string;
  message?: string;
  simulated?: boolean;
};
export type PreparedTelegramDeletion =
  { status: 'ready'; dispatch: () => Promise<ActionResult> } | { status: 'failed'; code: string };
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
const TelegramResponseSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), result: z.unknown() }),
  z.object({ ok: z.literal(false), error_code: z.number().int() }),
]);
const TelegramBotSchema = z.object({ id: z.number().int().safe(), is_bot: z.literal(true) });
const TelegramGroupSchema = z.object({
  id: z.number().int().safe(),
  type: z.enum(['group', 'supergroup']),
  title: z.string().optional(),
});
const TelegramMemberSchema = z.object({
  status: z.string(),
  can_delete_messages: z.boolean().optional(),
});
const TelegramWebhookSchema = z.object({ url: z.string() });
const TelegramMessageSchema = z.object({
  message_id: z.number().int().positive().safe(),
  date: z.number().int().nonnegative(),
  edit_date: z.number().int().nonnegative().optional(),
  chat: z.object({ id: z.number().int().safe(), type: z.string(), title: z.string().optional() }),
  from: z
    .object({
      id: z.number().int().safe(),
      first_name: z.string().optional(),
      username: z.string().optional(),
    })
    .optional(),
  sender_chat: z.object({ id: z.number().int().safe(), title: z.string().optional() }).optional(),
  text: z.string().optional(),
  caption: z.string().optional(),
  reply_to_message: z
    .object({ text: z.string().optional(), caption: z.string().optional() })
    .optional(),
});
const TelegramUpdateSchema = z.object({
  update_id: z.number().int().nonnegative().safe(),
  message: TelegramMessageSchema.optional(),
  edited_message: TelegramMessageSchema.optional(),
});
export type TelegramMessage = z.infer<typeof TelegramMessageSchema>;
export type TelegramUpdate = z.infer<typeof TelegramUpdateSchema>;
export class TelegramError extends Error {
  constructor(public code: string) {
    super(`Telegram: ${code}`);
  }
}

export class TelegramAdapter {
  constructor(private fetcher: FetchLike = fetch) {}
  private async call(
    token: string,
    method: string,
    payload: Record<string, unknown>,
    timeout = 15000,
  ): Promise<unknown> {
    if (!/^\d+:[A-Za-z0-9_-]+$/.test(token)) throw new TelegramError('INVALID_TOKEN');
    let response: Response;
    try {
      response = await this.fetcher(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      throw new TelegramError('NETWORK_UNKNOWN');
    }
    let payloadBody: unknown;
    try {
      payloadBody = await response.json();
    } catch {
      throw new TelegramError('RESPONSE_UNKNOWN');
    }
    const parsed = TelegramResponseSchema.safeParse(payloadBody);
    if (!parsed.success || response.status >= 500) throw new TelegramError('RESPONSE_UNKNOWN');
    const body = parsed.data;
    if (!body.ok) {
      if (body.error_code >= 500) throw new TelegramError('RESPONSE_UNKNOWN');
      throw new TelegramError(
        body.error_code === 429
          ? 'RATE_LIMITED'
          : body.error_code === 401
            ? 'INVALID_TOKEN'
            : body.error_code === 403
              ? 'FORBIDDEN'
              : 'PROVIDER_REJECTED',
      );
    }
    if (!response.ok || body.result === undefined) throw new TelegramError('RESPONSE_UNKNOWN');
    return body.result;
  }
  async verify(token: string, chatId: string) {
    if (!/^-\d+$/.test(chatId)) throw new TelegramError('GROUP_ID_REQUIRED');
    const bot = TelegramBotSchema.safeParse(await this.call(token, 'getMe', {}));
    if (!bot.success) throw new TelegramError('BOT_REQUIRED');
    const chat = TelegramGroupSchema.safeParse(
      await this.call(token, 'getChat', { chat_id: chatId }),
    );
    if (!chat.success || String(chat.data.id) !== chatId) throw new TelegramError('GROUP_REQUIRED');
    const member = TelegramMemberSchema.safeParse(
      await this.call(token, 'getChatMember', { chat_id: chatId, user_id: bot.data.id }),
    );
    if (
      !member.success ||
      !(
        member.data.status === 'creator' ||
        (member.data.status === 'administrator' && member.data.can_delete_messages)
      )
    )
      throw new TelegramError('DELETE_PERMISSION_REQUIRED');
    const webhook = TelegramWebhookSchema.safeParse(await this.call(token, 'getWebhookInfo', {}));
    if (!webhook.success) throw new TelegramError('RESPONSE_UNKNOWN');
    if (webhook.data.url) throw new TelegramError('EXISTING_WEBHOOK');
    return {
      botId: bot.data.id,
      chatId,
      title: chat.data.title ?? chatId,
      verified: true as const,
      permissionStatus: 'verified',
      canDelete: true,
    };
  }
  async poll(token: string, offset: number): Promise<TelegramUpdate[]> {
    const updates = await this.call(
      token,
      'getUpdates',
      { offset, timeout: 5, limit: 100, allowed_updates: ['message', 'edited_message'] },
      12000,
    );
    const parsed = z.array(TelegramUpdateSchema).safeParse(updates);
    if (!parsed.success) throw new TelegramError('INVALID_UPDATES');
    return parsed.data;
  }
  async execute(
    token: string,
    chatId: string,
    messageId: string,
    action: string,
  ): Promise<ActionResult> {
    const prepared = await this.prepareDeletion(token, chatId, messageId, action);
    return prepared.status === 'ready' ? prepared.dispatch() : prepared;
  }

  /** Verify Telegram permissions before the caller's final application authorization check.
   * The returned dispatch is bound to this chat and message ID and sends at most one request.
   */
  async prepareDeletion(
    token: string,
    chatId: string,
    messageId: string,
    action: string,
  ): Promise<PreparedTelegramDeletion> {
    if (action !== 'delete') return { status: 'failed', code: 'UNSUPPORTED_ACTION' };
    const targetMessageId = Number(messageId);
    if (
      !/^-\d+$/.test(chatId) ||
      !/^\d+$/.test(messageId) ||
      !Number.isSafeInteger(targetMessageId) ||
      targetMessageId <= 0
    )
      return { status: 'failed', code: 'INVALID_TARGET' };
    try {
      await this.verify(token, chatId);
    } catch (error) {
      return {
        status: 'failed',
        code: error instanceof TelegramError ? error.code : 'PERMISSION_CHECK_FAILED',
      };
    }
    let attempt: Promise<ActionResult> | undefined;
    return {
      status: 'ready',
      dispatch: () => {
        attempt ??= this.deleteMessage(token, chatId, targetMessageId);
        return attempt;
      },
    };
  }

  private async deleteMessage(
    token: string,
    chatId: string,
    messageId: number,
  ): Promise<ActionResult> {
    try {
      const result = await this.call(token, 'deleteMessage', {
        chat_id: chatId,
        message_id: messageId,
      });
      return result === true
        ? { status: 'succeeded' }
        : { status: 'unknown', code: 'UNEXPECTED_RESULT' };
    } catch (error) {
      const code = error instanceof TelegramError ? error.code : 'NETWORK_UNKNOWN';
      // Only a definitive rejection rules out a deletion after dispatch.
      return {
        status: ['NETWORK_UNKNOWN', 'RESPONSE_UNKNOWN'].includes(code) ? 'unknown' : 'failed',
        code,
      };
    }
  }
}
export function demoCapabilities(platform: string): string[] {
  return platform === 'facebook' ? ['hide', 'unhide'] : platform === 'telegram' ? ['delete'] : [];
}
export function executeDemo(platform: string, action: string): ActionResult {
  return demoCapabilities(platform).includes(action)
    ? { status: 'succeeded', simulated: true }
    : { status: 'failed', code: 'UNSUPPORTED_ACTION', simulated: true };
}
