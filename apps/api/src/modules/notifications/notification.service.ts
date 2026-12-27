import { type Language, type NotificationView, type Page, type TranslationKey, translate } from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { AppError } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { beforeCursor, toPage } from '../../platform/paging';
import { Session } from '../auth/auth.models';
import { orderCode } from '../orders/code';
import { User } from '../users/user.model';
import { Notification, PushToken } from './notification.model';

type MessageKey = Extract<TranslationKey, `sms.${string}`>;
/** Codes are left out on purpose: they are sent directly and never stored. */
export type Template = Exclude<MessageKey, 'sms.otp' | 'sms.orderCode'>;
type Params = Record<string, string | number>;
/** For example "newOrder". Each has a title and a text. */
export type Notice =
  Extract<TranslationKey, `notice.${string}.title`> extends `notice.${infer Name}.title` ? Name : never;

const MAX_ATTEMPTS = 5;
/** While one worker is sending, no other worker may take the same message. */
const LEASE_MS = 2 * 60_000;
const BATCH = 50;

export async function queueSmsToUser(
  deps: Deps,
  userId: string,
  template: Template,
  params: Params,
  session: ClientSession,
): Promise<void> {
  const user = await User.findById(userId).session(session);
  if (!user) return;
  const message = {
    userId,
    language: user.language,
    channel: 'SMS' as const,
    template,
    params,
    nextTryAt: deps.now(),
  };
  await Notification.create([message], { session });
}

export async function queueSmsToPhone(
  deps: Deps,
  phone: string,
  language: Language,
  template: Template,
  session: ClientSession,
): Promise<void> {
  await Notification.create(
    [{ phone, language, channel: 'SMS', template, params: {}, nextTryAt: deps.now() }],
    {
      session,
    },
  );
}

/** The owner, and the staff who work at this branch. */
export async function shopUsers(
  supplierId: unknown,
  locationId: unknown,
  session: ClientSession,
): Promise<string[]> {
  const users = await User.find({
    status: 'ACTIVE',
    roles: {
      $elemMatch: {
        supplierId,
        $or: [{ role: 'supplier_owner' }, { role: 'supplier_staff', locationIds: locationId }],
      },
    },
  }).session(session);
  return users.map((user) => user.id);
}

interface NoticeOptions {
  params: Params;
  /** Where the app goes, for example "order/<id>". */
  link?: string;
  /** Costs money, so only for what people must know at once (business logic, section 14). */
  sms?: boolean;
  codeFor?: string;
  onceKey?: string;
}

/** Shows a message in the app and sends it to the phone. */
export async function notify(
  deps: Deps,
  session: ClientSession,
  userIds: readonly unknown[],
  notice: Notice,
  { params, link, sms = false, codeFor, onceKey }: NoticeOptions,
): Promise<void> {
  const users = await User.find({ _id: { $in: userIds }, status: 'ACTIVE' }).session(session);
  const now = deps.now();
  const messages = users.flatMap((user) => {
    const base = {
      userId: user._id,
      language: user.language,
      template: `notice.${notice}`,
      params,
      nextTryAt: now,
      createdAt: now,
      ...(link ? { link } : {}),
      ...(codeFor ? { codeFor } : {}),
      ...(onceKey ? { onceKey } : {}),
    };
    return [
      { ...base, channel: 'APP' as const, status: 'SENT' as const },
      { ...base, channel: 'PUSH' as const },
      ...(sms ? [{ ...base, channel: 'SMS' as const }] : []),
    ];
  });
  if (messages.length > 0) await Notification.insertMany(messages, { session });
}

/** For reminders of a job, which must not be sent again when the job runs again. */
export const wasNotified = async (onceKey: string, session: ClientSession): Promise<boolean> =>
  Boolean(await Notification.exists({ onceKey }).session(session));

type StoredMessage = InstanceType<typeof Notification>;

