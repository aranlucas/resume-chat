// Read only rendered turns. In particular, an answer's Markdown source can contain
// hidden image URLs that the chat deliberately replaces with their descriptions.
export function downloadChat(transcript: HTMLElement) {
  const sections = ["# Resume Chat"];

  for (const turn of transcript.querySelectorAll<HTMLElement>(":scope > [data-chat-part]")) {
    const label = turn.dataset.chatPart;
    // Keep typed line breaks, even though the question heading collapses whitespace.
    const text = (label === "Question" ? turn.textContent : turn.innerText).trim();

    if (label && text) {
      // Keep literal Markdown and HTML from turning into embeds in a Markdown reader.
      const literal = text.replaceAll(/[\\`*_[<#~]/g, String.raw`\$&`);
      sections.push(`## ${label}\n\n${literal}`);
    }
  }

  const file = new Blob([sections.join("\n\n"), "\n"], { type: "text/markdown;charset=utf-8" });
  const link = document.createElement("a");
  link.download = "resume-chat.md";
  link.href = URL.createObjectURL(file);
  link.click();
  // Allow the browser to start reading the file before releasing it.
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
