---
name: improve-architecture
description: Finds the shallow, tangled parts of a codebase and refactors them into deep modules, with tests, without stopping for approval.
disable-model-invocation: true
---

# Improve architecture

Find where the code is harder to work with than it needs to be, and fix it. The user gets finished commits, not a list of suggestions. Make the design decisions yourself and carry on; the limits below say what to leave alone.

**Behavior stays the same.** Callers may change how they call the code. Users and outside systems must not notice.

## Words

- **Module:** anything with an interface and an implementation: a function, a class, a package.
- **Interface:** everything a caller has to know: types, call order, errors, config.
- **Deep:** a lot of behavior behind a small interface. **Shallow:** the interface is nearly as complex as what it hides.
- **Seam:** the place where an interface lives, and where one implementation can be swapped for another.
- **Deletion test:** imagine the module gone. If its complexity vanishes, it was a pass-through: inline it. If the complexity comes back in every caller, the module earns its place.

## 1. Get a safe start

- Read `AGENTS.md` or `CLAUDE.md`, the glossary (`GLOSSARY.md` or `CONTEXT.md`) and the decision records (`docs/adr/`). Name things the way they do. A recorded decision stands.
- Work on a new branch. If there are uncommitted changes, use a separate worktree next to the project and leave them as they are.
- Run the tests, type check and linter, and write down the result. This is the **baseline**. Failures already there aren't yours to fix, but don't add any.

Done when you're on your own branch with a baseline. If nothing in the project can be run, stop and tell the user: without checks this isn't safe.

## 2. Find the friction

If the user named an area, look there. Otherwise start with the files that change most, because that's where a better shape pays off:

```bash
git log --since="6 months ago" --name-only --format= | sort | uniq -c | sort -rn | head -40
```

In a small or new repo, just read it all.

Read that code and its callers, and look for:

- one idea spread over many small modules you have to jump between
- shallow modules and pass-throughs
- the same rule or sequence of calls repeated in several callers
- modules that reach into each other's internals
- small functions split out for testing, while the bugs live in how they're combined
- code that can't be tested without mocking its own insides

Write each candidate down as: files, the friction, the fix, and how many callers get simpler. Use the deletion test on each.

## 3. Choose

Take the candidates where the evidence is strong: you can point at the callers that get simpler or the knowledge that ends up in one place. Do up to three, best first, unless the user gave another number. A few similar lines in two places, or a matter of taste, isn't strong. If nothing is strong, say so and change nothing.

**Leave alone, and mention at the end,** anything that would change:

- a public API, a published package, a CLI, or a URL others use
- a database schema, stored data, or a message or file format
- sign-in, permissions, payments (prices and discounts included) or encryption, unless tests cover the behavior you'd move, either already or because you can pin all of it first
- a recorded decision, or generated and vendored code

## 4. Fix them, one at a time

1. **Pin the behavior.** If tests don't cover what you're about to move, add tests for what it does today, edge cases and errors included, and see them pass on the old code. Commit them on their own. Found a bug? Keep it as it is and report it.
2. **Design the interface twice.** Before editing, write out two really different ones in your working notes, each with the code a caller would write. Pick the one that leaves callers knowing less.
3. **Move the code.** Put the behavior behind the new interface, switch every caller, and delete the old path. No leftover wrappers or re-exports. Entry points that something outside the repo may call stay, even if they are now one line.
4. **Add a seam only when two things use it,** such as a real payment provider and a fake one in tests. Databases and files with a good local stand-in don't need one.
5. **Move the tests to the new interface.** Test results, not internals. Delete an old test only when a new one covers the same behavior.
6. **Run the baseline checks again,** then commit this one refactor with a message that says what got simpler.

Done when the checks match the baseline or better, a search finds no use of the old path, and callers know less than before. If a refactor can't get there, or only moves the complexity somewhere else, undo it and take the next candidate.

## 5. Check the whole thing

Read the full diff against the starting commit as a reviewer who didn't write it, or give it to a fresh subagent if you have one. Look for changed behavior: errors, order of side effects, defaults, logging, timing, and work that used to happen in one transaction. Fix what you find and run every check once more.

## 6. Tell the user

Keep it short:

- the branch, the worktree path if you made one, and one line per refactor: what was hard before, what is simple now
- the checks you ran, with results next to the baseline
- bugs you found and kept, and strong candidates you left alone, with the reason

Leave the branch local unless the user asked for a push or a pull request.
