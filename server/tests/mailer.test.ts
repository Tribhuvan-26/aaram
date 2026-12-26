import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("sends through Brevo when its key is set, and reports a refusal", async () => {
  vi.stubEnv("MAIL_USER", "home@example.com");
  vi.stubEnv("BREVO_KEY", "test-key");
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response("{}", { status: 201 }))
    .mockResolvedValueOnce(new Response("{}", { status: 401 }));
  vi.stubGlobal("fetch", fetchMock);
  vi.resetModules();
  const { sendMail } = await import("../src/mailer.js");

  await sendMail("son@example.com", "Hello", "Text");
  const [url, options] = fetchMock.mock.calls[0]!;
  expect(url).toBe("https://api.brevo.com/v3/smtp/email");
  expect(options.headers["api-key"]).toBe("test-key");
  expect(JSON.parse(options.body)).toEqual({
    sender: { name: "Aaram", email: "home@example.com" },
    to: [{ email: "son@example.com" }],
    subject: "Hello",
    textContent: "Text",
  });
  await expect(sendMail("son@example.com", "Hello", "Text")).rejects.toThrow("401");
});
