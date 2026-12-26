import { expect, it } from "vitest";
import { webAddress } from "./webAddress";

it("accepts web pages and mails, and shows them for what they are", () => {
  expect(webAddress("HTTPS://Example.com/a b")).toBe("https://example.com/a%20b");
  expect(webAddress("mailto:hello@example.com")).toBe("mailto:hello@example.com");
  expect(webAddress("https://ex\u0430mple.com")).toBe("https://xn--exmple-4nf.com/");
});

it.each(["javascript:alert(1)", "file:///C:/a.exe", "ms-settings:about", "\\\\server\\share", "C:\\a.exe", "other.md", "#top", ""])(
  "refuses %s",
  (address) => expect(webAddress(address)).toBeNull(),
);
