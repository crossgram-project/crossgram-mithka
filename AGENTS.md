# Repository instructions

- Use `master` as the default branch.
- Use UTF-8 for every source file.
- Keep patches semantic and idempotent against current `iebb/mithka` master.
- Preserve Mithka's native TDLib patches, then apply `crossgram-tdlib` after them.
- Add detailed unit tests and real-upstream E2E coverage for every feature.
- Commit messages use the form `scope: detail`.
- Develop in a dedicated worktree; test and merge through the locked main workspace.

