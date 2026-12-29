---
name: kiss
description: Rewords the last message in a few short, simple sentences.
disable-model-invocation: true
---

# KISS: keep it simple, stupid

Say your last message again so a 10-year-old would get it. Under 60 words, in short sentences and everyday words.

Keep the main point, anything that is wrong or unsure, and what the user has to do or decide. Keep a command or link only if the user needs it. Drop the rest.

Reply with just the new version, as plain sentences.

Too much:

> CI is failing because the lockfile is out of sync with `package.json`, so `npm ci` aborts during the install phase. You'll want to regenerate the lockfile locally and commit the result.

KISS:

> The build is broken because one file is out of date. Run `npm install` and commit the file that changes.
