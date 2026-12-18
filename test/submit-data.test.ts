import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ZodError } from "zod";
import {
  SubmitDataSchema,
  describeSubmitData,
  isSubmitDataYamlPath,
  loadSubmitData,
  resolveIdentity,
} from "../src/submit-data.js";
import { createTempWorkspace, samplePersona, sampleSubmitData } from "./helpers/index.js";

describe("submit data loading and schema validation", () => {
  it("accepts .yaml and .yml extensions and rejects other extensions", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());

    for (const accepted of [
      "submit.yaml",
      "submit.yml",
      "/tmp/submit.YAML",
      "submit.Yml",
    ]) {
      assert.equal(isSubmitDataYamlPath(accepted), true, accepted);
    }
    for (const rejected of [
      "submit.json",
      "submit.txt",
      "submit",
      "submit.yaml.bak",
      "yaml",
    ]) {
      assert.equal(isSubmitDataYamlPath(rejected), false, rejected);
    }

    const yamlPath = await ws.writeFile(
      "data.yaml",
      "identity:\n  first_name: Ada\n"
    );
    const ymlPath = await ws.writeFile(
      "nested/data.yml",
      "identity:\n  first_name: Grace\n"
    );
    assert.equal(loadSubmitData(yamlPath).identity.first_name, "Ada");
    assert.equal(loadSubmitData(ymlPath).identity.first_name, "Grace");

    const txtPath = await ws.writeFile(
      "data.txt",
      "identity:\n  first_name: Ada\n"
    );
    assert.throws(() => loadSubmitData(txtPath), {
      message: "--submit-data must point to a .yaml or .yml file.",
    });
  });

  it("falls back to schema defaults for an empty file", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());

    for (const content of ["", "# only a comment\n", "null\n"]) {
      const filePath = await ws.writeFile("empty.yaml", content);
      assert.deepEqual(loadSubmitData(filePath), {
        identity: {},
        address: {},
        payment: {},
        donation: {},
        custom: {},
      });
    }
  });

  it("loads the bundled submit-data.yaml successfully", () => {
    const data = loadSubmitData();
    assert.equal(data.identity.email, "persona-review+test@example.com");
    assert.equal(
      (data.identity as Record<string, unknown>).dni_o_nie,
      "08966195J"
    );
    assert.equal(data.address.city, "Madrid");
    assert.equal(
      data.payment.test_credit_card?.number,
      "4242 4242 4242 4242"
    );
    assert.equal(data.payment.test_iban, "DE89 3704 0044 0532 0130 00");
    assert.equal(data.donation.amount, "5");
    assert.equal(data.donation.currency, "EUR");
    assert.equal(data.custom.marker, "PersonaReview");
  });

  it("retains custom passthrough fields at every level", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());

    const filePath = await ws.writeFile(
      "custom.yaml",
      `identity:
  first_name: Ada
  dni_o_nie: "08966195J"
  membership_id: "M-42"
address:
  city: Madrid
  floor: "3"
payment:
  test_iban: "DE89"
  wallet: "test-wallet"
  test_credit_card:
    number: "4242"
    issuing_bank: "Test Bank"
donation:
  amount: "5"
  campaign_code: "spring"
custom:
  marker: "PersonaReview"
  extra_field: "anything"
`
    );
    const data = loadSubmitData(filePath);
    const identity = data.identity as Record<string, unknown>;
    const address = data.address as Record<string, unknown>;
    const payment = data.payment as Record<string, unknown>;
    const card = data.payment.test_credit_card as Record<string, unknown>;
    const donation = data.donation as Record<string, unknown>;

    assert.equal(identity.first_name, "Ada");
    assert.equal(identity.dni_o_nie, "08966195J");
    assert.equal(identity.membership_id, "M-42");
    assert.equal(address.floor, "3");
    assert.equal(payment.wallet, "test-wallet");
    assert.equal(card.issuing_bank, "Test Bank");
    assert.equal(donation.campaign_code, "spring");
    assert.equal(data.custom.extra_field, "anything");
  });

  it("rejects schema-invalid values with a Zod validation error", async (t) => {
    const ws = await createTempWorkspace();
    t.after(() => ws.cleanup());

    const filePath = await ws.writeFile(
      "invalid.yaml",
      "identity:\n  first_name: 42\n"
    );
    assert.throws(() => loadSubmitData(filePath), (err: unknown) => {
      assert.ok(err instanceof ZodError);
      assert.ok(
        err.issues.some(
          (issue) =>
            issue.path.includes("identity") &&
            issue.path.includes("first_name")
        )
      );
      return true;
    });
  });
});

