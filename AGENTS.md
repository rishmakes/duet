# Duet

An opinionated, free-to-use desktop design app (open source under GPL 3 or later) where a designer and an AI work on the same canvas. Read `README.md` for what exists, `docs/principles.md` for why, and `scratch/plan.md` for what to do next (`docs/next-steps.md` is from October and old).

## Run it

```sh
npm install
npm run tauri dev          # the app
npm test                   # front end tests
npx tsc --noEmit           # type check
cargo test --manifest-path src-tauri/Cargo.toml    # history and file tests
```

Restart `tauri dev` after installing a new npm package. Vite re-bundles dependencies mid-session and the open window can break until restarted.

## Handoff and plan

Private working notes live in `scratch/` (never committed): at the start of a session read `scratch/handoff.md`, then `scratch/plan.md`. After every finished step, and before the creator clears the session, overwrite both. Agents never call Claude: if stuck, write the problem in `plan.md` and tell the creator. One file each: no new dated handoff or plan docs, and none in `docs/`. Public plans still go on the GitHub issue.

## Layout

- `src/document/` the flat JSON document, geometry, and the file format (`serialize.ts`).
- `src/commands/` every change to a design. Pure functions, document in and document out.
- `src/state/store.ts` the one store: history timeline, selection, viewport, project.
- `src/canvas/` Canvas 2D renderer, pointer and keyboard handling, resize handles.
- `src/ui/` panels: layers, skills, properties, history strip, chat, toolbar.
- `src/ai/` agent runner, MCP responder, tools with permission rules, chat store, skills. Shipped skills are Markdown in `src/ai/skills/`.
- `src/project/` open, save, autosave, versions.
- `src-tauri/src/lib.rs` file access, bundled Git history (libgit2), user skills in `~/.duet/skills`.
- `src-tauri/src/ai.rs` local MCP server (127.0.0.1, token), and the runner for the user's agent tool.
- `mockups/` how the interface was thought through. `docs/` plans and decisions.
- `ref/` and `scratch/` stay on this machine, never committed. Their READMEs say how they are sorted; `scripts/ref-tidy` does the sorting.

## Project links

- Website (private repo `rishmakes/duet-site`, folder `~/Desktop/DEV/duet-site`): https://duet.noisyarchitects.org. Deploy with `npm run deploy` there. Update what works in `src/content/status.ts` after each version.
- The private part (private repo `rishmakes/duet-private`, folder `~/Desktop/DEV/duet-private`): research, plans and technology that are not released. Public issues say what a designer gets; how it works is written there. Never copy from it into this repo, its issues or its commits without the creator saying so.
- In-app feedback lands in a Google Sheet (id in `~/.duet-keys/feedback-sheet`). When the creator says "feedback", "red flag", or "I sent something", run `python3 scripts/feedback-pull/pull.py` first and read the new rows in `ref/feedback/`. Never ask him where the sheet is. Then search issues for each row before filing.
- Feedback form: https://forms.gle/Zs6s7bX6CpJigCCf6. Creator booking: https://cal.com/rishmakes/talk-duet.
- Release: push a tag like `v0.2.0`. GitHub Actions builds Mac and Windows installers into a draft release. Publish with `gh release edit <tag> --draft=false`. Not a pre-release: installed copies look for the latest release and offer it as an update. Releases are signed with Duet's own update key, `~/.duet-keys/duet-updater.key` (also the GitHub secret TAURI_SIGNING_PRIVATE_KEY). Lose it and installed copies can never update again.
- Licence: GPL-3.0-or-later. The name "Duet" and its icon are not covered. v0.1.0 was MIT; v0.2.0 to v0.28.0 were PolyForm Shield.
- Use the GitHub noreply email in this repo: `10191373+rishmakes@users.noreply.github.com`.
- The app id `com.justsourish.duet` in `src-tauri/tauri.conf.json` stays as it is after the move to `rishmakes`: changing it would cut installed copies off from their projects and settings.

## Rules

- One working branch: `next`. All work lands there; `main` holds only released work. Release: the creator tests on Windows from a test list, then `next` merges into `main` and is tagged.

