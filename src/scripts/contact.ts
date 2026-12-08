// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

/**
 * The contact form: every "Get in touch" opens it in a modal on the current page, checks each field
 * in words below it, and sends it to the API (N-148). Without JavaScript the form posts to the API
 * directly and the API answers with a short page that links back.
 *
 * @module
 */

import { $, closest } from "./dom";

/** The turnstile script, loaded the first time the form opens. */
const TURNSTILE = "https://challenges.cloudflare.com/turnstile/v0/api.js";

/** The problem with each field, or an empty string. */
export const problems = (values: {
  name: string;
  email: string;
  message: string;
}): { name: string; email: string; message: string } => ({
  name: values.name.trim() ? "" : "Enter your name.",
  email: /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(values.email.trim())
    ? ""
    : "Enter a full email address, like name@example.com.",
  message: values.message.trim().length >= 10 ? "" : "Write a little more, at least 10 characters.",
});

/** Shows or clears one field's error message. Returns true when the field is valid. */
const check = (field: HTMLElement, message: string): boolean => {
  const err = document.getElementById(`${field.id}-err`);
  const bad = Boolean(message);
  field.setAttribute("aria-invalid", String(bad));
  if (err) {
    err.hidden = !bad;
    err.textContent = message;
    if (bad) field.setAttribute("aria-describedby", err.id);
    else field.removeAttribute("aria-describedby");
  }
  return !bad;
};

/** Posts the form to the API and throws with its message when it refuses. */
const send = async (form: HTMLFormElement): Promise<void> => {
  const res = await fetch(form.action, {
    method: "POST",
    body: new FormData(form),
    headers: { Accept: "application/json" },
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? "Something went wrong.");
};

/** Wires the contact dialog and its form. */
export const initContact = (): void => {
  const dlg = $<HTMLDialogElement>("#contact");
  const form = $<HTMLFormElement>("[data-contact]");
  if (!dlg || !form) return;
  let turnstile = false;
  const open = (): void => {
    $("#menu")?.hidePopover?.();
    if (!dlg.open) dlg.showModal();
    $("#c-name", dlg)?.focus();
    if (!turnstile && $(".cf-turnstile", form)) {
      turnstile = true;
      const s = document.createElement("script");
      s.src = TURNSTILE;
      s.async = true;
      document.head.append(s);
    }
  };
  document.addEventListener("click", (e) => {
    if (closest(e, "[data-contact-open]") || closest<HTMLAnchorElement>(e, 'a[href="#contact"]')) {
      e.preventDefault();
      open();
    }
    if (closest(e, "[data-contact-close]") || e.target === dlg) dlg.close();
  });
  const status = $("[data-form-status]", form);
  const say = (text: string): void => {
    if (status) status.textContent = text;
  };
  // The API sends a plain form post back here with how it went.
  if (location.hash === "#contact") open();
  if (location.hash === "#contact-sent" || location.hash === "#contact-error") {
    open();
    say(
      location.hash === "#contact-sent"
        ? "Thanks, it's on its way. I'll write back soon."
        : "That didn't go through. Check the form and try again.",
    );
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $<HTMLInputElement>("#c-name", form);
    const email = $<HTMLInputElement>("#c-email", form);
    const msg = $<HTMLTextAreaElement>("#c-msg", form);
    if (!name || !email || !msg) return;
    const p = problems({ name: name.value, email: email.value, message: msg.value });
    const ok = [check(name, p.name), check(email, p.email), check(msg, p.message)].every(Boolean);
    if (!ok) {
      $("[aria-invalid='true']", form)?.focus();
      say("");
      return;
    }
    if (!form.action || form.getAttribute("action") === null) {
      say("The form isn't connected yet. Write to me on LinkedIn for now.");
      return;
    }
    const button = $<HTMLButtonElement>("button[type=submit]", form);
    if (button) button.disabled = true;
    say("Sending…");
    void send(form)
      .then(
        () => {
          say("Thanks, it's on its way. I'll write back soon.");
          form.reset();
          return undefined;
        },
        (err: unknown) =>
          say(
            `${err instanceof Error ? err.message : "Something went wrong."} Try again, or write to me on LinkedIn.`,
          ),
      )
      .finally(() => {
        if (button) button.disabled = false;
      });
  });
};
