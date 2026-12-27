import { appendFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

export interface SmsSender {
  send(phone: string, text: string): Promise<void>;
}

/** Demonstrations: nobody gets an SMS, because only made-up numbers are accepted there. */
export const noSms: SmsSender = { send: async () => {} };

/** Local development only: writes messages to a file instead of sending them. */
export class FileSmsSender implements SmsSender {
  constructor(private readonly file: string) {}

  async send(phone: string, text: string): Promise<void> {
    await mkdir(path.dirname(this.file), { recursive: true });
    await appendFile(this.file, `${new Date().toISOString()} ${phone} ${text}\n`, 'utf8');
  }
}

/** Tests: keeps messages in memory. */
export class MemorySmsSender implements SmsSender {
  readonly messages: Array<{ phone: string; text: string }> = [];

  async send(phone: string, text: string): Promise<void> {
    this.messages.push({ phone, text });
  }

  lastCode(phone: string): string {
    const text = this.messages.findLast((message) => message.phone === phone)?.text ?? '';
    const code = /\d{6}/.exec(text)?.[0];
    if (!code) throw new Error(`No code was sent to ${phone}`);
    return code;
  }
}
