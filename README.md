# persona-review

How would a first-time visitor understand your campaign? Would a potential
donor trust your donation form? Give persona-review a public web address and
choose a **persona**, a simulated visitor with specific goals and concerns.

The AI explores the page and tells you what helped, what got in the way,
and whether the visitor would give up. It responds in the page’s language.
The personas are designed for **nonprofits, charities, advocacy groups and
social causes**. Commercial and subscription software pages would need
different visitor goals.

[Visit the project website](https://osvik.codeberg.page/persona-review/) ·
[See a sample review](#understand-the-feedback) ·
[Meet the personas](#the-persona-library)

| What would you like to do? | Start here |
| --- | --- |
| Run a review for the first time | [Step-by-step guide](#run-your-first-review) · [Setup help](#setup-help) |
| Review another page | [Terminal menus](#terminal-ui-tui) · [Web browser](#web-ui) · [Direct commands](#usage) |
| Change the visitor or device | [Persona library](#the-persona-library) · [Device settings](#device-profile-per-persona) · [Custom personas](#persona-file-format) |
| Control costs and permissions | [Scope and safety](#scope-and-safety) · [Test a form](#test-a-form) |
| Configure the tool | [API keys and models](#configure-the-llm-provider) · [Save defaults](#user-defaults) · [All options](#all-flags) |
| Install another way or contribute | [Docker](#install-using-docker) · [Source installation](#install-the-development-version) · [Architecture](#architecture) · [Development and tests](#development) |

## Run your first review

You’ll use two commands to install a browser and open a menu. From there
you can save your API key and run the review with the arrow keys and **Enter**.

**Before you start**, choose a public page that anyone can open without
signing in. The tool sends page content and screenshots to your chosen AI
provider. By default it blocks form submissions, downloads and clicks that
would take the visitor to another page.

**AI usage may cost money.** The default budget is **US$1 per session**,
including follow-up questions. The tool checks the estimated cost after
each AI response, so the last response can take you over budget.
[How spending and permissions work](#scope-and-safety)

### 1. Get what you need

- Install [Node.js 22 or newer](https://nodejs.org/en/download). It includes
  `npx`, which downloads and runs the published version of persona-review.
- Allow about 200 MB of disk space for Chromium, the browser that visits the page.
- Get **one API key**, a private code that lets the tool use your AI account.
  Pick one provider below. Keep the key private.

| Provider | Get a key | Key to select in the menu |
| --- | --- | --- |
| [Anthropic](https://console.anthropic.com) (default) | [Create an Anthropic key](https://platform.claude.com/settings/workspaces/default/keys) | `ANTHROPIC_API_KEY` |
| [OpenAI](https://platform.openai.com/) | [Create an OpenAI key](https://platform.openai.com/api-keys) | `OPENAI_API_KEY` |
| [Google Gemini](https://aistudio.google.com/) | [Create a Gemini key](https://aistudio.google.com/api-keys) | `GEMINI_API_KEY` |

### 2. Install the browser

Open **Terminal** on macOS or Linux, or **PowerShell** on Windows.
Copy the command below, paste it into that window and press **Enter**.
If `npx` asks to install persona-review, type `y` and press **Enter**.

```bash
npx persona-review --install-browsers
```

Wait for the installation to finish. You normally only need this step once.
On Linux it also installs the system packages Chromium needs.

### 3. Open the menu and save your key

In the same window, run this command each time you want to open the menu.

```bash
npx persona-review --ui
```

1. Press **s** for **Settings**. Use **↑** and **↓** to move and **Enter** to select.
2. Open **Provider** and select the company that issued your key. Leave **Model** on its default.
3. Open **Manage API keys**, select the matching key name from the table above,
   paste your key and press **Enter** to save it. The characters are hidden as you type.
4. Press **Esc** to return to Settings. If you want to keep your provider
   choice for future runs, select **Save current settings as default**.
   The key itself is saved separately.
5. Press **Esc** to return to the main menu.

### 4. Review your page

1. Select **URL**, paste the full address of your page (including `https://`) and press **Enter**.
2. Select **Persona**. Try **Aisha** (`newcomer-orientation-seeker`) to see
   whether a newcomer can tell what your organization does.
3. Leave **Device** on **auto**, or choose **mobile** to try a phone screen.
4. Select **Run review**. Watch the progress until the feedback and cost appear.
5. Press **r** to ask a question like “What would you need to know before
   signing?” Press **n** from the results to start another review or **q** to quit.

## Understand the feedback

Here’s an example of what a visitor might say about a petition.

```
── Marta's feedback ──

I came here because a friend sent the link and said I should sign. The big
photo of the forest is beautiful, and the headline is clear. I like that I
can tell within two seconds what this is about and what they want from me.
But the form asks for my phone number and I don't love giving that out —
especially without a clear word on what they'll do with it.

Liked: clear purpose, strong imagery, short form

Confused by: what happens after I sign, why they need a phone number.

Abandoned:   no — I'd probably sign, but reluctantly.

Friction:
  - [medium] phone number field: "I don't want calls from an organisation"
  - [low] privacy link in the footer: "it's far away from the form itself"
```

**Friction** means anything that slows the visitor down or makes them
hesitate. **Abandoned** tells you whether they would stop. In this example,
Marta would probably sign, but she wants to know why the form asks for her
phone number. One change to test is a short explanation next to that field.

The example is illustrative. Use the feedback to decide what to investigate
with real visitors. Ask follow-up questions in the same session while the
persona can still look at the page.

### Reproducibility

Reactions intentionally vary, even with the same page and persona. The model
has no fixed random seed. Try two reviews and look for points they agree on.
Each new review starts a separate budget.

## Setup help

### The menu says the API key is missing

A red banner blocks **Run review** until the selected provider has a key.
Check **Settings → Provider** and **Manage API keys**. You can also
[set the key outside the menu](#configure-the-llm-provider).
To check which keys the tool found without displaying their values, run
`npx persona-review --status`.

### The browser fails to start

Use `npx persona-review --install-browsers` so the Chromium download matches
the version of Playwright that comes with persona-review. With an npm
installation, `npx playwright install chromium` can install a different version.

On Windows, if you previously saw an error about
`chromium_headless_shell-...` after installing browsers, update
`persona-review` and run `npx persona-review --install-browsers` again. Current
versions use the regular `chromium-...` browser artifact on Windows, and the
headless-shell artifact on macOS and Linux.

### Use Google Cloud Shell

To try the commands without installing software on your computer, open
[free Google Cloud Shell](https://shell.cloud.google.com/?pli=1&show=terminal)
and follow the browser installation and menu steps there. AI usage can
still incur charges.

In Google Cloud Shell, Playwright's bundled zip extractor hangs inside the
gVisor sandbox (the download reaches 100%, then extraction stalls on the first
large file). To work around this, persona-review downloads the browser archive
itself (with system `curl` or `wget` when available) and extracts it with the
system `unzip` into
`$HOME/.cache/persona-review-ms-playwright`, the only filesystem that persists
across Cloud Shell restarts. This needs the `unzip` package (preinstalled in
Cloud Shell; if missing, run `sudo apt-get install -y unzip`).

## Terminal UI (TUI)

Use the arrow keys to choose your page, visitor and device in an interactive menu.

```bash
npx persona-review --ui
# or, in a development checkout:
npm run review -- --ui
```

The terminal interface (TUI) and the command line (CLI) share the same
[defaults](#user-defaults), [personas](#the-persona-library) and
[API keys](#configure-the-llm-provider).

### Requirements

- An interactive terminal (TTY). Over SSH, connect with `ssh -t`.
- All the other CLI requirements (Node 22+, Chromium via
  `--install-browsers`, an API key for the selected provider).

### Keyboard shortcuts

- `↑` / `↓` and `Enter` navigate menus.
- `p` from the main menu opens the full persona list with descriptions.
- `s` from the main menu opens the Settings screen.
- During the review, status lines stream live; the final feedback and
  cost line are rendered when it completes.
- After the review, press `r` to chat (REPL) with the same persona,
  `n` to start a new review, or `q` to quit. In chat, type `exit` (or
  press `q`) to leave.
- `Ctrl-C` quits cleanly and closes the browser session.

From the persona list, press **Enter** on any persona to open the
inspector and view its raw YAML — including built-in personas and
any custom ones you've dropped into `~/.persona-review/personas/`.
Use ↑↓ / PgUp / PgDn / `g` / `G` to scroll through long files.

The TUI is theme-safe: it uses colors that read well on both dark and
light terminal backgrounds and never paints a background of its own.

### What the Settings menu saves

You can change the provider, model, form submission, downloads, cross-page
navigation, full-page screenshots, test identity file, cost cap, maximum
actions per phase and maximum output tokens. The main form warns you if
submission, downloads or cross-page navigation is enabled.

| Setting | How long it lasts |
| --- | --- |
| Settings menu options | Current session. Select **Save current settings as default** to write these fields to `~/.persona-review/defaults.yaml` in `snake_case` for future menu and CLI runs. |
| Persona and device | Set on the main form. To save either as a default, edit [defaults.yaml](#user-defaults). |
| URL | Current run only. The tool never saves it as a default. |
| API keys | Saved separately in `~/.persona-review/keys.yaml` when you edit them. |

### Manage API keys

The API keys screen shows the status of `ANTHROPIC_API_KEY`,
`OPENAI_API_KEY`, and `GEMINI_API_KEY` (each either `set (source,
last 4: …xxxx)` or `missing`). Editing a key uses a masked input —
press **Tab** to peek at what you typed. Submitting an empty value
clears the entry. The key value itself never displays in full; only
the last four characters surface for verification. If a key is set
via environment variable, the TUI warns you that env vars override
the file so a TUI write won't take effect until the env var is
unset.

### Confirm a form submission

When `--allow-submit` is enabled, pressing **Run** opens a dedicated
consent screen showing the target URL, persona, the test identity that
will be typed into form fields, and a final yes/no choice — the same
safety prompt the CLI shows. The default is **No, cancel**.

`--ui` cannot be combined with `--json`.

## Web UI

> **Warning:** The web server provides **no authentication**. Anyone who can
> access it can use it with **your API keys**. Do not expose the web server to
> the public internet or use it in shared environments. It is intended for local,
> single-user development only.

Once you have [installed the browser](#run-your-first-review) and saved a
key, start the local web server in a terminal.

```bash
npx persona-review --web
```

1. Keep the terminal open and visit [http://localhost:3000](http://localhost:3000).
2. Enter the page address and choose a persona, provider and model.
   Check the optional permissions before selecting **Start AI Audit**.
3. Follow the progress, logs and screenshots. When the feedback appears,
   ask follow-up questions in the same session or choose **Download PDF**.
4. When you finish, press **Ctrl-C** in the terminal to stop the server.

### Web server settings

To listen on a different port, pass `--port` (1–65535):

```bash
npx persona-review --web --port 4000
```

The web server uses the same API-key sources as the CLI/TUI: environment
variables or `~/.persona-review/keys.yaml`. The server loads `.env` if
present and listens on the port configured by `PORT` (default `3000`).
`--port` overrides both `PORT` from `.env` and any `PORT` set in the
environment.

If running from source, make sure `dist/server.js` exists by running
`npm run build` first.

## The persona library

Choose a visitor based on the question you want to answer. Try **Sofia**
to see what slows someone down, **Mei** to check whether your claims are
convincing, or **Anna** to find wording that may be hard to understand.

Most visitors already have **some interest in the cause**.
The journalist is neutral toward the organization and cause, but has
a practical reason to use press material accurately. The fundraising and visual
design specialists are expert lenses for teams that want a more professional
critique.

| Persona ID | Visitor and goal | Device | Tech confidence | Engagement | Scrutiny |
| ------------------------------------- | -------------------------------------------------------------- | ------ | ----------- | ---------- | ---------- |
| `newcomer-orientation-seeker`         | Aisha — new to the cause and deciding whether to engage        | either | medium      | casual     | low-medium |
| `time-pressed-task-completer`         | Sofia — arrives with intent and wants to finish quickly        | either | medium      | regular    | low-medium |
| `regular-supporter-donor`             | Daniel — gives occasionally and may consider recurring support | either | medium      | regular    | medium     |
| `evidence-and-accountability-checker` | Mei — checks evidence, transparency, and accountability        | either | medium-high | regular    | high       |
| `deadline-journalist`                 | Nadia — needs accurate, usable material on deadline            | either | medium-high | neutral    | high       |
| `advocate-and-sharer`                 | Femi — wants to act, share, and bring others in                | either | medium-high | committed  | medium     |
| `plain-language-reader`               | Anna — prefers everyday words                                  | either | medium      | regular    | medium     |
| `accessibility-focused-reader`        | Yusuf — uses assistive and adaptive settings                   | either | medium      | regular    | medium     |
| `help-seeker`                         | Rosa — needs support for themselves or someone close           | either | medium      | regular    | medium     |
| `legacy-and-planned-giving-prospect`  | Margaret — considers major or planned giving                   | either | low-medium  | committed  | high       |
| `marketing-fundraising-specialist`    | Ines — reviews fundraising and engagement pages                | either | medium-high | committed  | high       |
| `visual-design-specialist`            | Kenji — reviews visual composition                             | either | medium-high | committed  | high       |

Run `npx persona-review --list-personas` for the same list with full role
descriptions.

### Device profile per persona

Each persona has a `device` field which determines the viewport and user
agent:

| `device` value | Viewport               | User agent          | Touch |
| -------------- | ---------------------- | ------------------- | ----- |
| `mobile`       | 390×844 (iPhone-class) | iOS Safari 18       | yes   |
| `desktop`      | 1280×800               | Chrome 126 on macOS | no    |
| `either`       | resolves to desktop    | Chrome 126 on macOS | no    |

Pass `--device mobile` or `--device desktop` to override the persona's
default.

## Persona file format

To create your own visitor, copy a [built-in persona](personas/) into
your personal personas folder and edit the copy. YAML is a plain-text
format that uses indentation to group related information. Keep the
spacing shown below and give your visitor a unique `id`.

Built-in personas live as YAML files in this package's `personas/` directory.
Custom user personas live in `$HOME/.persona-review/personas/` on macOS/Linux
or `%USERPROFILE%\.persona-review\personas\` on Windows. Each file is
validated against the Zod schema in `src/persona.ts`. Example:

```yaml
id: newcomer-orientation-seeker # unique slug
name: Aisha # illustrative; LLM adapts in any language
age: 27 # optional
role: New to the cause and deciding whether to engage
cause_engagement: casual # neutral | casual | regular | committed
scrutiny: low-medium # low-medium | medium | high
goals:
  - understand what this organization does in 30 seconds
  - decide whether it feels legitimate before doing anything
motivations:
  - wants to feel their small action could make a concrete difference
  - responds to human stories when they are backed by clear proof
frustrations:
  - jargon and acronyms
  - vague claims with no evidence
behaviours:
  - scans the headline, first call to action, and first proof point before reading
  - hesitates if commitment is requested before impact or legitimacy is clear
tech_confidence: medium # low-medium | medium | medium-high (no extremes)
device: either # mobile | desktop | either
accessibility: [] # e.g. [larger-text, screen-reader]
reading_level: general # general | detailed
voice: curious, open-minded, easily discouraged by unclear entry points
```

Notes:

- **No `locale` field.** Language is auto-detected from the page's
  `<html lang>` at runtime, so each persona works in any language.
- `motivations` and `behaviours` are optional for custom personas. If omitted,
  they default to empty arrays, so older custom persona files still load.
- `tech_confidence` is restricted to a middle band — no zero-tech and no
  power-user, by design.
- We describe **UX-relevant traits** (goals, motivations, frustrations,
  behaviours, tech confidence, device, accessibility needs) and avoid
  demographic caricature.

You can drop your own custom YAML files into your personal personas directory
and they'll be picked up by `--list-personas` and `--persona <id>`. If a custom
persona uses the same `id` as a built-in persona, the custom persona wins. If
you edit the package's built-in files, they may be overwritten when you update
the software.

## Scope and safety

- **Public pages only.** Authenticated pages are out of scope.
- **Form submission is opt-in.** Default is no submission — submit buttons
  are blocked at the browser layer. With `--allow-submit` (and confirmed
  consent), the persona fills the form using the shared test identity and
  submits **at most once per session**. Copy `submit-data.yaml`, edit your
  copy, and pass it with `--submit-data`; direct edits to the bundled file
  may be overwritten by software updates. The same test identity is used
  across all personas so records stay easy to find and delete in the target
  site's CRM.
- **Downloads are opt-in.** Default is no browser downloads. Pass
  `--allow-downloads` to let Playwright accept downloads for the session.
  Accepted downloads stay in Playwright's temporary browser storage; this
  tool does not save them into the project, and they are deleted when the
  browser context closes.
- **Cross-page navigation is opt-in.** Default reviews stay on the URL being
  reviewed. Links that would leave that URL are blocked at the browser layer,
  while same-page anchors, cookie banners, tabs, accordions, and other
  non-link controls still work. Pass `--allow-cross-page-navigation` when a
  review should intentionally follow links to other pages.

The review runs on your computer. The project operates no intermediary
server. The browser loads the target site and the tool sends observations,
including screenshots, to your chosen AI provider using that provider’s key.

### Session costs and limits

One session covers one URL and one persona, including the review and all
follow-up questions. The tool stops when the estimated total exceeds the
budget (default US$1, adjustable with `--cost-cap-usd`). It checks after
each response, so the final request can exceed the limit. Each phase
(the review or a follow-up) also has a soft limit of 15 browser actions.

## Test a form

**A submission can create a real record** in the site’s contact database
(CRM), marketing tools or analytics. Only test forms you have permission
to submit. Use test data and remove any test records afterward.

By default, form-submit buttons are blocked at the browser layer. Pass
`--allow-submit` to let the persona fill the form, click submit **once**,
and react to the resulting thank-you / error / validation page. Submission
is hard-capped at one per `(URL, persona)` session.

### Prepare a test identity

Save a copy of [submit-data.yaml](submit-data.yaml) as `submit-data.local.yaml`.
If you have the source files, you can copy it with this command.

```bash
cp submit-data.yaml submit-data.local.yaml
```

Edit your copy before running the test. Updates can overwrite the bundled
file. Pass your copy with `--submit-data /path/to/your.yaml` or
`--submit-data /path/to/your.yml`. All personas share this identity so you
can find the records by searching for `PersonaReview` and the test email.

### Run the test and confirm

```bash
npx persona-review https://example.org --persona regular-supporter-donor --allow-submit --submit-data ./submit-data.local.yaml
```

The CLI prints a consent prompt summarizing the test identity and target
URL, then waits for `y` / `yes` before opening the browser:

```
=== --allow-submit: form submission ENABLED for this run ===

Target URL: https://example.org/petition
Persona:    Daniel (regular-supporter-donor)

Source: ./submit-data.local.yaml (pass --submit-data <path> to use your copy)
Test identity that will be typed into form fields:

  Name:    Daniel PersonaReview
  Email:   persona-review+test@example.com
  Phone:   +49 30 12345678
  Address: Teststrasse 1, PersonaReview test record, 10115 Berlin, Germany
  Card:    4242 4242 4242 4242 (exp 12/2030)
  IBAN:    DE89 3704 0044 0532 0130 00
  Donation: 5 EUR (one-off)
  ...

This may create a real record in the target site's CRM, marketing
automation, or analytics. Records will be findable by the name and email
above; delete them after the run.
Hard limit: at most one successful submission per session.

Continue and submit the form? [y/N]
```

### Add country-specific fields

The four sections (`identity`,
`address`, `payment`, `donation`) accept extra keys beyond the documented
ones, so you can add a Spanish DNI, a German VAT number, a US SSN, etc.
without changing the code. The AI receives them with their YAML
key as the label:

```yaml
identity:
  first_name: null # falls back to the persona's name
  last_name: "PersonaReview"
  email: "persona-review+test@example.com"
  phone: "666666666"
  dni_o_nie: "08966195J" # custom Spain field — picked up automatically

address:
  line1: "Calle de las pruebas"
  line2: "66 ESC INT 1A"
  city: "Madrid"
  postcode: "28007"
  country_code: "ES"
  country_name: "España"
```

The persona will use these values verbatim when filling form fields it
recognizes by label.

### Automated runs

For automated tests such as continuous integration (CI), `--yes` skips the consent prompt.

```bash
npx persona-review https://example.org --allow-submit --submit-data ./submit-data.local.yaml --yes
```

## Usage

Use the command line (CLI) to run a review directly. Replace
`https://example.org/` with your page address. If you installed from source,
replace `npx persona-review` with `npm run review --`.

```bash
npm run review -- https://example.org/   # development install
npx persona-review https://example.org/  # npm install
```

### Run a basic review

With the built-in settings, the AI provider is Anthropic and the visitor
is Aisha (`newcomer-orientation-seeker`).

```bash
npx persona-review https://example.org/
```

### List the personas

```bash
npx persona-review --list-personas
```

### Pick a persona

```bash
npx persona-review https://example.org --persona evidence-and-accountability-checker
npx persona-review https://example.org --persona time-pressed-task-completer
```

### Review a page in another language

The AI reads the language declared by the page (`<html lang>`) and responds
as a native speaker of that language. No extra option is needed.

### Ask follow-up questions

The interactive question prompt is called a REPL. Type `exit` or press
**Ctrl-D** to leave.

After the review, ask the same persona questions about the same page:

```bash
npx persona-review https://example.org --persona evidence-and-accountability-checker --repl
```

```
── Mei's feedback ── (review prose…)

[follow-up REPL — ask Mei a question. Type "exit" or press Ctrl-D to leave.
 Cost cap shared with the review: $0.78 of $1.00 remaining.]

> Ask Mei: would a clearer financial breakdown change your mind?

Mei: Probably yes — what I want is a single page that shows where the money
goes. The current "About" section gestures at it but the numbers aren't there.

[1 action(s) — $0.27 of $1.00 cap — $0.73 remaining]
```

Skip the review entirely and go straight to questions:

```bash
npx persona-review https://example.org --persona evidence-and-accountability-checker --repl-only
```

The browser session, page state, and conversation history are reused across
every question, so the persona can scroll/click/type to look again. The cost
cap is **per `(URL, persona)` session** and accumulates across the review
plus every follow-up turn.

### JSON output

To save structured data for another tool, write the review to a file.

```bash
npx persona-review https://example.org --json > review.json
```

`--json` cannot be combined with `--repl` or `--repl-only`.

### Example output (JSON)

```json
{
  "persona_id": "marta-smb-owner",
  "url": "https://example.com",
  "summary": "...",
  "liked": ["..."],
  "confused_by": ["..."],
  "friction": [{ "where": "...", "severity": "high", "quote": "..." }],
  "abandoned_at": null,
  "accessibility_issues": ["..."],
  "trust_signals": { "positive": ["..."], "negative": ["..."] },
  "trace": [{ "step": "...", "reaction": "..." }]
}
```

### Help and version

| Task | Published package | Development checkout |
| --- | --- | --- |
| Show help | `npx persona-review --help` | `npm run review -- --help` |
| Show version | `npx persona-review --version` | `npm run review -- --version` |
| Check configuration | `npx persona-review --status` | `npm run review -- --status` |

### Status

`--status` shows whether each provider key is available from the environment
or `~/.persona-review/keys.yaml` without printing its value. It lists the
model IDs with built-in pricing and shows each default and its source.

## Configure the LLM provider

The AI service that powers the review is called the large language model
(LLM) provider. If you saved your key in the [terminal menus](#terminal-ui-tui),
you can skip the key setup below.

### Set a key for the current terminal

Choose **one** command for your provider and terminal. Replace the example
key with [your own key](#run-your-first-review). Run the review in the same
window. These environment variables take priority over saved keys.

| Provider | macOS or Linux | Windows PowerShell | Windows Command Prompt |
| --- | --- | --- | --- |
| Anthropic | `export ANTHROPIC_API_KEY=sk-ant-...` | `$env:ANTHROPIC_API_KEY="sk-ant-..."` | `set ANTHROPIC_API_KEY=sk-ant-...` |
| OpenAI | `export OPENAI_API_KEY=sk-...` | `$env:OPENAI_API_KEY="sk-..."` | `set OPENAI_API_KEY=sk-...` |
| Google Gemini | `export GEMINI_API_KEY=...` | `$env:GEMINI_API_KEY="..."` | `set GEMINI_API_KEY=...` |

### Choose a provider for one review

Anthropic is the default. Run the line that matches your key.

```bash
npx persona-review https://example.org --provider anthropic
npx persona-review https://example.org --provider openai
npx persona-review https://example.org --provider google
```

### Save keys in a file

Environment variables take precedence, but you can also store API keys in
`~/.persona-review/keys.yaml`. The file is created empty the first time
persona-review looks for an API key and it does not already exist.

```yaml
ANTHROPIC_API_KEY: sk-ant-...
OPENAI_API_KEY: sk-...
GEMINI_API_KEY: ...
```

Use the same key names as the environment variables. You only need to fill in the providers you use.

### Choose a model

Run `npx persona-review --status` to check available models. Use `--model`
to choose a different model from your provider.

| Provider | Default model | Example override |
| --- | --- | --- |
| Anthropic | `claude-sonnet-5-5` | `--model claude-opus-5-5` |
| OpenAI | `gpt-6.2-sol` | `--model gpt-6.3-astra` |
| Google Gemini | `gemini-4-hydrogen` | `--model gemini-4-neon` |

## User defaults

On first run, persona-review creates an empty defaults file and an empty
personal personas directory:

- macOS / Linux: `$HOME/.persona-review/defaults.yaml`
- macOS / Linux: `$HOME/.persona-review/personas/`
- Windows: `%USERPROFILE%\.persona-review\defaults.yaml`
- Windows: `%USERPROFILE%\.persona-review\personas\`

Leave `defaults.yaml` empty to use the built-in defaults. Add YAML keys there to change
your normal defaults without editing source code or rebuilding, which is
especially useful with `npx persona-review`.

The tool applies settings in this order. Later choices override earlier ones.

1. Built-in software defaults.
2. User defaults from `defaults.yaml`.
3. Options passed on the command line.

Example:

```yaml
persona: evidence-and-accountability-checker
provider: openai
model: gpt-6.2-sol
device: desktop
cost_cap_usd: 2
max_actions: 20
max_tokens: 4096
full_page_snapshot: true
allow_downloads: true
allow_cross_page_navigation: false # set true to let personas follow links to other pages
submit_data: /Users/me/.persona-review/submit-data.local.yaml
```

Then a shorter command uses those defaults:

```bash
npx persona-review https://example.org/
```

Command-line options still win for that run:

```bash
npx persona-review https://example.org/ --persona time-pressed-task-completer --provider anthropic
```

For boolean defaults set to `true`, use the matching `--no-...` flag to
turn them off for one run, for example `--no-json`, `--no-repl`,
`--no-allow-submit`, `--no-allow-downloads`, `--no-full-page-snapshot`, or
`--no-allow-cross-page-navigation`.

Supported defaults keys are `persona`, `provider`, `model`, `device`,
`json`, `repl`, `repl_only`, `allow_submit`, `allow_downloads`,
`allow_cross_page_navigation`, `submit_data`, `yes`, `max_tokens`,
`max_actions`, `cost_cap_usd`, and `full_page_snapshot`. The equivalent long
flag names with hyphens, such as `max-tokens` and `allow-downloads`, are also
accepted.

## All flags

A flag is an option added to a command. Replace values in angle brackets
with your own settings. For example, `--device mobile` selects a phone screen.

```
npx persona-review --install-browsers  # install Chromium and Linux dependencies
npx persona-review --web [--port <n>]  # local web server, port 1–65535 (default 3000)
npx persona-review --ui
npx persona-review <url> [options]
npx persona-review --list-personas
npx persona-review --status
npx persona-review --version

  --persona <id>           Persona archetype id (default: newcomer-orientation-seeker).
  --provider <name>        LLM provider: 'anthropic', 'openai', or 'google'
                           (default: anthropic).
  --device <m|d>           Override the persona's device: 'mobile' or 'desktop'.
  --status                 Show provider readiness, available --model ids,
                           and default sources.
  --list-personas          Print available personas and exit.
  --json                   Emit JSON instead of prose. Mutually exclusive
                           with --repl / --repl-only.
  --repl                   After the review, enter an interactive prompt for
                           follow-up questions. Cost cap is shared.
  --repl-only              Skip the review; load the page and go straight
                           to the interactive prompt.
  --allow-submit           Permit ONE form submission this session. Persona
                           fills the form with the shared test identity and
                           reacts to the resulting page. Requires consent.
                           Copy submit-data.yaml and pass the copy with
                           --submit-data; edits to the bundled file may be
                           overwritten by updates.
  --allow-downloads        Permit browser downloads. Default: downloads are
                           blocked by Playwright.
  --allow-cross-page-navigation
                           Permit persona clicks to navigate away from the
                           reviewed URL. Default: blocked; same-page anchors
                           and non-link UI controls still work.
  --submit-data <path>     Use your copied .yaml/.yml test identity file
                           (default template: ./submit-data.yaml).
  -y, --yes                Skip the --allow-submit consent prompt.
  --model <id>             Provider-specific model id (defaults:
                           Anthropic claude-sonnet-5-5, OpenAI gpt-6.2-sol,
                           Google gemini-4-hydrogen).
  --cost-cap-usd <n>       Cost threshold in USD per (URL, persona) session
                           (default: 1.0). Includes review + all REPL turns.
  --max-actions <n>        Soft cap on browser actions per phase (default: 15).
  --max-tokens <n>         Max output tokens per LLM call (default: 4096).
  --full-page-snapshot     Send a full-page screenshot each turn (default:
                           viewport only — the persona must scroll to see more).
  --no-<boolean-flag>      Disable a boolean option set in user defaults
                           for this run, e.g. --no-json or --no-repl.
  --ui, --tui              Launch the interactive terminal UI instead of
                           running a single review. Requires a TTY (over
                           SSH use `ssh -t`). Cannot be combined with
                           --json. See "Terminal UI (TUI)".
  -v, --version            Show the package version.
  -h, --help               Show help.
```

## Install using Docker

Use this alternative if you already work with containers or have trouble
installing locally. Install [Docker](https://www.docker.com/get-started/)
first. Allow time for the initial image download.

### Create the container once

```bash
docker run -it --init --ipc=host -p 127.0.0.1:3000:3000 --name persona-review node:22-bookworm /bin/bash
```

**Install inside your container (just once):**

```bash
npx persona-review --install-browsers
```

The official `node:22-bookworm` image runs as root by default, so this command
can install both the browser artifacts and the Linux packages Chromium needs.

### Run a review inside the container

Use your own Anthropic key below, or use the [Linux commands for OpenAI
or Google](#configure-the-llm-provider) and the matching provider option.

```bash
export ANTHROPIC_API_KEY=sk-ant...
npx persona-review https://example.org
```

### Return to the container

Start the existing `persona-review` container and open its terminal in Docker
Desktop. Run `bash` if needed, then set your key again and run the review.

```bash
bash
export ANTHROPIC_API_KEY=sk-ant...
npx persona-review https://example.org
```

To use the [web interface](#web-ui), set the key inside the container,
run `npx persona-review --web` and open [http://localhost:3000](http://localhost:3000)
on your computer. The port mapping above limits access to the local machine.

## Development

Important: before you do any development, note that this software is licensed
under the GNU Affero General Public License v3.0. Any modification of the
software, or cloud use such as providing access through a graphical user
interface or MCP server, must comply with the
**[requirements of this license](https://choosealicense.com/licenses/agpl-3.0/)**.

### Install the development version

Use this if you want to modify the source or contribute:

```bash
git clone https://codeberg.org/osvik/persona-review.git
cd persona-review
npm install
npm run build
npm run review -- --install-browsers
```

`npm install` pulls the dependencies; `npm run build` compiles TypeScript to
`dist/` and marks the CLI executable; `npm run review -- --install-browsers`
downloads the browser for the local Playwright dependency.

After [setting your API key](#configure-the-llm-provider), try a review.

```bash
npm run review -- https://example.org/
```

### Build it

```bash
npm run typecheck    # type-check without emitting
npm run build        # compile to dist/
npm run review -- <url>   # run the compiled CLI
```

### Tests

```bash
npm test             # deterministic, offline unit/agent/server/adapter tests
npm run test:watch   # same suite in watch mode
npm run test:coverage
npm run test:browser # Playwright browser integration tests (needs Chromium)
npm run typecheck    # also type-checks test/ and test/helpers/
```

Test conventions:

- `npm test` runs `test/*.test.ts` only. It needs no API keys, no network,
  and no Chromium, and it never touches your real `~/.persona-review` files.
  File and environment changes use temporary directories and restored env
  vars from `test/helpers/`.
- Agent tests inject `FakeModelClient` and `FakeBrowserSession` (no LLM or
  browser); server tests start `createApp()` on an ephemeral loopback port
  with fake dependencies; LLM adapter tests inject fake `fetch`/SDK clients.
- CLI smoke tests spawn the CLI entrypoint in a subprocess with an isolated
  temporary `HOME` and no provider API keys.
- `npm run test:browser` runs the Playwright safety tests in
  `test/integration/` against a local `node:http` fixture server. It needs
  Chromium for the bundled Playwright version (`npx playwright install
  chromium`, or `npm run review -- --install-browsers`). If Chromium is
  unavailable the tests skip with a clear message. They are not part of
  `npm test` and run locally, not in CI.
- CI runs on Codeberg Forgejo Actions (`.forgejo/workflows/ci.yml`) on Node 22
  and the current LTS Node image: `npm ci`, `npm run typecheck`, `npm test`,
  and `npm run build`.

## Architecture

### How a review works

1. Playwright opens the public URL in Chromium without a visible browser
   window. It waits for network activity to settle and allows extra time
   after `DOMContentLoaded` so the interface can finish loading.
2. It captures the accessibility tree (a structured view of page content
   and controls), the page language (`<html lang>`) and a JPEG screenshot
   of the top of the page.
3. The AI uses the persona’s goals to decide whether to scroll, click or
   type. After each action it observes the page again. By default each
   screenshot covers only the visible area. Use `--full-page-snapshot`
   to send the entire page on each turn.
4. The persona gives its assessment at the end of the review. Follow-up
   questions reuse the browser session, page state and conversation history.

### Components

```
┌─────────────────┐   ┌─────────────────┐   ┌─────────────────┐
│  Web UI         │   │  TUI            │   │  CLI            │
│  (browser)      │   │  (--ui / --tui) │   │  (persona-      │
└────────┬────────┘   └────────┬────────┘   │   review)       │
         │                     │            └────────┬────────┘
         ▼                     │                     │
┌─────────────────┐            │                     │
│  HTTP server    │            │                     │
│  (server.ts)    │            │                     │
└────────┬────────┘            │                     │
         │                     │                     │
         └──────────┬──────────┴─────────────────────┘
                    │
                    ▼
         ┌──────────────────┐        ┌──────────────┐
         │  Playwright      │  ───▶  │  Target URL  │
         │  headless        │        │  (public     │
         │  Chromium        │  ◀──   │   page)      │
         └──────────────────┘        └──────────────┘
                    │ persona + snapshot
                    ▼
         ┌─────────────────┐        ┌──────────────────────────┐
         │  LLM provider   │  ◀──▶  │  Anthropic / OpenAI /    │
         │  adapter        │        │  Google Gemini API       │
         └─────────────────┘        └──────────────────────────┘
```

A browser-based review interface is included in this project. It serves the
static `public/` app and uses `src/server.ts` to run the review backend.

### Entry points

| Entry point                     | Status  | How to run                                              |
| ------------------------------- | ------- | ------------------------------------------------------- |
| **CLI** (`persona-review`)      | ✅ done | `npx persona-review <url>` or `npm run review -- <url>` |
| **TUI** (`persona-review --ui`) | ✅ done | `npx persona-review --ui` or `npm run review -- --ui`   |
| **Web UI** (`persona-review --web`) | ✅ done | `npx persona-review --web` or `npm run review -- --web` |

### Source layout

```
src/
  agent.ts        # PersonaConversation orchestration, review loop, REPL turns,
                  #   provider/model selection, action caps, and submit cap.
  browser.ts      # Playwright browser session: open, observe, scroll, click,
                  #   type, close; blocks submits, downloads, and cross-page
                  #   navigation unless enabled.
  cli.ts          # CLI entry: persona loading, provider key checks,
                  #   --allow-submit consent, JSON/prose output, REPL,
                  #   browser installation, and process dispatch.
  cli-args.ts     # Pure CLI argument parsing, defaults resolution, and
                  #   flag-conflict validation.
  cli-format.ts   # Pure CLI output formatting: help, status, persona list,
                  #   prose feedback, usage lines, consent banner.
  numeric.ts      # Shared strict decimal parsers for CLI and TUI inputs.
  cost.ts         # Per-provider/model pricing and CostTracker cap enforcement.
  defaults.ts     # User defaults file creation/loading and option validation.
  keys.ts         # API key lookup: environment variables and ~/.persona-review/keys.yaml.
  persona.ts      # Persona Zod schema + YAML loader/listing helpers.
  review.ts       # Feedback/follow-up schemas, tool schemas, and system prompt
                  #   builder including conditional submission policy.
  server.ts       # Express app factory (createApp) and entrypoint: REST API
                  #   routes (/api/config, /api/review/*), static files, sessions.
  submit-data.ts  # Test-identity Zod schema + loader; resolves first_name to
                  #   the persona's name when YAML leaves it null.
  user-config.ts  # Cross-platform paths for ~/.persona-review resources.
  llm/
    types.ts      # Shared provider-neutral message, tool, usage, and client
                  #   interfaces.
    anthropic.ts  # Anthropic Messages adapter.
    google.ts     # Google Gemini generateContent adapter.
    openai.ts     # OpenAI Responses API adapter.
  tui/
    index.tsx     # TUI entry: mounts the Ink app, wires CLI options.
    app.tsx       # Top-level Ink component: routing between screens.
    state.ts      # TUI state store: form fields, review status, settings.
    theme.ts      # Color definitions shared across TUI components.
    validate.ts   # TUI-specific input validation helpers.
    components/
      CostLine.tsx   # Cost display component during/following review.
      Feedback.tsx   # Rendered persona feedback output.
      KeyHint.tsx    # Keyboard shortcut hint bar.
      StatusLog.tsx  # Live status lines during review execution.
    screens/
      apiKeys.tsx          # API key management screen.
      form.tsx             # Main URL/persona/device input form.
      personaInspector.tsx # Raw YAML persona file viewer.
      personaList.tsx      # Persona library browser with descriptions.
      repl.tsx             # Follow-up chat screen.
      review.tsx           # Running review progress and results display.
      settings.tsx         # Provider/model/toggles/settings screen.
      submitConsent.tsx    # --allow-submit consent prompt screen.
personas/
  *.yaml          # 12 archetype files; keep personal copies in ~/.persona-review/personas/
submit-data.yaml  # Default shared test identity template for --allow-submit
                  #   copy it and pass the copy with --submit-data
public/
  index.html      # Web UI entry point.
  index.js        # Frontend JavaScript: UI logic, API calls, polling, PDF export.
  index.css       # Stylesheet (Stripe-inspired design theme).
.env              # Local environment variables (PORT, API keys) — not committed.
.env.example      # Template documenting available env vars.
scripts/
  build.mjs       # Build script: runs tsc to compile src/ to dist/.
  run-tests.mjs   # Cross-platform test launcher (unit: test/*.test.ts;
                  #   --browser: test/integration/**/*.test.ts).
test/
  *.test.ts       # Offline default suite (cost, data, CLI, agent, server, LLM).
  helpers/        # Temp workspaces, env isolation, fixtures, fakes.
  integration/    # Playwright + local fixture server browser safety tests.
.forgejo/
  workflows/ci.yml # Codeberg Forgejo Actions CI (Node 22 + current LTS).
package.json      # Package metadata, CLI bin, npm scripts, dependencies.
tsconfig.json     # TypeScript compiler settings.
LICENSE           # GNU Affero General Public License v3.0.
```

### About the TUI

The TUI is built with **[Ink](https://github.com/vadimdemedes/ink) 5.2.1** (React for
terminals) and **React 18.3.1**. Each screen in `src/tui/screens/` is an Ink
component rendered to a `<Box>`-based layout; state flows through a plain
`zustand`-style store in `state.ts`. The [ink-select-input](https://github.com/vadimdemedes/ink-select-input)
and [ink-text-input](https://github.com/vadimdemedes/ink-text-input) packages
handle menus and masked text fields. Components use Ink's `useInput` hook for
custom keybindings and `useStdin` / `useStdout` for raw terminal access. The
TUI is launched by `cli.ts` when `--ui` or `--tui` is passed — it delegates to
`tui/index.tsx` which mounts the Ink app, then falls back to the CLI review
path on exit.

The terminal interface supports the full review workflow, including model
selection, key editing and persona inspection. A viewer for past runs is
still planned. It depends on adding run logging to the CLI first.
