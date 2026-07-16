import { parseArgs } from "node:util";

/**
 * Staff account CLI: `pnpm create-staff <command> [flags]`.
 *
 *   add             --name "Full Name" --email a@b.com     (prompts for password, twice)
 *   reset-password  (--email a@b.com | --id 3)             (prompts for the new password, twice)
 *   disable         (--email a@b.com | --id 3)
 *   enable          (--email a@b.com | --id 3)
 *
 * The password is only ever read from a hidden interactive prompt — never a CLI flag — so it
 * can't leak into shell history. When stdin is not a TTY (piped), a plain line is read instead.
 */

// Non-TTY (piped) input: read all of stdin once, then hand out lines in order. A per-prompt
// readline interface would race on a piped stream, so buffer up front.
let pipedLines: string[] | null = null;
let pipedIndex = 0;

async function readPipedLine(question: string): Promise<string> {
  process.stdout.write(question);
  if (pipedLines === null) {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    pipedLines = Buffer.concat(chunks).toString("utf8").split(/\r?\n/);
  }
  const line = pipedLines[pipedIndex] ?? "";
  pipedIndex += 1;
  process.stdout.write("\n");
  return line;
}

function promptHidden(question: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) return readPipedLine(question);

  return new Promise((resolve) => {
    process.stdout.write(question);
    stdin.resume();
    stdin.setRawMode(true);
    stdin.setEncoding("utf8");
    let input = "";

    const onData = (char: string): void => {
      switch (char) {
        case "\n":
        case "\r":
        case "\u0004": // Ctrl-D (EOT)
          stdin.setRawMode(false);
          stdin.pause();
          stdin.removeListener("data", onData);
          process.stdout.write("\n");
          resolve(input);
          break;
        case "\u0003": // Ctrl-C
          process.stdout.write("\n");
          process.exit(1);
          break;
        case "\u007f": // DEL
        case "\b": // Backspace
          input = input.slice(0, -1);
          break;
        default:
          input += char;
      }
    };

    stdin.on("data", onData);
  });
}

async function promptNewPassword(): Promise<string> {
  const password = await promptHidden("New password: ");
  const confirm = await promptHidden("Confirm password: ");
  if (password !== confirm) throw new Error("Passwords do not match");
  return password;
}

async function resolveUserId(
  values: { email?: string; id?: string },
  findUserByEmail: (email: string) => Promise<{ id: number } | null>,
): Promise<number> {
  if (values.id !== undefined) {
    const id = Number(values.id);
    if (!Number.isInteger(id)) throw new Error(`Invalid --id: ${values.id}`);
    return id;
  }
  if (values.email !== undefined) {
    const user = await findUserByEmail(values.email.toLowerCase());
    if (!user) throw new Error(`No user with email ${values.email}`);
    return user.id;
  }
  throw new Error("Provide --email or --id");
}

async function run(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      name: { type: "string" },
      email: { type: "string" },
      id: { type: "string" },
    },
  });
  const command = positionals[0];

  const { createUser, resetPassword, setDisabled } = await import("../src/services/users.js");
  const { findUserByEmail } = await import("../src/repositories/users.js");

  switch (command) {
    case "add": {
      if (!values.name || !values.email) throw new Error("add requires --name and --email");
      const password = await promptNewPassword();
      const user = await createUser({ name: values.name, email: values.email, password });
      console.log(`Created user #${user.id} <${user.email}>`);
      break;
    }
    case "reset-password": {
      const id = await resolveUserId(values, findUserByEmail);
      const password = await promptNewPassword();
      await resetPassword(id, password);
      console.log(`Password reset for user #${id}`);
      break;
    }
    case "disable": {
      const id = await resolveUserId(values, findUserByEmail);
      await setDisabled(id, true);
      console.log(`Disabled user #${id}`);
      break;
    }
    case "enable": {
      const id = await resolveUserId(values, findUserByEmail);
      await setDisabled(id, false);
      console.log(`Enabled user #${id}`);
      break;
    }
    default:
      throw new Error(`Unknown command "${command ?? ""}". Use add | reset-password | disable | enable`);
  }
}

async function main(): Promise<void> {
  await import("dotenv/config");
  const { pool } = await import("../src/db/pool.js");
  try {
    await run();
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