describe("identity resolution and description", () => {
  it("uses the persona's first name and fallback defaults when fields are unset", () => {
    const persona = samplePersona({ name: "Maya Thompson" });
    const unset = SubmitDataSchema.parse({
      identity: { first_name: null, last_name: null, email: null },
    });
    assert.deepEqual(resolveIdentity(unset, persona), {
      first_name: "Maya",
      last_name: "PersonaReview",
      email: "persona-review+test@example.com",
    });

    const whitespace = SubmitDataSchema.parse({
      identity: { first_name: "   ", last_name: "   ", email: "   " },
    });
    assert.deepEqual(resolveIdentity(whitespace, persona), {
      first_name: "Maya",
      last_name: "PersonaReview",
      email: "persona-review+test@example.com",
    });

    const singleName = samplePersona({ name: "Aisha" });
    assert.equal(
      resolveIdentity(SubmitDataSchema.parse({}), singleName).first_name,
      "Aisha"
    );
  });

  it("uses explicit identity overrides and trims whitespace", () => {
    const persona = samplePersona({ name: "Maya Thompson" });
    const data = SubmitDataSchema.parse({
      identity: {
        first_name: "  Ada  ",
        last_name: "  Lovelace ",
        email: "  ada@example.org  ",
      },
    });
    assert.deepEqual(resolveIdentity(data, persona), {
      first_name: "Ada",
      last_name: "Lovelace",
      email: "ada@example.org",
    });
  });

  it("formats identity, address, payment, donation, and custom fields", () => {
    const persona = samplePersona({ name: "Maya Thompson" });
    const lines = describeSubmitData(sampleSubmitData(), persona).split("\n");

    assert.deepEqual(lines.slice(0, 4), [
      "Name:    Test PersonaReview",
      "Email:   persona-review+test@example.com",
      "Phone:   600000000",
      "DOB:     1990-01-15",
    ]);
    assert.ok(
      lines.includes(
        "Address: 1 Test Street, Test Suite 2, 28001 Madrid, España"
      )
    );
    assert.ok(lines.includes("Card:    4242 4242 4242 4242 (exp 12/2030)"));
    assert.ok(lines.includes("IBAN:    DE89 3704 0044 0532 0130 00"));
    assert.ok(lines.includes("Donation: 5 EUR (one-off)"));
    assert.ok(lines.includes("marker: PersonaReview"));
  });

  it("formats optional address, card, and donation pieces without dangling punctuation", () => {
    const persona = samplePersona();
    const data = SubmitDataSchema.parse({
      address: {
        line1: "1 Main St",
        city: "Madrid",
        postcode: "28001",
        country_code: "ES",
      },
      payment: { test_credit_card: { number: "4242" } },
      donation: { amount: "10" },
    });
    const lines = describeSubmitData(data, persona).split("\n");

    assert.ok(lines.includes("Address: 1 Main St, 28001 Madrid, ES"));
    assert.ok(lines.includes("Card:    4242"));
    assert.ok(lines.includes("Donation: 10"));
  });

  it("omits null/empty fields and surfaces extra fields with their YAML keys", () => {
    const persona = samplePersona({ name: "Maya Thompson" });
    const empty = SubmitDataSchema.parse({});
    assert.equal(
      describeSubmitData(empty, persona),
      "Name:    Maya PersonaReview\nEmail:   persona-review+test@example.com"
    );

    const extras = SubmitDataSchema.parse({
      identity: {
        first_name: "Ada",
        phone: null,
        date_of_birth: null,
        dni_o_nie: "  08966195J  ",
        ignored: null,
      },
      address: {
        city: "   ",
        floor: " 3 ",
        ignored: "",
      },
      payment: {
        test_iban: null,
        wallet: " test-wallet ",
        ignored: "  ",
      },
      donation: {
        amount: null,
        campaign: " spring ",
      },
      custom: {
        marker: "PersonaReview",
        blank: "   ",
        none: null,
      },
    });
    const lines = describeSubmitData(extras, persona).split("\n");

    assert.ok(lines.includes("dni_o_nie: 08966195J"));
    assert.ok(lines.includes("floor: 3"));
    assert.ok(lines.includes("wallet: test-wallet"));
    assert.ok(lines.includes("campaign: spring"));
    assert.ok(lines.includes("marker: PersonaReview"));

    for (const omittedPrefix of [
      "Phone:",
      "DOB:",
      "Address:",
      "Card:",
      "IBAN:",
      "Donation:",
    ]) {
      assert.ok(
        !lines.some((line) => line.startsWith(omittedPrefix)),
        `${omittedPrefix} should be omitted`
      );
    }
    for (const omittedKey of ["ignored", "blank", "none"]) {
      assert.ok(!lines.some((line) => line.startsWith(`${omittedKey}:`)));
    }
  });
});
