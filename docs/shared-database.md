# Shared database and logins (SQLite, on your own machine)

Issue #38, option C: the shared database is one SQLite file, `data/app.db`, on the machine that runs the app. It uses the SQLite built into Node, so there is nothing to install.

- **Off for now** (owner's choice, 11 Dec 2026): the app runs without login and keeps its data in each browser. To turn login and the shared database on, start the app with `npm run shared`.
- **On Vercel** (the live site): they are off. Vercel does not keep files, so the live site stays as before: no login, sample data, each browser keeps its own data.

Moving the app to a company server later (option A) needs no code change: run it there with `npm run shared`, and the database file lives on that server.

## First time

1. Add yourself as a commercial user (it asks for a password, which is not shown while you type):

   ```bash
   npm run add-user -- you@company.com commercial
   ```

2. Start the app with `npm run shared`, open http://localhost:3000 and sign in.
3. Upload the Excel file on the Vendors page. It is saved for everyone.
4. In Settings, set **Data as of** to the last day of sales in the file. Otherwise the upload date is used and the forecast comes out too low.

## Adding people

```bash
npm run add-user -- person@company.com commercial
npm run add-user -- store11055@company.com store 11055 "Abraj Avenue"
```

- The store code is the **Unit Code** in the file's unit-wise sheet.
- Running it again for the same email changes their password, role or store, and signs them out.
- Passwords need at least 8 characters. They are stored scrambled (scrypt), never as typed.

## Who sees what

The server checks every request (the routes in `app/api`):

| | Commercial | Store |
|---|---|---|
| Vendors, items, orders, settings pages | yes | no (sent to Store demand) |
| Full data file (costs, GP, vendors) | yes | no |
| Store view (items, vendors, qty sold, stock qty, its own store only) | not needed | yes |
| Store requests | every store, can also enter for a store | its own store only |
| Upload the data file | yes | no |
| Settings, open orders, order drafts (shared by the team) | yes | no |

Each change to settings, open orders or drafts is applied to the latest saved version, so a colleague's earlier change is kept. If the latest version can't be loaded (for example while the app is restarting), the change is not saved and the top bar says so: reload and try again. Two changes sent in the very same second can still overwrite each other.

The server builds the store view itself from the uploaded file, so costs, values and other stores' figures can't reach a store. It adds the growth % and the Ramadan / Hajj dates from Settings, so a store sees the same suggestions as the commercial team.

Store requests are saved as they are typed. Open pages fetch the latest requests when they open or when you come back to them.

The owner's local file in `public/demo` can't be downloaded while logins are on (`proxy.ts`).

The server also checks each upload before saving it: every item needs a code and a name, only the app's known columns are accepted, and an empty file is refused, so it can't wipe the saved data.

## Good to know

- `data/` is never committed (see `.gitignore`): it holds real company data and the users.
- To back up, copy `data/app.db` while the app is stopped.
- To use another file, set `DATABASE_FILE=/path/to/file.db` when starting the app and when running `add-user`.
- The connection is not encrypted (http). Use it only on a network you trust, never open to the internet, until it moves to a server with https.
- Other people can only reach the app while your laptop runs it, and only on the same network (or after it moves to a server).
