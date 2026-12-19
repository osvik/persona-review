import assert from "node:assert/strict";
import {
  after,
  before,
  describe,
  it,
  type TestContext,
} from "node:test";
import {
  browserIntegrationSkip,
  openBrowserSession,
  refFor,
} from "./browser-helpers.js";
import { startFixtureServer, type FixtureServer } from "./fixture-server.js";

const skip = browserIntegrationSkip();

describe("browser safety integration", { skip }, () => {
  let server: FixtureServer;

  before(async () => {
    server = await startFixtureServer();
  });

  after(async () => {
    await server?.close();
  });

  describe("4.2 observation and device behavior", () => {
    it("opens and observes URL, title, lang, ARIA snapshot, screenshot, scroll metrics, and clean console", async (t) => {
      const session = await openBrowserSession(t, `${server.baseUrl}/`);
      const obs = await session.observe();

      assert.equal(obs.url, `${server.baseUrl}/`);
      assert.equal(obs.title, "Fixture Home");
      assert.equal(obs.htmlLang, "en");
      assert.ok(obs.ariaSnapshot.includes('heading "Fixture Home"'));
      assert.ok(obs.ariaSnapshot.includes('button "Accept cookies"'));
      assert.ok(/\[ref=e\d+\]/.test(obs.ariaSnapshot));
      assert.equal(obs.screenshotMediaType, "image/jpeg");
      assert.ok(obs.screenshotBase64.length > 0);
      const bytes = Buffer.from(obs.screenshotBase64, "base64");
      assert.equal(bytes.byteLength, obs.screenshotBytes);
      assert.equal(bytes[0], 0xff);
      assert.equal(bytes[1], 0xd8);
      assert.equal(obs.scrollY, 0);
      assert.ok(obs.documentHeight > 3000);
      assert.deepEqual(obs.consoleErrors, []);
      assert.deepEqual(obs.failedRequests, []);
    });

    it("captures console errors and failed requests", async (t) => {
      const session = await openBrowserSession(
        t,
        `${server.baseUrl}/console-error`
      );
      const obs = await session.observe();

      assert.equal(obs.title, "Console Errors");
      assert.ok(obs.consoleErrors.includes("boom-from-fixture"));
      assert.ok(obs.consoleErrors.length >= 1);
      assert.ok(
        obs.failedRequests.some(
          (r) => r.url.endsWith("/missing.png") && r.status === 404
        )
      );
      assert.ok(
        obs.failedRequests.some(
          (r) => r.url.endsWith("/server-error.png") && r.status === 500
        )
      );
    });

    it("applies mobile and desktop device profiles", async (t) => {
      const mobile = await openBrowserSession(
        t,
        `${server.baseUrl}/device`,
        { device: "mobile" }
      );
      assert.equal(mobile.profile.device, "mobile");
      assert.deepEqual(mobile.profile.viewport, { width: 390, height: 844 });
      assert.equal(mobile.profile.deviceScaleFactor, 3);
      assert.equal(mobile.profile.isMobile, true);
      assert.equal(mobile.profile.hasTouch, true);
      assert.ok(mobile.profile.userAgent.includes("iPhone"));
      const mobileObs = await mobile.observe();
      const mobileParts = mobileObs.title.split("|");
      assert.deepEqual(mobileParts.slice(0, 3), ["390", "844", "3"]);
      assert.ok(Number(mobileParts[3]) > 0, "expected touch points on mobile");
      assert.equal(mobileParts[4], "mobile-ua");
      assert.equal(mobileParts[5], "coarse");
      assert.ok(mobileObs.ariaSnapshot.includes("iPhone"));

      const desktop = await openBrowserSession(
        t,
        `${server.baseUrl}/device`,
        { device: "desktop" }
      );
      assert.equal(desktop.profile.device, "desktop");
      assert.deepEqual(desktop.profile.viewport, { width: 1280, height: 800 });
      assert.equal(desktop.profile.deviceScaleFactor, 1);
      assert.equal(desktop.profile.isMobile, false);
      assert.equal(desktop.profile.hasTouch, false);
      assert.ok(desktop.profile.userAgent.includes("Chrome"));
      const desktopObs = await desktop.observe();
      const desktopParts = desktopObs.title.split("|");
      assert.deepEqual(desktopParts.slice(0, 3), ["1280", "800", "1"]);
      assert.equal(desktopParts[3], "0");
      assert.equal(desktopParts[4], "desktop-ua");
      assert.equal(desktopParts[5], "fine");
    });
  });

  describe("4.3 page actions", () => {
    it("type fills fields and returns errors for invalid refs", async (t) => {
      const session = await openBrowserSession(t, `${server.baseUrl}/`);
      const initial = await session.observe();
      const nameRef = refFor(initial.ariaSnapshot, "textbox", "Your name");

      assert.deepEqual(await session.type(nameRef, "Ada Lovelace"), {
        ok: true,
      });
      const typed = await session.observe();
      assert.ok(typed.ariaSnapshot.includes("Ada Lovelace"));

      const emailRef = refFor(typed.ariaSnapshot, "textbox", "Email");
      assert.deepEqual(await session.type(emailRef, "ada@example.org"), {
        ok: true,
      });
      const messageRef = refFor(typed.ariaSnapshot, "textbox", "Message");
      assert.deepEqual(await session.type(messageRef, "Hello there"), {
        ok: true,
      });
      const filled = await session.observe();
      assert.ok(filled.ariaSnapshot.includes("ada@example.org"));
      assert.ok(filled.ariaSnapshot.includes("Hello there"));

      const invalid = await session.type("e9999", "nope");
      assert.equal(invalid.ok, false);
      assert.ok(!invalid.ok && invalid.reason.length > 0);
    });

    it("scrolls through all directions and amounts including top and bottom", async (t) => {
      const session = await openBrowserSession(t, `${server.baseUrl}/`, {
        device: "desktop",
      });
      const initial = await session.observe();
      assert.equal(initial.scrollY, 0);
      const documentHeight = initial.documentHeight;

      assert.deepEqual(await session.scroll("down", "viewport"), { ok: true });
      const afterViewport = await session.observe();
      assert.ok(afterViewport.scrollY > 0);
      assert.ok(afterViewport.scrollY < 800);

      assert.deepEqual(await session.scroll("down", "page"), { ok: true });
      const afterPage = await session.observe();
      assert.ok(afterPage.scrollY > afterViewport.scrollY);

      assert.deepEqual(await session.scroll("down", "to_bottom"), { ok: true });
      const atBottom = await session.observe();
      const maxScroll = documentHeight - 800;
      assert.ok(
        atBottom.scrollY >= maxScroll - 5,
        `expected scrollY ${atBottom.scrollY} near max ${maxScroll}`
      );

      assert.deepEqual(await session.scroll("up", "viewport"), { ok: true });
      const afterUpViewport = await session.observe();
      assert.ok(afterUpViewport.scrollY < atBottom.scrollY);

      assert.deepEqual(await session.scroll("up", "page"), { ok: true });
      const afterUpPage = await session.observe();
      assert.ok(afterUpPage.scrollY < afterUpViewport.scrollY);

      assert.deepEqual(await session.scroll("up", "to_top"), { ok: true });
      const atTop = await session.observe();
      assert.equal(atTop.scrollY, 0);
    });

    it("clicks normal controls and plain buttons outside forms", async (t) => {
      const session = await openBrowserSession(t, `${server.baseUrl}/`);
      const initial = await session.observe();

      const cookieRef = refFor(
        initial.ariaSnapshot,
        "button",
        "Accept cookies"
      );
      assert.deepEqual(await session.click(cookieRef), {
        ok: true,
        submitted: false,
      });
      const afterCookie = await session.observe();
      assert.ok(afterCookie.ariaSnapshot.includes("accepted"));

      const outsideRef = refFor(
        afterCookie.ariaSnapshot,
        "button",
        "Outside default button"
      );
      assert.deepEqual(await session.click(outsideRef), {
        ok: true,
        submitted: false,
      });
      const afterOutside = await session.observe();
      assert.ok(afterOutside.ariaSnapshot.includes("clicked outside"));
    });

    it("refuses form-submit clicks when submission is disabled", async (t) => {
      const session = await openBrowserSession(t, `${server.baseUrl}/`);
      const initial = await session.observe();
      const submitRef = refFor(initial.ariaSnapshot, "button", "Send form");

      const result = await session.click(submitRef);
      assert.equal(result.ok, false);
      assert.ok(
        !result.ok && result.reason.includes("this is a form-submit button")
      );
      assert.ok(
        !result.ok && result.reason.includes("Form submission is not allowed")
      );
      const obs = await session.observe();
      assert.equal(obs.url, `${server.baseUrl}/`);
      assert.ok(!obs.ariaSnapshot.includes("Thank you for submitting"));
    });
  });

  describe("4.4 opt-in submission", () => {
    it("allows form submission with allowSubmit true and observes the result page", async (t) => {
      const session = await openBrowserSession(t, `${server.baseUrl}/`, {
        allowSubmit: true,
      });
      const initial = await session.observe();
      const nameRef = refFor(initial.ariaSnapshot, "textbox", "Your name");
      assert.deepEqual(await session.type(nameRef, "Test User"), { ok: true });
      const filled = await session.observe();
      const submitRef = refFor(filled.ariaSnapshot, "button", "Send form");

      assert.deepEqual(await session.click(submitRef), {
        ok: true,
        submitted: true,
      });
      const afterSubmit = await session.observe();
      assert.ok(
        afterSubmit.url.startsWith(`${server.baseUrl}/thanks?name=Test+User`),
        afterSubmit.url
      );
      assert.equal(afterSubmit.title, "Thank You");
      assert.ok(
        afterSubmit.ariaSnapshot.includes("Thank you for submitting")
      );
    });

    it("allows submit navigation even when cross-page navigation is disabled", async (t) => {
      const session = await openBrowserSession(t, `${server.baseUrl}/`, {
        allowSubmit: true,
        allowCrossPageNavigation: false,
      });
      const initial = await session.observe();
      assert.equal(initial.url, `${server.baseUrl}/`);
      const submitRef = refFor(initial.ariaSnapshot, "button", "Send form");

      assert.deepEqual(await session.click(submitRef), {
        ok: true,
        submitted: true,
      });
      const afterSubmit = await session.observe();
      assert.ok(afterSubmit.url.startsWith(`${server.baseUrl}/thanks`));
      assert.equal(afterSubmit.title, "Thank You");
      assert.ok(
        afterSubmit.ariaSnapshot.includes("Thank you for submitting")
      );
    });
  });

  describe("4.5 cross-page navigation controls", () => {
    it("blocks cross-page links by default with an explanation and no navigation", async (t) => {
      const session = await openBrowserSession(t, `${server.baseUrl}/`);
      const links: Array<{ name: string; expectedUrl: string }> = [
        { name: "Other page", expectedUrl: `${server.baseUrl}/other` },
        {
          name: "Other host",
          expectedUrl: `http://localhost:${server.port}/other`,
        },
        {
          name: "Query page",
          expectedUrl: `${server.baseUrl}/?query=1`,
        },
        { name: "New tab page", expectedUrl: `${server.baseUrl}/other` },
      ];

      for (const link of links) {
        const obs = await session.observe();
        const ref = refFor(obs.ariaSnapshot, "link", link.name);
        const result = await session.click(ref);
        assert.equal(result.ok, false, link.name);
        assert.ok(
          !result.ok &&
            result.reason.includes(
              `Refused: this link leaves the reviewed URL (${link.expectedUrl}).`
            ),
          `${link.name}: ${!result.ok ? result.reason : ""}`
        );
        assert.ok(
          !result.ok &&
            result.reason.includes("Cross-page navigation is disabled for this run."),
          link.name
        );
        const after = await session.observe();
        assert.equal(after.url, `${server.baseUrl}/`, link.name);
        assert.equal(after.title, "Fixture Home", link.name);
      }
    });

    it("allows same-page anchors and javascript: links", async (t) => {
      const session = await openBrowserSession(t, `${server.baseUrl}/`);
      let obs = await session.observe();

      const anchorRef = refFor(
        obs.ariaSnapshot,
        "link",
        "Jump to section two"
      );
      assert.deepEqual(await session.click(anchorRef), {
        ok: true,
        submitted: false,
      });
      obs = await session.observe();
      assert.equal(obs.url, `${server.baseUrl}/#section-two`);
      assert.ok(obs.scrollY > 0);

      const jsRef = refFor(obs.ariaSnapshot, "link", "Run script link");
      assert.deepEqual(await session.click(jsRef), {
        ok: true,
        submitted: false,
      });
      const afterJs = await session.observe();
      assert.ok(afterJs.ariaSnapshot.includes("js-ran"));
    });

    it("allows following links to another page when cross-page navigation is enabled", async (t) => {
      const session = await openBrowserSession(t, `${server.baseUrl}/`, {
        allowCrossPageNavigation: true,
      });
      const obs = await session.observe();
      const otherRef = refFor(obs.ariaSnapshot, "link", "Other page");

      assert.deepEqual(await session.click(otherRef), {
        ok: true,
        submitted: false,
      });
      const after = await session.observe();
      assert.equal(after.url, `${server.baseUrl}/other`);
      assert.equal(after.title, "Other Page");
      assert.ok(
        after.ariaSnapshot.includes("This is the other page")
      );
    });
  });
});
