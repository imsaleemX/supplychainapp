# Agentic Engineering Day — Starter

Welcome. This repo is your starting point for today. By 18:30 it will be your own product, live on the internet, and you'll have built it by steering a coding agent rather than typing code yourself.

Keep this README open all afternoon. It has everything from this morning's session in one place: how your agent is set up, the build loop, ready-to-use prompts, the mistakes to avoid, and what to do if you finish early.

— Hadi

---

## Contents

1. [Get going in 15 minutes](#1-get-going-in-15-minutes)
2. [What's in this repo](#2-whats-in-this-repo)
3. [How your agent is set up](#3-how-your-agent-is-set-up)
4. [The build loop](#4-the-build-loop)
5. [Starter prompts](#5-starter-prompts)
6. [Where agents go wrong](#6-where-agents-go-wrong)
7. [When you're stuck](#7-when-youre-stuck)
8. [Stretch goals for early finishers](#8-stretch-goals-for-early-finishers)
9. [House rules](#9-house-rules)
10. [Using Codex or Cursor instead](#10-using-codex-or-cursor-instead)
11. [Words you'll hear today](#11-words-youll-hear-today)
12. [Command cheat sheet](#12-command-cheat-sheet)

---

## 1. Get going in 15 minutes

Your goal for the first slot is simple: **a live URL by 15:00**, even if it only shows this starter page.

1. **Make your own copy.** On this repo's GitHub page, click **Use this template → Create a new repository**. Name it after your product (for example `quote-compare`). Private is fine.
2. **Download it to your laptop:**

   ```bash
   gh repo clone <your-github-username>/<your-repo-name>
   cd <your-repo-name>
   ```

3. **Install and run it:**

   ```bash
   npm install
   npm run dev
   ```

   Open http://localhost:3000. You should see "Your product starts here." Stop it with `Ctrl+C`.
4. **Put it online:** go to [vercel.com/new](https://vercel.com/new), import your repo, click **Deploy**. After a minute or two you get a live URL. From now on, every merge into `main` updates it automatically.
5. **Start your agent** from inside the repo folder:

   ```bash
   claude
   ```

   Then try your first prompt: *"Explain this repo to me in 5 bullet points."*

---

## 2. What's in this repo

```text
AGENTS.md                  ← instructions every coding agent reads (edit "About this product")
CLAUDE.md                  ← Claude Code's instructions: imports AGENTS.md, adds Claude tips
.claude/
  settings.json            ← what the agent may do without asking you
  skills/ship/SKILL.md     ← the /ship skill: commit → push → pull request
  agents/reviewer.md       ← the reviewer subagent: reads your changes, never edits
docs/
  spec-template.md         ← one-page spec template for your MVP
.github/
  ISSUE_TEMPLATE/task.md   ← template for each task in your backlog
  pull_request_template.md ← checklist for every pull request
app/
  page.tsx                 ← your home page (replace it with your product)
  layout.tsx, globals.css  ← page frame and styles
.env.example               ← where secret keys go (copy to .env.local, never commit)
```

The app itself is **Next.js** (screens and server logic in one project), written in **TypeScript**, styled with **Tailwind CSS**, hosted on **Vercel**. You won't need to write any of it by hand.

---

## 3. How your agent is set up

A coding agent is a language model working in a loop: it reads your request, makes a plan, acts with tools (reads files, runs commands, edits code), looks at the result, and repeats until it thinks it's done. It is only as good as **what it knows about your project**, **what it's allowed to do**, and **how well you check its work**.

Claude Code gives you five ways to shape it. This repo already has one working example of each, except hooks.

| Layer | What it is | Where it lives | Use it for |
| --- | --- | --- | --- |
| **Project memory** | Instructions loaded at the start of every session | `AGENTS.md` (via `CLAUDE.md`) | Facts: stack, commands, conventions, what "done" means |
| **Permissions** | What the agent may do without asking you | `.claude/settings.json` | Pre-approve safe commands, block risky ones (like reading your keys) |
| **Skills** | A reusable procedure, loaded only when needed or called as `/name` | `.claude/skills/<name>/SKILL.md` | A checklist you'd otherwise paste again and again — e.g. `/ship` |
| **Subagents** | A specialist with its own context, instructions and limited tools; reports back a summary | `.claude/agents/<name>.md` | Side jobs that would clutter your main conversation — e.g. `reviewer` |
| **Hooks** | A command that runs automatically at a set moment, every time | `.claude/settings.json` | Rules that must never be skipped (e.g. auto-format after every edit) |

**Rules of thumb**

- **Fact → AGENTS.md. Procedure → skill. Separate job → subagent. Must always happen → hook.**
- **Keep AGENTS.md short.** It's loaded into every session and costs context. When a section turns into step-by-step instructions, move it into a skill.
- **Write precise descriptions.** The agent decides when to use a skill or subagent from its description alone.
- **One job per subagent**, with only the tools it needs. The reviewer can read, but it's told never to edit.
- **Let the agent write its own config, then read it.** "Create a project skill called `explain` that explains the last change in plain English." Then open the file and check it.
- **Use what's built in first:** plan mode, the bundled `/code-review` skill, and `/doctor` to check your setup.
- **Read every permission prompt.** Never approve a command you don't understand — ask the agent what it does first.

**Your hands-on task during the build:** add one rule of your own to `AGENTS.md`, and ask the agent to write one skill for a step you find yourself repeating.

---

## 4. The build loop

You work alone, but not without help: **one agent builds, a second agent reviews, and you decide.** Repeat this for every task in your backlog:

1. **Pick the next issue** and check it says what "done" looks like (acceptance criteria).
2. **Start fresh:** type `/clear` in Claude Code so the agent starts with an empty head.
3. **Plan first.** Ask for a plan and challenge it before any code is written (prompt 3 below). In Claude Code you can also press `Shift+Tab` to switch into plan mode.
4. **Let it build,** then **try it yourself** in the browser (`npm run dev`) against the acceptance criteria.
5. **Ship it:** type `/ship`. It creates a branch if needed, runs the checks, commits, pushes and opens a pull request. Vercel posts a preview link on the pull request.
6. **Get it reviewed:** "Ask the reviewer subagent to review pull request #N."
7. **Fix the "must fix" items, then merge** on GitHub (or `gh pr merge --squash --delete-branch`). Your live site updates by itself.
8. **Back to `main`:** `git switch main` and `git pull`, then the next issue.

Small tasks, one at a time, always checked. That's the whole method.

---

## 5. Starter prompts

Copy, paste and adapt. Replace anything in `<angle brackets>`.

**1. Write your spec (13:30)**

```text
I want to build <your idea in one sentence>. Interview me one question at a time to write a one-page spec using docs/spec-template.md: the user, the problem, the one core action, 3–5 user stories with Given/When/Then acceptance criteria, and what is out of scope for the MVP. Then save it as docs/spec.md and update the "About this product" section of AGENTS.md.
```

**2. Turn the spec into a backlog**

```text
Read docs/spec.md and create 5–8 GitHub issues with gh, in the order they should be built. Each must be small enough for one session and follow .github/ISSUE_TEMPLATE/task.md. Issue 1 is "Replace the starter home page with the product's first screen".
```

**3. Plan an issue (no code yet)**

```text
Read issue #<N> with gh. Propose a short plan: which files you'll change, what you'll build, and how I can check each acceptance criterion. Don't write any code until I say go.
```

**4. Build it**

```text
Go. Keep the change small and only do what issue #<N> asks. When you're done, run lint and build, then tell me in plain English what changed and how to test it.
```

**5. Ship and review**

```text
/ship
```

```text
Ask the reviewer subagent to review pull request #<N>.
```

**6. When something breaks**

```text
Here is the exact error: <paste it>. Explain what it means in plain English, then propose the smallest fix. Don't change anything else.
```

**7. Understand what was built**

```text
Explain how <feature> works in this codebase, as if I'm a manager, not a developer. Point me to the 2–3 files that matter.
```

**8. Make it look good (Build 3)**

```text
Improve the look of the home page: clean layout, consistent spacing, a clear call to action, works on mobile. Don't change any behaviour.
```

**9. Teach your agent something**

```text
Add a rule to the "How to work in this repo" section of AGENTS.md: <your rule>.
```

```text
Create a project skill in .claude/skills/<name>/SKILL.md that <describes a step you keep repeating>. Write a precise description so you know when to use it.
```

---

## 6. Where agents go wrong

| What happens | What you'll see | What to do |
| --- | --- | --- |
| It says it's done when it isn't | "All working!" but the page breaks | Always run it yourself against the acceptance criteria |
| It over-builds | Features and files nobody asked for | Plan first; keep issues small; say "only do what the issue asks" |
| It bends the tests | Test files edited so they pass | Check test changes in every diff; the reviewer is told to flag this |
| It drifts | Forgets earlier decisions in a long session | One issue per conversation; `/clear` between issues |
| It goes in circles | Same fix tried again and again | Stop it (`Esc`), paste the exact error, give a hint — or start fresh |
| It cuts security corners | API keys in code, unknown packages | House rules below; the reviewer checks for these |
| It's confidently wrong about Next.js | Old patterns that no longer work | `AGENTS.md` tells it to check the docs bundled in `node_modules` |

---

## 7. When you're stuck

**Ten-minute rule:** if you've been stuck for ten minutes, call me over.

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `gh` asks you to log in, or `git push` fails | GitHub CLI not connected | `gh auth login`, then `gh auth setup-git` |
| Vercel build fails | Something doesn't build, or a variable is missing | Ask the agent to run `npm run build` and fix it; add missing variables in Vercel → Settings → Environment Variables |
| Your change isn't on the live site | Not merged, or merged into the wrong branch | Check the pull request is merged into `main`; wait a minute; refresh |
| The agent keeps asking permission | Normal for new commands | Read it, then approve. Safe ones can be added to `.claude/settings.json` |
| `npm run dev` says the port is in use | It's already running in another terminal | Close the other terminal, or open the URL it shows |
| Odd errors on Windows | PowerShell and Bash differ | Tell the agent "I'm on Windows, using PowerShell" |
| Everything is a mess | It happens | `git switch main`, `git pull`, start a new branch for the issue |

---

## 8. Stretch goals for early finishers

Only once your core feature is live. Pick one.

**A. A database and user login (Supabase)**

1. Create a free project at [supabase.com](https://supabase.com).
2. Ask the agent: *"Add Supabase to this app: email login and one table for <your data>. Turn on row-level security so each user only sees their own rows. Tell me exactly what to set up in the Supabase dashboard."*
3. Put the project URL and anon key in `.env.local` and in Vercel's environment variables.

The one thing to understand: the anon key is public, so **row-level security** rules in the database are what keep each user's data private.

**B. An AI feature (an LLM call)**

1. Create an API key at [console.anthropic.com](https://console.anthropic.com) with a few dollars of prepaid credit (your Claude Pro subscription doesn't cover this).
2. Put it in `.env.local` as `ANTHROPIC_API_KEY`, and in Vercel's environment variables.
3. Ask the agent: *"Add a server-side route that calls the Anthropic API to <summarise / draft / classify> <what>. The key must never reach the browser."*

**C. A separate Python back end**

Create a second repo with a small FastAPI service (for example, one endpoint that does a calculation for your product), deploy it on [Render](https://render.com), and have your Next.js app call it over HTTP. Render's free tier goes to sleep when idle, so the first call can take about a minute.

**D. Two agents in parallel**

```bash
git worktree add ../<repo>-task2 -b <N>-<short-name>
cd ../<repo>-task2
claude
```

You now have a second copy of the repo on its own branch, so a second agent can work on another issue without colliding with the first.

**E. An automatic check on every pull request (CI)**

Ask the agent: *"Add a GitHub Actions workflow that runs `npm ci`, `npm run lint` and `npm run build` on every pull request."* From then on, every pull request shows a green tick or a red cross before you merge.

---

## 9. House rules

- **No confidential data** from your employer or clients — not in prompts, not in code. Use made-up sample data.
- **No secrets in code.** Keys go in `.env.local` (never committed) and in Vercel's settings.
- **Be able to explain everything you put live.** "The agent did it" is not an answer.

---

## 10. Using Codex or Cursor instead

Everything works the same, with three differences:

- Your agent reads `AGENTS.md` directly; `CLAUDE.md` and the `.claude/` folder are Claude-specific and are ignored.
- There's no `/ship` skill: ask in plain words — *"Run lint and build, commit, push, and open a pull request with gh that closes issue #N."*
- There's no reviewer subagent: open a **second, fresh session** and ask — *"Review pull request #N (run `gh pr diff N`). List bugs, security risks and anything that doesn't match the issue. Don't edit any files."*

---

## 11. Words you'll hear today

| Word | In plain English |
| --- | --- |
| **Repository (repo)** | The project folder, with its full history |
| **Commit** | A save point, with a note on what changed |
| **Branch** | A parallel draft, so `main` stays clean |
| **Pull request (PR)** | A change request: what changed, why, reviewed, then approved |
| **Merge** | The approved change goes into `main` |
| **Issue** | A task card in your backlog |
| **Worktree** | A second working copy, so two agents can work at once |
| **Deploy** | Put the latest version online |
| **CI / CD** | Automatic checks on every change / automatic release after merge |
| **Context** | What the agent has in mind right now; it fills up, so `/clear` between tasks |
| **MVP** | The smallest product that proves your idea is worth something |

---

## 12. Command cheat sheet

```bash
# Run the app locally
npm run dev

# Check before shipping
npm run lint
npm run build

# Where am I? What changed?
git status
git diff

# Back to a clean main
git switch main
git pull

# Issues and pull requests
gh issue list
gh issue view <N>
gh pr list
gh pr view <N> --web
gh pr merge <N> --squash --delete-branch
```

**Inside Claude Code**

| Type | To |
| --- | --- |
| `/clear` | Start a fresh conversation (do this between issues) |
| `/ship` | Commit, push and open a pull request |
| `Shift+Tab` | Switch modes, including plan mode |
| `Esc` | Stop the agent mid-task |
| `/doctor` | Check your setup |
| `/exit` | Leave Claude Code |

Have fun — and ship something.
