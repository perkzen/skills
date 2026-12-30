---
name: pr
description: Opens a pull request, or rewrites an existing one's description, with a body a human can review fast. Use before `gh pr create`, or when the user asks to open a PR or to write or update a PR description.
---

# Pull request

The body tells a reviewer what the diff can't: why the change exists, its shape, proof that it works, and what could go wrong.

```markdown
<Why: one or two sentences from the ticket, spec or request, with the link.>

## The shape of the change

<diagram, diff sketch or tree>

## Evidence

- **Tests:** <the command and its result line>
- **Screenshots:** <before/after table>, or "no visible change: <why>"
- **Before / After:** <output, or the test that failed and now passes>

## Merge danger

**Door:** <one-way or two-way>, <one line why>
**Blast radius:** <who or what breaks if this is wrong>

## Deliberately left out

- <what a reviewer would expect and won't find, and why>
```

The repo's own rules win. Read its `AGENTS.md` or `CLAUDE.md`, contributing guide and PR template first. If it has a template, fill that in and fit the parts above into it.

Keep the prose brief and use the repo's own words for things. Drop any line or section with nothing real in it.

## Why

Comes from the **primary source**: the linked ticket, the spec, or the request that started the work. The diff shows what changed, never why. If you have no source, ask the user.

In a public repo, leave out private links, customer names and internal details.

## The shape of the change

Pick the smallest view that makes the key point clear. A one-line change needs none, and more than two is rarely useful.

| The change is | Show |
| --- | --- |
| a decision rule, or a flow that branches | Mermaid `flowchart` |
| logic or a state machine | pseudocode |
| what a request does, in order | call tree |
| a table, an API or a key type | its schema or contract |
| where a UI piece sits | component tree |
| a refactor | shallow file tree |

When a flow changes, draw two charts, **Before** then **After**, stacked. Take the before from the base branch's code, not from memory.

Use a `diff` block when a few lines change among lines that stay:

```diff
 checkout(cart)
   reserve stock
+  apply discount code
   charge card
   send receipt
```

If most lines would be `+`, show the new block without markers.

- Keep code block lines under 70 characters, or GitHub makes the reader scroll sideways.
- Put names in the block and the explanation in a sentence next to it.
- In Mermaid, name nodes `a1`, `a2` and put the words in a quoted label: `a1["Charge (retry)"]`. A node named `end` or an unquoted bracket breaks the whole chart.

## Evidence

Only what you ran or saw, with its output. Say plainly what you didn't check and how the reviewer can.

- **Tests:** run the ones that cover the changed files, and name the tests you added with what each one pins. If a suite wasn't run, say so.
- **Screenshots:** for every change a user can see. Follow [screenshots.md](screenshots.md).
- **Before / After:** for a bug fix, the test or command that failed before and passes now.

## Merge danger

**Door:** a two-way door can be undone by a revert. A one-way door can't: a database migration, deleted or rewritten data, a published package version, a public API others already use, sent messages, infrastructure applied on merge. For a one-way door, say how to recover.

**Blast radius:** what breaks if the change is wrong, in a few words: checkout, every signed-in page, one admin screen.

Add a line for anything the repo needs before or after the merge, such as a version bump, a new environment variable or a deploy order.

## Deliberately left out

The part of the ticket left for later, a doc not updated, a test not written, a follow-up already filed.

## Publish

1. **Check the branch.** Read the whole diff against the base branch. It holds only this change, everything is committed, and there are no secrets or leftover debug code. If you're on the default branch, make a new one first.
2. **Write the body** to a file outside the repo.
3. **New PR:** push the branch, then run `gh pr create --base <base> --title "<the outcome in one line>" --body-file <file>`. Match the title style of the repo's recent PRs.
   **Existing PR:** start from the live body (`gh pr view <n> --json body -q .body`), because bots and people may have edited it. Rewrite your sections, keep blocks added by others word for word, then run `gh pr edit <n> --body-file <file>`.
4. **Read it back** on GitHub. Done when every chart draws, every image loads and no `<placeholder>` is left.

Give the user the PR link and anything you couldn't verify.
