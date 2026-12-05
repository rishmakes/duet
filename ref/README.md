# ref

Private. Gitignored. Never leaves this machine.

Two folders, two lifespans:

    references/   durable. keep. this is memory.
    sessions/     history. dated screenshots of Duet, kept at least 6 months.

Plus one data folder:

    voice/        durable. the creator's own voice recordings and transcripts, for speech model tests and training. see voice/README.md.

## The rule

`references/` is memory. `sessions/` is history.

`references/` holds only material from outside Duet: design inspiration, competitor captures, reference art, video clips. Never a screenshot of Duet itself.

`sessions/` holds anything showing Duet: canvas bugs, UI states, chat captures, working tests. A file in `sessions/` shows what Duet looked like at one moment on one night. Reading it later as current is how you end up solving a problem that was already fixed three rounds ago, so always check its date.

`sessions/` is kept as history, by date (`sessions/<YYYY-MM-DD>/`), so a regression can be checked against how Duet looked back then. Keep at least 6 months. Up to about 1 GB is fine. Only days older than 6 months may be deleted, and only after showing the creator. Test stills (from the window recorder or `dev_look_at_window`) go here too, named after the task, such as `116-step4-cover.png`. Someday a local vision model can write a description for each picture, so the history can be searched by what it shows.

## Dropping things in

Drop files straight into `ref/`. No need to sort them by hand.

Then run:

    bash scripts/ref-tidy/tidy.sh          # dry run, shows the plan
    bash scripts/ref-tidy/tidy.sh --apply  # moves the files

Screenshots of Duet go to `sessions/<date>/` with a clean lowercase name. Outside reference files go to `references/`. Nothing is ever deleted, only moved.

## For agents

Read files here for context when pointed to. Never `git add` anything here except this README.
