/**
 * agent.js — Developer Productivity Automation Agent
 *
 * Full Workflow:
 * 1. Read git diff
 * 2. Sanitize (remove secrets)
 * 3. Detect Jira ticket from branch name
 * 4. AI generates work summary
 * 5. Update Jira with the summary
 *
 * Usage:
 *   node agent.js              → full auto mode
 *   node agent.js --dry-run    → preview summary, no Jira update
 *   node agent.js --ticket GK-123  → override ticket ID
 */

require("dotenv").config();
const OpenAI = require("openai");
const fs = require("fs");
const path = require("path");

const { getGitDiff, getTicketFromBranch, getRecentCommits } = require("./tools/gitTool");
const { sanitizeDiff } = require("./tools/sanitizer");
const { getJiraTicket, addJiraComment } = require("./tools/jiraTool");

// ─── Config ──────────────────────────────────────────────────────────────────

const client = new OpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: "https://api.groq.com/openai/v1",
});

const systemPrompt = fs.readFileSync(
  path.join(__dirname, "./prompts/jiraPrompt.txt"),
  "utf-8"
);

// Parse CLI flags
const args = process.argv.slice(2);
const isDryRun = args.includes("--dry-run");
const ticketOverride = args.includes("--ticket")
  ? args[args.indexOf("--ticket") + 1]
  : null;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function log(emoji, message) {
  console.log(`${emoji}  ${message}`);
}

function error(message) {
  console.error(`❌  ${message}`);
}

// ─── Step 1: Read Git Diff ───────────────────────────────────────────────────

async function readDiff() {
  log("📂", "Reading git diff...");

  const rawDiff = getGitDiff();

  if (!rawDiff) {
    log("⚠️", "No changes detected in git diff. Stage your files first:");
    log("  ", "git add .");
    process.exit(0);
  }

  log("✅", `Git diff read (${rawDiff.length} chars)`);
  return rawDiff;
}

// ─── Step 2: Sanitize Diff ───────────────────────────────────────────────────

async function sanitize(rawDiff) {
  log("🔒", "Sanitizing diff (removing secrets)...");

  const result = sanitizeDiff(rawDiff);

  if (result.blockedFiles > 0) {
    log("🚫", `Blocked ${result.blockedFiles} sensitive file(s) from AI context`);
  }

  if (result.wasModified) {
    log("🔐", "Secrets detected and REDACTED before sending to AI");
  } else {
    log("✅", "No secrets detected — diff is clean");
  }

  return result.sanitizedDiff;
}

// ─── Step 3: Detect Ticket ───────────────────────────────────────────────────

async function detectTicket() {
  if (ticketOverride) {
    log("🎯", `Using ticket from CLI flag: ${ticketOverride}`);
    return ticketOverride;
  }

  log("🔍", "Detecting Jira ticket from branch name...");
  const ticket = getTicketFromBranch();

  if (!ticket) {
    log("⚠️", "No ticket ID found in branch name.");
    log("  ", "Branch format expected: feature/GK-123-description");
    log("  ", "Use: node agent.js --ticket GK-123 to set manually");
    process.exit(1);
  }

  log("✅", `Ticket detected: ${ticket}`);
  return ticket;
}

// ─── Step 4: AI Summary ──────────────────────────────────────────────────────

async function generateSummary(sanitizedDiff, ticketId) {
  log("🤖", "Sending diff to AI for work summary...");

  const response = await client.chat.completions.create({
    model: "llama-3.3-70b-versatile",
    messages: [
      {
        role: "system",
        content: systemPrompt,
      },
      {
        role: "user",
        content: `Jira Ticket: ${ticketId}\n\nPlease analyze this git diff and create a professional work progress update for this ticket:\n\n${sanitizedDiff}`,
      },
    ],
    temperature: 0.3, // Lower = more consistent, professional output
    max_tokens: 500,
  });

  const summary = response.choices[0].message.content.trim();
  log("✅", "AI summary generated");
  return summary;
}

// ─── Step 5: Verify Ticket Exists ────────────────────────────────────────────

async function verifyTicket(ticketId) {
  log("🔍", `Verifying ticket ${ticketId} exists in Jira...`);
  try {
    const ticket = await getJiraTicket(ticketId);
    log("✅", `Found: "${ticket.fields.summary}"`);
    return ticket;
  } catch (err) {
    error(`Ticket ${ticketId} not found or access denied`);
    error(err.response?.data?.errorMessages?.join(", ") || err.message);
    process.exit(1);
  }
}

// ─── Step 6: Update Jira ────────────────────────────────────────────────────

async function updateJira(ticketId, summary) {
  if (isDryRun) {
    log("🧪", "DRY RUN — Jira not updated. Summary preview:");
    console.log("\n" + "─".repeat(50));
    console.log(summary);
    console.log("─".repeat(50) + "\n");
    return;
  }

  log("📝", `Adding comment to ${ticketId} in Jira...`);
  await addJiraComment(ticketId, summary);
  log("✅", `Jira ticket ${ticketId} updated successfully!`);
}

// ─── Main Orchestrator ───────────────────────────────────────────────────────

async function main() {
  console.log("\n🚀 Developer Productivity Agent Starting...\n");

  try {
    // Step 1: Git diff
    const rawDiff = await readDiff();

    // Step 2: Sanitize
    const safeDiff = await sanitize(rawDiff);

    // Step 3: Detect ticket
    const ticketId = await detectTicket();

    // Step 4: AI summary (ticket ID passed so it appears in output)
    const summary = await generateSummary(safeDiff, ticketId);

    // Step 5: Verify ticket
    await verifyTicket(ticketId);

    // Step 6: Update Jira
    await updateJira(ticketId, summary);

    console.log("\n✨ Agent workflow complete!\n");

    // Print summary regardless
    if (!isDryRun) {
      console.log("📋 Work summary posted:\n");
      console.log(summary);
      console.log();
    }

  } catch (err) {
    error("Unexpected error: " + err.message);
    if (process.env.DEBUG) {
      console.error(err.stack);
    }
    process.exit(1);
  }
}

main();