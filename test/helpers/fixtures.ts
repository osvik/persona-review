import type { PageObservation } from "../../src/browser.js";
import type { Persona } from "../../src/persona.js";
import type { Feedback } from "../../src/review.js";
import { SubmitDataSchema, type SubmitData } from "../../src/submit-data.js";

/** Build a valid persona fixture, with optional field overrides. */
export function samplePersona(overrides: Partial<Persona> = {}): Persona {
  return {
    id: "sample-persona",
    name: "Maya Thompson",
    age: 29,
    role: "Freelance translator",
    cause_engagement: "casual",
    scrutiny: "medium",
    goals: [
      "Understand the campaign quickly",
      "Find a clear way to help",
    ],
    motivations: [
      "Cares about language access",
      "Wants to know where donations go",
    ],
    frustrations: ["Jargon and unclear next steps"],
    behaviours: [
      "Scans headings before reading",
      "Checks the footer for trust signals",
    ],
    tech_confidence: "medium",
    device: "desktop",
    accessibility: [],
    reading_level: "general",
    voice: "Direct, warm, and slightly skeptical.",
    ...overrides,
  };
}

/** Build a valid structured-feedback fixture, with optional overrides. */
export function sampleFeedback(overrides: Partial<Feedback> = {}): Feedback {
  return {
    persona_id: "sample-persona",
    url: "https://example.org/",
    summary:
      "The campaign is easy to understand, but the next step is buried below a long introduction.",
    liked: ["Clear headline", "Plain-language explanation"],
    confused_by: ["Unclear what happens after signing"],
    friction: [
      {
        where: "Sign-up form",
        severity: "medium",
        quote: "We will be in touch soon.",
      },
    ],
    abandoned_at: null,
    accessibility_issues: ["Low-contrast secondary text"],
    trust_signals: {
      positive: ["Named campaign team"],
      negative: ["No privacy note near the form"],
    },
    trace: [
      { step: "Opened the page", reaction: "Understood the cause immediately" },
      { step: "Scrolled to the form", reaction: "Hesitated before filling it in" },
    ],
    ...overrides,
  };
}

export interface SampleSubmitDataOverrides {
  identity?: Partial<SubmitData["identity"]>;
  address?: Partial<SubmitData["address"]>;
  payment?: Partial<Omit<SubmitData["payment"], "test_credit_card">> & {
    test_credit_card?: Partial<SubmitData["payment"]["test_credit_card"]>;
  };
  donation?: Partial<SubmitData["donation"]>;
  custom?: SubmitData["custom"];
}

/** Build a complete test-identity fixture for form-submission tests. */
export function sampleSubmitData(
  overrides: SampleSubmitDataOverrides = {}
): SubmitData {
  const { test_credit_card: cardOverrides, ...paymentRest } =
    overrides.payment ?? {};
  return SubmitDataSchema.parse({
    identity: {
      first_name: "Test",
      last_name: "PersonaReview",
      email: "persona-review+test@example.com",
      phone: "600000000",
      date_of_birth: "1990-01-15",
      ...overrides.identity,
    },
    address: {
      line1: "1 Test Street",
      line2: "Test Suite 2",
      city: "Madrid",
      postcode: "28001",
      region: "Madrid",
      country_code: "ES",
      country_name: "España",
      ...overrides.address,
    },
    payment: {
      test_credit_card: {
        number: "4242 4242 4242 4242",
        name_on_card: "PersonaReview TestEntry",
        exp_month: "12",
        exp_year: "2030",
        cvv: "123",
        ...cardOverrides,
      },
      test_iban: "DE89 3704 0044 0532 0130 00",
      test_bic: "COBADEFFXXX",
      test_account_holder: "PersonaReview TestEntry",
      ...paymentRest,
    },
    donation: {
      amount: "5",
      currency: "EUR",
      frequency: "one-off",
      ...overrides.donation,
    },
    custom: {
      marker: "PersonaReview",
      ...overrides.custom,
    },
  });
}

/** Build a page-observation fixture for agent-loop tests. */
export function sampleObservation(
  overrides: Partial<PageObservation> = {}
): PageObservation {
  return {
    url: "https://example.org/",
    title: "Example Campaign",
    htmlLang: "en",
    ariaSnapshot:
      '- heading "Example Campaign" [level=1]\n- link "Read more" [ref=e1]\n- button "Donate" [ref=e2]',
    screenshotBase64: "ZmFrZS1qcGVnLWJ5dGVz",
    screenshotMediaType: "image/jpeg",
    screenshotBytes: 1024,
    consoleErrors: [],
    failedRequests: [],
    scrollY: 0,
    documentHeight: 2400,
    ...overrides,
  };
}