- Every design change goes through a command in `src/commands/`. The interface and the AI use the same ones. Never edit the document any other way.
- Commands never mutate. Add a test when you add one.
- Permission levels (suggest, ask first, auto) are enforced in `src/ai/tools.ts`, not left to the agent.
- Designer language in the interface. No commit, tag, JSON or id in front of a designer.
- Only build and promise what is real. Half-built features stay out of the interface.
  - One exception, on the creator's word for a marketing reason (22 Nov 2026, #338): the Library (was Assets) keeps an Effects row in its tree, and picking it says "Effects are coming soon" until the first effect exists. No other "coming soon" without his word.
- Nothing copied from other design tools. Own icons, colours and code.
- Commits carry the author's identity only. No tool names or attribution lines.
- Every commit names its issue (`#123`). The same day, move that issue to "Built - not tested" on the board "Duet: where everything stands" (project 6).
- Where an issue stands is its board column only (Idea, Parked for now, Planned, In Progress, Built - not tested, Tested, Shipped). Parked for now means thought through, not built until a user asks. Labels say what kind of thing it is (bug, enhancement, Design, AI, Video, Photo, Files, Windows). Milestones are the initiatives it belongs to. Never use a label for status.
- The board never lies. Every move needs proof on the issue: In Progress says what is built and what is missing; Built - not tested names the commit; Tested has Antigravity's step-by-step report from Duet dev (a fail goes back to In Progress with the reason); Shipped means it is in a published release.
- Antigravity tests each fix step by step in Duet dev and posts its report on the issue. If it all passes, Claude closes the issue and moves it to Tested. The creator gives one-line verdicts from using Duet and can reopen anything.
- Tests in Duet dev never use the real mouse or keyboard. Drags go through the dev drag tools in `src/ai/builder.ts`: `dev_drag_clip` (move or trim a clip), `dev_drop_footage` (Media onto a track), `dev_drop_transition` (an Assets transition tile onto a cut, `hold` seconds to picture it mid-drag), `dev_drag_box` (pull a box over clips) and `dev_drag` (the canvas). A drag with no tool gets a new one there first.
- The day a release is published, everything in it moves from Tested to Shipped. Before each session, compare the board with the code and releases and fix any card in the wrong column.
- Words for status: "checks pass" (code tests only), "checked in Duet dev" (Antigravity used it), "tried by the creator". Never just "tested".
- Before opening an issue, search open and closed issues for a similar one (`gh issue list --state all --search "<words>"`). Never skip this. If one exists, comment there instead.
- No secrets in the repository. The agent token lives only in `~/.duet/session.json`.

## Branches (Rish, 23 Dec 2026): one rule for Claude, Antigravity and every agent

- **Normal work:** the agent works on `next`. Claude notes the start commit first (`git rev-parse HEAD`). One commit per issue, naming it. Claude reviews `git diff <start>..HEAD` and reverts if it is bad. Agents never push; Claude pushes after review.
- **Batch run** (Rish, 26 Dec 2026: a loop at any time of day, not only at night; never call it overnight): one branch `batch/<date>` from `next`, one commit per step, in order. Claude reviews it and merges it `--ff-only` when Rish has tried it and says OK. Then the branch is deleted, local and remote.
- No per-issue helper branches. No parallel worktrees: one agent in the repo at a time, and one on Duet dev at a time.

## If you are a helper agent

Some tasks are handed to a smaller, cheaper agent. If your task came from an issue comment titled "Task for a helper agent", these rules are yours.

- Do only what the task says. If something else looks wrong, write it in your report and leave it.
- Work on the branch the Branches section above names (`next`, or `batch/<date>` during a batch run). Never on `main`. Never push. Claude reviews your commit and pushes.
- Run `git config core.hooksPath .githooks` once. A check then runs before every save. If it refuses, fix the cause. Never skip it with `--no-verify`.
- Do not touch: `src-tauri/`, `src/project/`, `src/memory/`, `src/state/`, `src/document/serialize.ts`, `src/ai/tools.ts`, `.github/`, `.githooks/`, `AGENTS.md`, `LICENSE`, `package.json`. If the task seems to need one of them, stop and say so.
- No new packages. No renaming or moving files. No tidying code you were not asked to change.
- Match the code around you. Read the file before you change it.
- One save per task, with a message a designer would understand. Author identity only.
- Finish with a short report: the branch name, the files you changed, what you could not do, and the click list from the task so the creator can test.

## Working with the person who started this

- Short messages. One idea per line.
- Plan in chat before changing files. After the plan is agreed, work end to end.
- Research goes to Gemini, not here. Treat its answers as unverified until checked.
