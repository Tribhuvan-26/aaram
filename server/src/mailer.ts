import nodemailer from "nodemailer";
import { env } from "./config/env.js";

async function sendWithBrevo(to: string, subject: string, text: string): Promise<void> {
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "Content-Type": "application/json", "api-key": env.BREVO_KEY },
    body: JSON.stringify({
      sender: { name: "Aaram", email: env.MAIL_USER },
      to: [{ email: to }],
      subject,
      textContent: text,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  // Status only: the reply can repeat the address.
  if (!res.ok) throw new Error(`The email service replied with status ${res.status}`);
}

/** Sends one plain-text email, through Brevo if its key is set, else Gmail. Throws if it was not accepted. */
export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  const { MAIL_USER, MAIL_APP_PASSWORD, BREVO_KEY } = env;
  if (MAIL_USER && BREVO_KEY) return sendWithBrevo(to, subject, text);
  if (!MAIL_USER || !MAIL_APP_PASSWORD) {
    throw new Error("Email is not set up: MAIL_USER or MAIL_APP_PASSWORD is missing");
  }
  await nodemailer
    .createTransport({
      service: "gmail",
      auth: { user: MAIL_USER, pass: MAIL_APP_PASSWORD },
    })
    // The nurse is waiting, so give up well before the app does.
    .sendMail({
      from: { name: "Aaram", address: MAIL_USER },
      to: { name: "", address: to },
      subject,
      text,
      signal: AbortSignal.timeout(10_000),
    });
}
