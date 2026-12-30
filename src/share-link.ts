import { renderSVG } from "uqr";

import { icons } from "./icons";
import type { Source } from "./source";
import { app, escape } from "./ui";

export const shareButton = ({ link }: Source) =>
  link
    ? `<button class="icon-button" id="share" aria-label="Share">${icons.share}</button>`
    : "";

export function bindShare({ title, link }: Source): void {
  if (!link) return;
  const url = new URL(link.href, location.href).href;
  const native = "share" in navigator;
  app.querySelector("#share")?.addEventListener("click", () => {
    const dialog = document.createElement("dialog");
    dialog.className = "share";
    dialog.setAttribute("closedby", "any");
    dialog.setAttribute("aria-labelledby", "share-title");
    dialog.innerHTML = `
      <form class="row" method="dialog"><h2 class="title" id="share-title">Scan to open</h2><button class="icon-button" aria-label="Close">${icons.close}</button></form>
      <div class="qr" role="img" aria-label="QR code for ${escape(title)}">${renderSVG(url, { border: 2 })}</div>
      ${link.warning ? `<p class="note">${link.warning}</p>` : ""}
      <button class="primary-button" id="send">${native ? "Share link" : "Copy link"}</button>`;
    dialog.addEventListener("close", () => dialog.remove());
    const send = dialog.querySelector("#send") as HTMLButtonElement;
    send.addEventListener("click", async () => {
      if (!native) {
        try {
          await navigator.clipboard.writeText(url);
          send.textContent = "Link copied";
        } catch (error) {
          if (
            !(error instanceof DOMException) ||
            error.name !== "NotAllowedError"
          )
            throw error;
          send.textContent = "Copying is blocked here";
        }
        return;
      }
      try {
        await navigator.share({ title, url });
      } catch (error) {
        // Closing the share menu rejects with AbortError.
        if (!(error instanceof DOMException) || error.name !== "AbortError")
          throw error;
      }
    });
    app.append(dialog);
    dialog.showModal();
  });
}
