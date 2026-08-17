require("dotenv").config();

const express = require("express");
const OpenAI = require("openai");
const fs = require("fs");

const { getJiraTickets, getJiraTicket, addJiraComment } = require("./tools/jiraTool");
const { getGitDiff, getTicketFromBranch } = require("./tools/gitTool");
const { sanitizeDiff } = require("./tools/sanitizer");

const app = express();
app.use(express.json());

const systemPrompt = fs.readFileSync("./prompts/jiraPrompt.txt", "utf-8");

const client = new OpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: "https://api.groq.com/openai/v1",
});

// ─── Route: General AI Chat ──────────────────────────────────────────────────
app.post("/chat", async (req, res) => {
  try {
    const userMessage = req.body.message;

    // Simple keyword routing (your existing logic, improved)
    if (userMessage.toLowerCase().includes("jira")) {
      const jiraData = await getJiraTickets();
      return res.json({ jira: jiraData });
    }

    const response = await client.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userMessage },
      ],
    });

    res.json({ reply: response.choices[0].message.content });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
});

// ─── Route: Auto Summarize + Update Jira ────────────────────────────────────
/**
 * POST /summarize
 * Body: { ticketId: "GK-123" }   ← optional, auto-detects from branch if missing
 *
 * Reads git diff → sanitizes → AI summary → posts Jira comment
 */
app.post("/summarize", async (req, res) => {
  try {
    // 1. Read git diff
    const rawDiff = getGitDiff();
    if (!rawDiff) {
      return res.status(400).json({ error: "No git changes found. Run: git add ." });
    }

    // 2. Sanitize
    const { sanitizedDiff, blockedFiles } = sanitizeDiff(rawDiff);

    // 3. Detect ticket (from body or branch name)
    const ticketId = req.body.ticketId || getTicketFromBranch();
    if (!ticketId) {
      return res.status(400).json({
        error: "No Jira ticket found. Pass ticketId in body or use branch like feature/GK-123",
      });
    }

    // 4. AI summary
    const aiResponse = await client.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: `Analyze this git diff and create a Jira work summary:\n\n${sanitizedDiff}`,
        },
      ],
      temperature: 0.3,
      max_tokens: 400,
    });

    const summary = aiResponse.choices[0].message.content.trim();

    // 5. Post to Jira (if not dry-run)
    const dryRun = req.body.dryRun === true;
    if (!dryRun) {
      await addJiraComment(ticketId, summary);
    }

    res.json({
      ticketId,
      summary,
      blockedFiles,
      jiraUpdated: !dryRun,
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
});

// ─── Route: Just get summary (no Jira update) ────────────────────────────────
app.get("/diff-summary", async (req, res) => {
  try {
    const rawDiff = getGitDiff();
    if (!rawDiff) {
      return res.status(400).json({ error: "No changes found in git diff" });
    }

    const { sanitizedDiff, blockedFiles, wasModified } = sanitizeDiff(rawDiff);

    const aiResponse = await client.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: `Analyze this git diff:\n\n${sanitizedDiff}`,
        },
      ],
      temperature: 0.3,
      max_tokens: 400,
    });

    res.json({
      summary: aiResponse.choices[0].message.content.trim(),
      ticketDetected: getTicketFromBranch(),
      blockedFiles,
      secretsRedacted: wasModified,
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
});

app.listen(3000, () => {
  console.log("🤖 Agent server running on port 3000");
  console.log("   POST /chat          → AI chat");
  console.log("   POST /summarize     → Auto Jira update");
  console.log("   GET  /diff-summary  → Preview summary only");
});