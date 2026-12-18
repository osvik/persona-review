import {
  emptyUsage,
  type ContentBlock,
  type CreateModelResponseOptions,
  type Message,
  type ModelClient,
  type ModelResponse,
  type Provider,
  type Usage,
} from "../../src/llm/types.js";

export type FakeModelStep =
  | ModelResponse
  | Error
  | ((
      options: CreateModelResponseOptions
    ) => ModelResponse | Promise<ModelResponse>);

export interface FakeModelClientOptions {
  provider?: Provider;
  responses?: FakeModelStep[];
}

/** Build a fake `ModelResponse` with sensible usage defaults. */
export function fakeModelResponse(
  content: ContentBlock[],
  options: {
    usage?: Partial<Usage>;
    stopReason?: string | null;
  } = {}
): ModelResponse {
  return {
    content,
    usage: { ...emptyUsage(), ...options.usage },
    stopReason: options.stopReason ?? "tool_use",
  };
}

/**
 * Scripted `ModelClient` for offline tests. Responses (or errors, or
 * functions returning responses) are consumed in FIFO order, and every
 * request is snapshotted for assertions.
 */
export class FakeModelClient implements ModelClient {
  provider: Provider;
  readonly requests: CreateModelResponseOptions[] = [];
  private readonly queue: FakeModelStep[] = [];

  constructor(options: FakeModelClientOptions | FakeModelStep[] = {}) {
    if (Array.isArray(options)) {
      this.provider = "anthropic";
      this.queue.push(...options);
    } else {
      this.provider = options.provider ?? "anthropic";
      if (options.responses) this.queue.push(...options.responses);
    }
  }

  enqueue(...steps: FakeModelStep[]): this {
    this.queue.push(...steps);
    return this;
  }

  enqueueError(error: Error | string): this {
    this.queue.push(typeof error === "string" ? new Error(error) : error);
    return this;
  }

  get callCount(): number {
    return this.requests.length;
  }

  get lastRequest(): CreateModelResponseOptions | undefined {
    return this.requests[this.requests.length - 1];
  }

  /** Messages snapshots sent with each recorded request. */
  get messages(): Message[][] {
    return this.requests.map((request) => request.messages);
  }

  async createResponse(
    options: CreateModelResponseOptions
  ): Promise<ModelResponse> {
    this.requests.push(structuredClone(options));
    const step = this.queue.shift();
    if (step === undefined) {
      throw new Error(
        `FakeModelClient: no queued response for request #${this.requests.length}.`
      );
    }
    if (step instanceof Error) throw step;
    if (typeof step === "function") {
      return await step(structuredClone(options));
    }
    return structuredClone(step);
  }
}
