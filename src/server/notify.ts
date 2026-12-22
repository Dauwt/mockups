/** Desktop notifications. Best effort: a missing notifier is never an error. */
import { spawn } from "node:child_process";

export function openInBrowser(url: string) {
  // Without a shell, so nothing in the address can be read as a command.
  const [command, ...before] = process.platform === "darwin" ? ["open"] : process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler"] : ["xdg-open"];
  const child = spawn(command!, [...before, url], { detached: true, stdio: "ignore" });
  child.on("error", () => undefined);
  child.unref();
}

export function notify(title: string, body: string, url: string) {
  if (process.platform === "darwin") {
    const script = "on run argv\ndisplay notification (item 2 of argv) with title (item 1 of argv)\nend run";
    spawn("osascript", ["-e", script, title, body], { stdio: "ignore" }).on("error", () => undefined);
    return;
  }
  if (process.platform !== "linux") return; // On Windows, open pages of the app say it.
  // With an action, notify-send stays until the notification is clicked or closed.
  const child = spawn("notify-send", ["--app-name=mockups", "--action=default=Open", "--", title, body], { stdio: ["ignore", "pipe", "ignore"], timeout: 30 * 60_000 });
  child.on("error", () => undefined);
  child.stdout.on("data", (data: Buffer) => {
    if (data.toString().trim() === "default") openInBrowser(url);
  });
}
