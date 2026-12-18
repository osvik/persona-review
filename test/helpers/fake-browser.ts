import type {
  ActionResult,
  ClickResult,
  PageObservation,
} from "../../src/browser.js";
import { sampleObservation } from "./fixtures.js";

export type ScrollDirection = "up" | "down";
export type ScrollAmount = "viewport" | "page" | "to_top" | "to_bottom";

/**
 * Minimal browser surface used by the agent loop. The real `BrowserSession`
 * satisfies this; tests can supply `FakeBrowserSession` instead.
 */
export interface BrowserSessionLike {
  allowSubmit: boolean;
  observe(): Promise<PageObservation>;
  scroll(direction: ScrollDirection, amount?: ScrollAmount): Promise<ActionResult>;
  click(ref: string): Promise<ClickResult>;
  type(ref: string, text: string): Promise<ActionResult>;
  close(): Promise<void>;
}

export interface FakeBrowserSessionOptions {
  allowSubmit?: boolean;
  /** Observation returned by every `observe()` call unless a queue is set. */
  observation?: PageObservation;
  /** Observations returned by successive `observe()` calls; repeats the last. */
  observations?: PageObservation[];
  scrollResult?: ActionResult;
  clickResult?: ClickResult;
  typeResult?: ActionResult;
  onScroll?: (
    direction: ScrollDirection,
    amount: ScrollAmount
  ) => ActionResult | Promise<ActionResult>;
  onClick?: (ref: string) => ClickResult | Promise<ClickResult>;
  onType?: (ref: string, text: string) => ActionResult | Promise<ActionResult>;
}

/**
 * Lightweight in-memory browser fake for agent-loop tests. It records every
 * interaction and returns scripted results; it enforces no browser policy
 * itself so tests can drive submit/navigation outcomes explicitly.
 */
export class FakeBrowserSession implements BrowserSessionLike {
  allowSubmit: boolean;
  scrollResult: ActionResult;
  clickResult: ClickResult;
  typeResult: ActionResult;
  onScroll?: FakeBrowserSessionOptions["onScroll"];
  onClick?: FakeBrowserSessionOptions["onClick"];
  onType?: FakeBrowserSessionOptions["onType"];

  readonly scrollCalls: Array<{
    direction: ScrollDirection;
    amount: ScrollAmount;
  }> = [];
  readonly clickCalls: string[] = [];
  readonly typeCalls: Array<{ ref: string; text: string }> = [];
  observeCalls = 0;
  closeCalls = 0;

  private observationQueue: PageObservation[];
  private currentObservation: PageObservation;

  constructor(options: FakeBrowserSessionOptions = {}) {
    this.allowSubmit = options.allowSubmit ?? false;
    this.scrollResult = options.scrollResult ?? { ok: true };
    this.clickResult = options.clickResult ?? { ok: true, submitted: false };
    this.typeResult = options.typeResult ?? { ok: true };
    this.onScroll = options.onScroll;
    this.onClick = options.onClick;
    this.onType = options.onType;

    const queued = options.observations ?? [];
    if (queued.length > 0) {
      this.observationQueue = [...queued];
      this.currentObservation = queued[queued.length - 1];
    } else {
      this.observationQueue = [];
      this.currentObservation = options.observation ?? sampleObservation();
    }
  }

  setObservation(observation: PageObservation): void {
    this.observationQueue = [];
    this.currentObservation = observation;
  }

  async observe(): Promise<PageObservation> {
    this.observeCalls++;
    if (this.observationQueue.length > 0) {
      this.currentObservation = this.observationQueue.shift()!;
    }
    return structuredClone(this.currentObservation);
  }

  async scroll(
    direction: ScrollDirection,
    amount: ScrollAmount = "viewport"
  ): Promise<ActionResult> {
    this.scrollCalls.push({ direction, amount });
    return this.onScroll
      ? await this.onScroll(direction, amount)
      : this.scrollResult;
  }

  async click(ref: string): Promise<ClickResult> {
    this.clickCalls.push(ref);
    return this.onClick ? await this.onClick(ref) : this.clickResult;
  }

  async type(ref: string, text: string): Promise<ActionResult> {
    this.typeCalls.push({ ref, text });
    return this.onType ? await this.onType(ref, text) : this.typeResult;
  }

  async close(): Promise<void> {
    this.closeCalls++;
  }
}
