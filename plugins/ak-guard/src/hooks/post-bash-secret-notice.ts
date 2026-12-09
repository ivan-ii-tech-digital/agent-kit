// ak-guard hook check post-bash-secret-notice (hooks/main.mjs PostToolUse post-bash-secret-notice)
// event: PostToolUse matcher: Bash decisions: pass fails: open
// writes: none network: none switch: hooks.secretNotice
// Advise only: a secret shape (API key, token, JWT, PEM private key) in Bash output adds context; never blocks, stores nothing.

import { compact, hookMode, SECRET_RE, shellPwd, text, type Payload, type Result } from "../lib.ts";

export default function postBashSecretNotice(p: Payload): Result | undefined {
  if (hookMode("secretNotice", text(p.cwd) || shellPwd()).mode === "off") return;
  const r = p.tool_response;
  let out =
    r !== null && typeof r === "object" && !Array.isArray(r)
      ? [(r as Record<string, unknown>).stdout, (r as Record<string, unknown>).stderr].filter((v) => typeof v === "string").join("\n")
      : typeof r === "string"
        ? r
        : JSON.stringify(r ?? null);
  // Lockfile integrity hashes (npm sha512-…, go.sum h1:…) are dropped first: random base64 can hold a key shape.
  out = out.replace(/(sha[0-9]+-|h1:)[A-Za-z0-9+/]+=*/g, "");
  if (!SECRET_RE.test(out)) return;
  return {
    out: compact({
      hookSpecificOutput: {
        hookEventName: "PostToolUse",
        additionalContext:
          "[secret-notice] The output of this command looks like it holds a secret (API key, token, JWT or private key). Do not repeat, quote, store or commit the value, and do not pass it to another tool. Tell the user which command printed it so they can rotate it.",
      },
    }),
  };
}
