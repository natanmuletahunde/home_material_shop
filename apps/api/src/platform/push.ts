export interface PushMessage {
  title: string;
  text: string;
  link?: string;
}
export interface PushSender {
  /** False when this phone no longer accepts messages, so its token can be removed. */
  send(token: string, message: PushMessage): Promise<boolean>;
}

/** Without a push provider, people still get SMS and see the message in the app. */
export const noPush: PushSender = { send: async () => true };

/** Tests: keeps messages in memory. */
export class MemoryPushSender implements PushSender {
  readonly messages: Array<PushMessage & { token: string }> = [];

  async send(token: string, message: PushMessage): Promise<boolean> {
    if (token.startsWith('gone')) return false;
    this.messages.push({ token, ...message });
    return true;
  }
}

/** Expo passes messages on to Firebase (Android) and Apple. */
export class ExpoPushSender implements PushSender {
  constructor(private readonly request: typeof fetch = fetch) {}

  async send(to: string, { title, text, link }: PushMessage): Promise<boolean> {
    const response = await this.request('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ to, title, body: text, sound: 'default', ...(link ? { data: { link } } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Push service answered ${response.status}`);
    const { data } = (await response.json()) as {
      data?: { status: string; details?: { error?: string } };
    };
    if (data?.status === 'ok') return true;
    if (data?.details?.error === 'DeviceNotRegistered') return false;
    throw new Error('Push service refused the message');
  }
}
