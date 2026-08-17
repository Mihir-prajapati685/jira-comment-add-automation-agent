const { execSync } = require("child_process");

const PROJECT_PATH = process.env.PROJECT_PATH || process.cwd();

function getGitDiff() {
  try {
    const options = { encoding: "utf-8", cwd: PROJECT_PATH };
    const staged = execSync("git diff --cached", options);
    const unstaged = execSync("git diff", options);
    const combined = (staged + unstaged).trim();
    if (!combined) return null;
    return combined;
  } catch (error) {
    throw new Error(`Git diff failed: ${error.message}`);
  }
}

function getTicketFromBranch() {
  try {
    const branch = execSync("git rev-parse --abbrev-ref HEAD", {
      encoding: "utf-8",
      cwd: PROJECT_PATH
    }).trim();
    const match = branch.match(/([A-Z]+-\d+)/);
    if (!match) return null;
    return match[1];
  } catch (error) {
    throw new Error(`Could not read branch name: ${error.message}`);
  }
}

function getRecentCommits(count = 5) {
  try {
    return execSync(`git log --oneline -${count}`, {
      encoding: "utf-8",
      cwd: PROJECT_PATH
    }).trim();
  } catch (error) {
    throw new Error(`Could not read git log: ${error.message}`);
  }
}

module.exports = { getGitDiff, getTicketFromBranch, getRecentCommits };