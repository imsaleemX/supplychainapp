---
name: ship
description: Commit, push and open a pull request for the GitHub issue currently being worked on. Use when the user says "ship it", "open a PR" or "/ship".
---

# Ship the current issue

Follow these steps in order. Stop and tell the user if any step fails.

1. **Find the issue.** If you don't know which GitHub issue this work is for, ask for its number. Read it with `gh issue view <number>`.
2. **Check the branch.** Run `git status`. If the current branch is `main`, create a branch first: `git switch -c <number>-<short-slug>` (for example `3-add-booking-form`).
3. **Check quality.** Run `npm run lint` and `npm run build`. If either fails, fix the problem or report it. Do not open a pull request with a failing build.
4. **Commit.** Stage the changes with `git add -A` and commit with a short message in this form: `feat: <what changed> (#<number>)`. Use `fix:` instead of `feat:` for bug fixes.
5. **Push.** Run `git push -u origin HEAD`.
6. **Open the pull request** with `gh pr create`, using:
   - title: the commit message
   - body:

     ```
     Closes #<number>

     ## What changed
     <2–4 plain-language bullets>

     ## How to test
     <the steps to check each acceptance criterion>
     ```

7. **Report back** with the pull request URL, and suggest: "Ask the reviewer subagent to review this pull request before merging."
