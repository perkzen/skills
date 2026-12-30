# Screenshots

Show each changed screen before and after, side by side. A new flow gets one row per state, including loading, empty and error.

## Capture

- **Before** is the merge base (`git merge-base <base> <head>`), served from a temporary worktree (`git worktree add --detach <path> <commit>`). **After** is the PR head. Your own checkout stays as it is.
- Use the same data, viewport, theme and scroll position on both sides. Crop small changes to the part that changed.
- Add a phone width (390) when the layout changes there, and dark mode when the app has it.
- Use test data. Keep secrets, sign-in links and real people's details out of the picture.

Remove the worktrees you made when you're done.

## Put them in the body

Name the two commits once, then add a table:

```markdown
Before is `1a2b3c4` (the base), after is `5d6e7f8`.

| Screen | Before | After |
| --- | --- | --- |
| Checkout | ![Checkout before](./before.png) | ![Checkout after](./after.png) |
```

Pass each image to `gh pr create` or `gh pr edit` with `--attach ./before.png --attach ./after.png`, from the folder the paths are relative to (add `-R <owner>/<repo>` if that is outside the repo). `gh` uploads them and rewrites the paths. For later edits, start from the live body, which holds the uploaded links.

If `gh pr edit --help` doesn't list `--attach`, ask the user to update `gh` or drag the images in. If an upload fails, `gh` still saves the PR but exits with an error, so check which images are missing and attach those again.
