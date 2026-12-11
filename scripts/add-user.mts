// Adds a person to the shared database, or changes their password / role (issue #38).
//
//   npm run add-user -- person@company.com commercial
//   npm run add-user -- store11055@company.com store 11055 "Abraj store"
//
// It asks for the password (not shown while typing). Changing a person signs them out.

import { openDb, saveUser, type Role } from "../lib/db.ts";

const [email, role, storeCode, name] = process.argv.slice(2);

if (!email || (role !== "commercial" && role !== "store") || (role === "store" && !storeCode)) {
  console.log(`Usage:
  npm run add-user -- <email> commercial
  npm run add-user -- <email> store <store code> ["store name"]`);
  process.exit(1);
}

function askHidden(question: string): Promise<string> {
  process.stdout.write(question);
  return new Promise((resolve) => {
    const stdin = process.stdin;
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let typed = "";
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          resolve(typed);
          return;
        }
        if (ch === "\u0003") process.exit(1); // Ctrl+C
        if (ch === "\u007f" || ch === "\b") typed = typed.slice(0, -1);
        else typed += ch;
      }
    };
    stdin.on("data", onData);
  });
}

const password = await askHidden("Password (at least 8 characters): ");
const again = await askHidden("Same password again: ");
if (password !== again) {
  console.log("The two passwords are different. Nothing was saved.");
  process.exit(1);
}

const file = process.env.DATABASE_FILE || "data/app.db";
try {
  const user = saveUser(openDb(file), { email, password, role: role as Role, storeCode, name });
  console.log(`Saved ${user.email} as ${user.role}${user.storeCode ? ` for store ${user.storeCode}` : ""} (${file}).`);
} catch (e) {
  console.log(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
