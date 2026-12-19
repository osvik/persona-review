import http from "node:http";
import type { AddressInfo } from "node:net";

export interface FixtureServer {
  baseUrl: string;
  port: number;
  close(): Promise<void>;
}

function page(title: string, body: string, lang = "en"): string {
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  body { margin: 0; font-family: sans-serif; }
  .tall { height: 3200px; }
</style>
</head>
<body>
${body}
</body>
</html>`;
}

function homePage(port: number): string {
  return page(
    "Fixture Home",
    `
<h1>Fixture Home</h1>
<button id="cookie-btn" onclick="document.getElementById('cookie-state').textContent='accepted'">Accept cookies</button>
<p id="cookie-state">banner visible</p>
<button id="outside-btn" onclick="document.getElementById('outside-state').textContent='clicked outside'">Outside default button</button>
<p id="outside-state">idle</p>
<p id="js-target">not run</p>
<a href="#section-two">Jump to section two</a>
<a href="javascript:document.getElementById('js-target').textContent='js-ran';void(0)">Run script link</a>
<a href="/other">Other page</a>
<a href="/?query=1">Query page</a>
<a href="http://localhost:${port}/other">Other host</a>
<a href="/other" target="_blank">New tab page</a>
<form action="/thanks" method="get">
  <label for="name">Your name</label>
  <input id="name" name="name" type="text" oninput="document.getElementById('echo').textContent=this.value">
  <p id="echo">empty</p>
  <label for="email">Email</label>
  <input id="email" name="email" type="email">
  <label for="message">Message</label>
  <textarea id="message" name="message"></textarea>
  <button type="submit">Send form</button>
</form>
<div class="tall"></div>
<h2 id="section-two">Section two</h2>
<p>Bottom content</p>
`
  );
}

const DEVICE_PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Device probe</title>
</head>
<body>
<h1>Device probe</h1>
<p id="ua"></p>
<script>
  document.title = [
    window.innerWidth,
    window.innerHeight,
    window.devicePixelRatio,
    navigator.maxTouchPoints || 0,
    /Mobi|iPhone|Android/.test(navigator.userAgent) ? "mobile-ua" : "desktop-ua",
    window.matchMedia("(pointer: coarse)").matches ? "coarse" : "fine"
  ].join("|");
  document.getElementById("ua").textContent = navigator.userAgent;
</script>
</body>
</html>`;

const CONSOLE_ERROR_PAGE = page(
  "Console Errors",
  `
<h1>Console Errors</h1>
<img src="/missing.png" alt="Missing image">
<img src="/server-error.png" alt="Server error image">
<script>console.error("boom-from-fixture");</script>
`
);

const THANKS_PAGE = page(
  "Thank You",
  `
<h1>Thank you for submitting</h1>
<p>We received your message.</p>
`
);

const OTHER_PAGE = page(
  "Other Page",
  `
<h1>This is the other page</h1>
<p>You navigated away.</p>
`
);

export async function startFixtureServer(): Promise<FixtureServer> {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const sendHtml = (html: string, status = 200) => {
      res.writeHead(status, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
    };

    switch (url.pathname) {
      case "/":
        sendHtml(homePage(port));
        return;
      case "/thanks":
        sendHtml(THANKS_PAGE);
        return;
      case "/other":
        sendHtml(OTHER_PAGE);
        return;
      case "/device":
        sendHtml(DEVICE_PAGE);
        return;
      case "/console-error":
        sendHtml(CONSOLE_ERROR_PAGE);
        return;
      case "/favicon.ico":
        res.writeHead(204);
        res.end();
        return;
      case "/missing.png":
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("not found");
        return;
      case "/server-error.png":
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("server error");
        return;
      default:
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("not found");
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
    server.listen(0, "127.0.0.1");
  });
  const address = server.address() as AddressInfo;
  const port = address.port;

  return {
    baseUrl: `http://127.0.0.1:${port}`,
    port,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
