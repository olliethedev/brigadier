# Contributing

Thanks for helping with Brigadier. Bugs, proposals and pull requests are all welcome.

## Build and run

You need a Mac with Apple silicon and the tools listed under
[Build from source](README.md#build-from-source) in the README. Then:

```sh
pnpm install
pnpm start      # builds the Rust crates and the app, and opens it
pnpm thread     # the chat on made-up data, no agent needed
```

`pnpm package` makes a signed-ad-hoc `Brigadier.app` in `out/`; computer use works only in that build.
`mobile/` is the iPhone app; `mobile/scripts/ios` makes its Xcode project.

[ARCHITECTURE.md](ARCHITECTURE.md) says where code goes and the few rules it follows.

## Before you push

CI runs these; run them first:

```sh
cargo fmt --all --check
cargo clippy --workspace -- -D warnings
pnpm typecheck
scripts/limits
```

`scripts/limits` checks file sizes (500 lines per Rust or TypeScript file), that colours and CSS
lengths come only from `app/ui/src/theme.css`, and your commit messages.

## Sending a change

1. For anything bigger than a small fix, open a [proposal](https://github.com/syncra-studio/brigadier/issues/new/choose)
   first and agree on the problem before writing code. Bugs go in a bug report, reproduced on the latest `main`.
2. Fork, branch from `main`, and keep each pull request to one change.
3. Write each commit message as one plain line saying what Brigadier now does, as `git log` shows,
   for example `Uninstall stops the daemon on Windows, deb and rpm`. No `Co-authored-by` or
   generated-with lines: `scripts/limits` fails on them.
4. Open the pull request against `main` and say how you checked it. For UI changes, add a screenshot.

## Security, conduct and license

- Report security problems privately, as [SECURITY.md](SECURITY.md) says, never in an issue.
- Everyone here follows the [Code of Conduct](CODE_OF_CONDUCT.md).
- Brigadier is under the [MIT License](LICENSE); by contributing you agree your work is too.
