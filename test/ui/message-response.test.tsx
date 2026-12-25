import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { MessageResponse } from "@/components/message-response";

test("response applies changed text direction when the answer text stays the same", () => {
  const { rerender } = render(<MessageResponse dir="ltr">Same answer</MessageResponse>);

  rerender(<MessageResponse dir="rtl">Same answer</MessageResponse>);

  expect(screen.getByText("Same answer").closest("[dir]")?.getAttribute("dir")).toBe("rtl");
});

test("answer links open in a new tab so the conversation stays in this one", () => {
  render(<MessageResponse>[GitHub](https://github.com/x)</MessageResponse>);

  const link = screen.getByRole("link", { name: "GitHub" });

  expect(link.getAttribute("target")).toBe("_blank");
  expect(link.getAttribute("rel")).toContain("noopener");
});

test.each([
  ["Markdown", "Chart: ![team size](https://tracker.example/pixel.png)"],
  ["HTML", 'Chart: <img src="https://tracker.example/pixel.png" alt="team size">'],
])("an image in %s shows its description and loads nothing", (_format, answer) => {
  const { container } = render(<MessageResponse>{answer}</MessageResponse>);

  expect(screen.getByText("team size")).toBeTruthy();
  expect(container.innerHTML).not.toContain("tracker.example");
});

test("a link still streaming is plain text, not a link to the placeholder", () => {
  render(<MessageResponse mode="streaming">See [GitHub](https://gi</MessageResponse>);

  expect(screen.getByText("GitHub")).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
});
