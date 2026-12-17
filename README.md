<img src="docs/banner.svg" alt="cua-decision · Pi and Cua Driver for macOS" width="100%" />

# cua-decision

[![Platform: macOS](https://img.shields.io/badge/platform-macOS-4b7948?logo=apple&logoColor=white)](https://cua.ai/docs/cua-driver) [![Node.js 22.18+](https://img.shields.io/badge/Node.js-22.18%2B-4b7948?logo=nodedotjs&logoColor=white)](https://nodejs.org/) [![Screenshots: opt-in](https://img.shields.io/badge/screenshots-opt--in-d76237)](#privacy-and-limits)

Give your agent a task in one macOS window. [Pi](https://github.com/earendil-works/pi) plans the steps once, Jev or Gemini Decision picks a control at each step, and [Cua Driver](https://cua.ai/docs/cua-driver) acts in the background.

**[Install](#install) · [Try it](#try-it) · [Choose a mode](#choose-a-mode) · [Skill reference](SKILL.md)**

## How it works

> Open Reports, click Show totals and check that the window says “Totals displayed”.

<img src="docs/demo.gif" alt="Illustrated run. The agent opens Reports, clicks Show totals and verifies that the window displays the expected label." width="100%" />

In this example, **Show totals** appears only after the first click. The runner reads the window again and uses the new button’s accessibility token. It stops as soon as it sees **Totals displayed**.

- **Pi plans** from the permitted action IDs. It cannot add controls or run desktop tools.
- **Jev or Gemini decides** which available control fits the current step. An uncertain choice can trigger a visual check if you allow screenshots.
- **Cua Driver acts** on the exact window and returns its new state. Only a match against the expected result sets `verified: true`.

## Install

1. Use **macOS** and **Node.js 22.18+** with native TypeScript support. Install [Cua Driver and its agent guide](https://github.com/trycua/cua/tree/main/libs/cua-driver/rust). Grant Accessibility for controls and Screen Recording if you need images.
2. Install both skills in the same skills directory. [ego-jev](https://github.com/ZephyrDeng/ego-jev) supplies the System One client. Skip the first command if you already have a compatible copy.

   ```bash
   npx skills add ZephyrDeng/ego-jev -g
   npx skills add ZephyrDeng/cua-decision -g
   ```

3. Set `ZENMUX_API_KEY` through your environment or secret manager. The runner uses [ZenMux](https://zenmux.ai) for step decisions.
4. If `pi` is on your `PATH`, check that `pi --list-models` shows the [required planner models](#which-models-does-pi-use). If Pi is absent, the calling agent supplies the plan.

<details>
<summary>Manual installation with the tested ego-jev version</summary>

These commands install the skills under `~/.agents/skills` and keep an existing ego-jev installation in place.

```bash
skills="$HOME/.agents/skills"
mkdir -p "$skills"
if [ ! -e "$skills/ego-jev" ]; then
  src=$(mktemp -d)
  git clone --depth 1 --branch v0.5.3 https://github.com/ZephyrDeng/ego-jev.git "$src/ego-jev" &&
    cp -R "$src/ego-jev/skills/ego-jev" "$skills/ego-jev"
fi
git clone https://github.com/ZephyrDeng/cua-decision.git "$skills/cua-decision"
```

Check the driver and confirm the client is present.

```bash
cua-driver status
cua-driver permissions status --json
test -f "$skills/ego-jev/scripts/jev-loop.ts"
```

</details>

## Try it

In Pi, run `/reload`. With Calculator open and cleared, try a short task that has an observable result.

```text
/skill:cua-decision In Calculator, enter 12 + 30 and verify 42. Use fast mode.
```

For direct CLI use, start with the [task JSON example](SKILL.md#run). Substitute your actual window and controls. Preview returns the proposed first action. Execution reads the window again and makes a fresh decision.

```bash
runner="$HOME/.agents/skills/cua-decision/scripts/run.mjs"
node "$runner" < task.json             # preview
node "$runner" --execute < task.json   # act and verify
```

## Choose a mode

| Mode | Best for | How it chooses a target |
| --- | --- | --- |
| **`hybrid`** (default) | A mix of standard and custom controls | Jev checks the accessibility tree first. With screenshots enabled, Gemini can help and Jev Box can locate an approved image region. |
| `fast` | Named buttons, fields and lists | Jev uses accessibility controls only. |
| `vision` | Controls that need visual context | Gemini compares the window screenshot with the available controls. Requires `screenshots: true`. |

## Privacy and limits

> [!IMPORTANT]
> **Screenshots are off by default.** Enabling them can send the entire target window to remote models, including unrelated messages and previously entered values.

Preview and execution can both incur model charges. Keep secrets out of the goal, expected label and control descriptions. Use local-only tools for confidential windows. Keep credentials, payments, deletion and external messages outside this loop.

## FAQ

### Which models does Pi use?

The runner uses provider-specific aliases. Check `pi --list-models` for the `magpie` provider and the following model IDs.

| Priority | Model | Thinking |
| --- | --- | --- |
| First | `auto/gpt-6.1-terra` | Medium for routine tasks, high for vision, custom points or four or more allowed actions |
| Fallback | `auto/deepseek-v4.1-flash` | High |

If Terra fails to return a valid plan, Pi tries DeepSeek once. If both fail or the planner explicitly declines, the runner stops before sending desktop input.

### What happens if a step fails?

A `handoff` can follow a successful click. Inspect the current window before trying again. The [result guide](SKILL.md#interpret-the-result) explains the trace and exit codes.

### Can I run the tests without a Mac or API key?

Yes. The tests use synthetic windows and simulated model responses. From a clean checkout with Node.js installed, run `node --test scripts/decision.test.mjs`.

## Related

- [ego-jev](https://github.com/ZephyrDeng/ego-jev) — browser automation in ego lite
- [Cua Driver](https://cua.ai/docs/cua-driver) — native window observation and input
- [TypeSafe Jev](https://docs.typesafe.ai/models) and [Gemini Decision](https://aistudio.google.com/docs/decisions-api) — model capabilities and question types
