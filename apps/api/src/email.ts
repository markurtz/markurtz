// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * Sending mail, behind one interface (N-147): Resend in production, the console everywhere else,
 * and memory in tests.
 *
 * @module
 */

import type { Config } from "./config.ts";

/** One message. */
export interface Mail {
  readonly to: string;
  readonly from: string;
  readonly replyTo: string;
  readonly subject: string;
  readonly text: string;
}

/** What every mail driver offers. */
export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** Prints mail instead of sending it. */
export const consoleMailer = (log: (line: string) => void = console.log): Mailer => ({
  async send(mail) {
    log(
      `[mail] to=${mail.to} reply-to=${mail.replyTo} subject=${JSON.stringify(mail.subject)}\n${mail.text}`,
    );
  },
});

/** Keeps mail in a list, for tests. */
export const memoryMailer = (): Mailer & { readonly sent: Mail[] } => {
  const sent: Mail[] = [];
  return {
    sent,
    async send(mail) {
      sent.push(mail);
    },
  };
};

/** Sends through Resend's HTTP API. */
export const resendMailer = (apiKey: string, doFetch: typeof fetch = fetch): Mailer => ({
  async send(mail) {
    const res = await doFetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: mail.from,
        to: [mail.to],
        reply_to: mail.replyTo,
        subject: mail.subject,
        text: mail.text,
      }),
    });
    if (!res.ok) throw new Error(`Resend refused the message: ${res.status}`);
  },
});

/** The driver the settings name. */
export const mailerFor = (config: Config): Mailer =>
  config.EMAIL_DRIVER === "resend" && config.RESEND_API_KEY
    ? resendMailer(config.RESEND_API_KEY)
    : consoleMailer();
