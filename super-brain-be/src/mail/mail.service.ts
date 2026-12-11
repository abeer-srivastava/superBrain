import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** How email leaves the server: real SMTP, the dev log (console/outbox), or not at all. */
export type MailMode = 'smtp' | 'log' | 'off';

/**
 * Outgoing email. Real delivery needs SMTP_URL (any provider: Resend, SES,
 * Postmark, Mailgun, SendGrid, Gmail…). Without it, development logs each
 * email (and optionally writes it to MAIL_OUTBOX_DIR) so links can be
 * followed locally; production reports email as unavailable.
 */
@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger(MailService.name);
  private transport?: Transporter;

  onModuleInit() {
    const { SMTP_URL, NODE_ENV } = env();
    if (SMTP_URL) this.transport = createTransport(SMTP_URL);
    else if (NODE_ENV === 'production') this.logger.warn('SMTP_URL is not set: email verification and password reset are unavailable');
  }

  get mode(): MailMode {
    if (env().SMTP_URL) return 'smtp';
    return env().NODE_ENV === 'production' ? 'off' : 'log';
  }

  get available() {
    return this.mode !== 'off';
  }

  /** Send, or in development log. Throws on delivery failure; callers decide whether that matters. */
  async send(mail: Mail): Promise<void> {
    if (this.transport) {
      await this.transport.sendMail({ from: env().MAIL_FROM, ...mail });
      return;
    }
    if (this.mode === 'off') throw new Error('Email is not configured');
    this.logger.log(`[dev mail] To: ${mail.to} | ${mail.subject}\n${mail.text}`);
    const dir = env().MAIL_OUTBOX_DIR;
    if (dir) {
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, `${Date.now()}-${randomUUID()}.json`), JSON.stringify({ ...mail, sentAt: new Date().toISOString() }, null, 2));
    }
  }
}