function render(deps: Deps, message: StoredMessage): { title: string; text: string } {
  const { template, language, codeFor } = message;
  const params = {
    ...(message.params as Params),
    ...(codeFor ? { code: orderCode(deps, codeFor) } : {}),
  };
  if (!template.startsWith('notice.')) {
    return { title: '', text: translate(language, template as Template, params) };
  }
  return {
    title: translate(language, `${template}.title` as TranslationKey, params),
    text: translate(language, `${template}.text` as TranslationKey, params),
  };
}

async function sendPush(deps: Deps, message: StoredMessage): Promise<void> {
  const tokens = await PushToken.find({ userId: message.userId });
  if (tokens.length === 0) return;
  const active = await Session.find({
    _id: { $in: tokens.map((token) => token.sessionId) },
    revokedAt: null,
    expiresAt: { $gt: deps.now() },
  });
  const { title, text } = render(deps, message);
  for (const { _id, token, sessionId } of tokens) {
    const signedIn = active.some((session) => session._id.equals(sessionId));
    const link = message.link ? { link: message.link } : {};
    const accepted = signedIn && (await deps.push.send(token, { title, text, ...link }));
    if (!accepted) await PushToken.deleteOne({ _id });
  }
}

/** Job: sends waiting messages. A failed one is tried again after 2, 4, 8 and 16 minutes. */
export async function sendDueMessages(deps: Deps): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 };
  for (let i = 0; i < BATCH; i++) {
    const now = deps.now();
    const message = await Notification.findOneAndUpdate(
      { status: 'PENDING', nextTryAt: { $lte: now } },
      { $inc: { attempts: 1 }, $set: { nextTryAt: new Date(now.getTime() + LEASE_MS) } },
      { sort: { nextTryAt: 1 }, returnDocument: 'after' },
    );
    if (!message) break;
    try {
      if (message.channel === 'PUSH') await sendPush(deps, message);
      else {
        const phone = message.phone ?? (await User.findById(message.userId))?.phone;
        // An account deleted in the meantime has no number any more.
        if (phone?.startsWith('+')) await deps.sms.send(phone, render(deps, message).text);
      }
      await Notification.updateOne({ _id: message._id }, { $set: { status: 'SENT' } });
      result.sent += 1;
    } catch {
      const giveUp = message.attempts >= MAX_ATTEMPTS;
      const nextTryAt = new Date(now.getTime() + 2 ** message.attempts * 60_000);
      await Notification.updateOne(
        { _id: message._id },
        { $set: giveUp ? { status: 'FAILED' } : { nextTryAt } },
      );
      result.failed += 1;
    }
  }
  return result;
}

export async function setPushToken(
  actor: Actor,
  { token, platform }: { token: string; platform: 'ANDROID' | 'IOS' },
): Promise<void> {
  // A phone belongs to whoever signed in last, so the previous person gets no more messages there.
  await PushToken.updateOne(
    { token },
    { $set: { userId: actor.userId, sessionId: actor.sessionId, platform } },
    { upsert: true },
  );
}

const mine = (actor: Actor) => ({ userId: actor.userId, channel: 'APP' as const });

/** In the language the person uses now, not the one from the day it was written. */
export async function listNotifications(
  deps: Deps,
  actor: Actor,
  { cursor, limit }: { cursor?: string; limit: number },
): Promise<Page<NotificationView>> {
  const messages = await Notification.find({ ...mine(actor), ...beforeCursor(cursor) })
    .sort({ _id: -1 })
    .limit(limit + 1);
  return toPage(messages, limit, (message) => {
    message.language = actor.user.language;
    return {
      id: message.id as string,
      ...render(deps, message),
      read: Boolean(message.readAt),
      at: message.createdAt.toISOString(),
      ...(message.link ? { link: message.link } : {}),
    };
  });
}

export async function readNotification(deps: Deps, actor: Actor, id: string): Promise<void> {
  const found = await Notification.exists({ _id: id, ...mine(actor) });
  if (!found) throw new AppError('NOT_FOUND');
  await Notification.updateOne({ _id: id, readAt: null }, { $set: { readAt: deps.now() } });
}

export async function readAllNotifications(deps: Deps, actor: Actor): Promise<void> {
  await Notification.updateMany({ ...mine(actor), readAt: null }, { $set: { readAt: deps.now() } });
}
