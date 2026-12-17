# cua-decision

An agent skill for operating one macOS app window. Give it a goal, a short list of permitted actions and a condition that proves the task is complete. For example, open Reports, click Show totals and check that the window displays a new status label.

[Pi](https://github.com/earendil-works/pi) plans the steps. Jev 1.16 or Gemini Decision 2 chooses an allowed control from the current window. [Cua Driver](https://cua.ai/docs/cua-driver) performs the action in the background and checks the result. The runner stops if it cannot identify the target or verify progress.

## Install

Use macOS with Node.js 22.18 or later and native TypeScript support. Install Cua Driver and its agent guide following the [driver instructions](https://github.com/trycua/cua/tree/main/libs/cua-driver/rust). Check `cua-driver status` and `cua-driver permissions status --json`. Accessibility is needed to control apps. Window images also require Screen Recording permission.

Install the skill alongside [ego-jev](https://github.com/ZephyrDeng/ego-jev/tree/v0.5.3/skills/ego-jev), which supplies the System One client. These commands leave an existing ego-jev installation in place.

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

Set `ZENMUX_API_KEY` through your environment or secret manager. The live runner calls [ZenMux](https://zenmux.ai) for step decisions. The [skill guide](SKILL.md) describes window selection, task JSON and result handling.

When `pi` is on `PATH`, its `magpie` provider must expose `auto/gpt-6.1-terra` or `auto/deepseek-v4.1-flash`. These are provider-specific aliases. Check with `pi --list-models`. The planner tries Terra at medium or high, then DeepSeek Flash at high on failure. If both fail, the run stops. Only when Pi is absent does the calling agent supply the plan directly.

## Use

In Pi, reload skills with `/reload`, then give the agent a bounded task such as this one.

```text
/skill:cua-decision In Calculator, use fast mode to enter 12 + 30 and check that the display reads 42. Keep screenshots off.
```

| Mode | What the model sees |
| --- | --- |
| `fast` | Jev sees the permitted controls that match the accessibility tree. |
| `hybrid` (default) | Jev goes first. With screenshots enabled, Gemini can resolve uncertainty and Jev Box can locate an approved custom-drawn target. |
| `vision` | Gemini uses the window screenshot and candidate controls. This requires explicit screenshot opt-in. |

## Privacy and limits

- Preview is the CLI default. `--execute` enables desktop input. Both modes can make billable model requests. The runner sends the goal, expected label and action descriptions to remote models. Keep sensitive data out of these fields.
- Screenshots are off by default. Enabling them can send the **entire target window** to remote models, including other messages and values already entered. Use local-only tools for confidential windows.
- The caller controls the allowed actions. Review them and the success condition before execution. Avoid credentials, destructive changes, payments and external messages. A handoff can follow partial execution. Check the window before trying again.
- The runner reports success only when the expected accessibility state is observed. It does not switch windows or take over the foreground.

## Test offline

```bash
node --test scripts/decision.test.mjs
```

The tests use synthetic windows and simulated model responses. They run from a clean checkout without credentials, sibling skills, Pi or Cua Driver.
