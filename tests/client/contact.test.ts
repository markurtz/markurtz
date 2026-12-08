// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// Written by an AI agent (Claude), reviewed by a person before merge.
import { http, HttpResponse } from "msw";
import { describe, expect, test } from "vitest";
import { initContact, problems } from "../../src/scripts/contact";
import { server } from "../setup";

describe("contact form checks", () => {
  test("names each problem in words", () => {
    expect(problems({ name: " ", email: "nope", message: "short" })).toEqual({
      name: "Enter your name.",
      email: "Enter a full email address, like name@example.com.",
      message: "Write a little more, at least 10 characters.",
    });
    expect(
      problems({ name: "Ada", email: "ada@example.com", message: "Hello there, Mark." }),
    ).toEqual({ name: "", email: "", message: "" });
  });
});

const page = (): HTMLFormElement => {
  document.body.innerHTML = `<dialog id="contact"><form data-contact action="https://api.example.test/contact" method="post">
    <input id="c-name" name="name"><p id="c-name-err" hidden></p>
    <input id="c-email" name="email"><p id="c-email-err" hidden></p>
    <textarea id="c-msg" name="message"></textarea><p id="c-msg-err" hidden></p>
    <button type="submit">Send</button><p data-form-status></p></form></dialog>`;
  initContact();
  const form = document.querySelector<HTMLFormElement>("form");
  if (!form) throw new Error("no form");
  return form;
};
const fill = (): void => {
  (document.querySelector("#c-name") as HTMLInputElement).value = "Ada";
  (document.querySelector("#c-email") as HTMLInputElement).value = "ada@example.com";
  (document.querySelector("#c-msg") as HTMLTextAreaElement).value = "Hello there, Mark.";
};

describe("sending", () => {
  test("a bad field stops the send and says why", () => {
    const form = page();
    form.requestSubmit();
    expect(document.querySelector("#c-name-err")?.textContent).toBe("Enter your name.");
    expect(document.querySelector("#c-name")?.getAttribute("aria-invalid")).toBe("true");
  });

  test("a good message is posted to the API and the form says thanks", async () => {
    let got = "";
    server.use(
      http.post("https://api.example.test/contact", async ({ request }) => {
        got = String((await request.formData()).get("email"));
        return HttpResponse.json({ ok: true });
      }),
    );
    const form = page();
    fill();
    form.requestSubmit();
    await expect
      .poll(() => document.querySelector("[data-form-status]")?.textContent)
      .toMatch(/on its way/);
    expect(got).toBe("ada@example.com");
  });

  test("an API refusal is shown in words", async () => {
    server.use(
      http.post("https://api.example.test/contact", () =>
        HttpResponse.json(
          { ok: false, error: "That email address doesn't look right." },
          { status: 400 },
        ),
      ),
    );
    const form = page();
    fill();
    form.requestSubmit();
    await expect
      .poll(() => document.querySelector("[data-form-status]")?.textContent)
      .toMatch(/doesn't look right/);
  });
});
