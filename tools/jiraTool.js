const axios = require("axios");

/**
 * Creates the Basic Auth header from env variables
 */
function getAuthHeader() {
  const auth = Buffer.from(
    `${process.env.JIRA_EMAIL}:${process.env.JIRA_API_TOKEN}`
  ).toString("base64");
  return `Basic ${auth}`;
}

/**
 * Fetch all Jira tickets assigned to you (or all open tickets)
 */
async function getJiraTickets() {
  const response = await axios.get(
    `https://${process.env.JIRA_DOMAIN}.atlassian.net/rest/api/3/search`,
    {
      headers: {
        Authorization: getAuthHeader(),
        "Content-Type": "application/json",
      },
      params: {
        // Fetch issues assigned to you in your project
        jql: `assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC`,
        maxResults: 10,
        fields: "summary,status,description,comment",
      },
    }
  );

  return response.data;
}

/**
 * Fetch a single Jira ticket by ID
 * @param {string} ticketId - e.g. "GK-123"
 */
async function getJiraTicket(ticketId) {
  const response = await axios.get(
    `https://${process.env.JIRA_DOMAIN}.atlassian.net/rest/api/3/issue/${ticketId}`,
    {
      headers: {
        Authorization: getAuthHeader(),
        "Content-Type": "application/json",
      },
    }
  );

  return response.data;
}

/**
 * Add a work-progress comment to a Jira ticket
 * @param {string} ticketId - e.g. "GK-123"
 * @param {string} summary - AI-generated work summary text
 */
async function addJiraComment(ticketId, summary) {
  // Jira uses Atlassian Document Format (ADF) for comments
  const body = {
    body: {
      type: "doc",
      version: 1,
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "🤖 AI Work Summary",
              marks: [{ type: "strong" }],
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: summary,
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: `Generated at: ${new Date().toLocaleString()}`,
              marks: [{ type: "em" }],
            },
          ],
        },
      ],
    },
  };

  const response = await axios.post(
    `https://${process.env.JIRA_DOMAIN}.atlassian.net/rest/api/3/issue/${ticketId}/comment`,
    body,
    {
      headers: {
        Authorization: getAuthHeader(),
        "Content-Type": "application/json",
      },
    }
  );

  return response.data;
}

/**
 * Update the description of a Jira ticket
 * @param {string} ticketId - e.g. "GK-123"
 * @param {string} summary - AI-generated work summary text
 */
async function updateJiraDescription(ticketId, summary) {
  const body = {
    fields: {
      description: {
        type: "doc",
        version: 1,
        content: [
          {
            type: "paragraph",
            content: [
              {
                type: "text",
                text: summary,
              },
            ],
          },
        ],
      },
    },
  };

  const response = await axios.put(
    `https://${process.env.JIRA_DOMAIN}.atlassian.net/rest/api/3/issue/${ticketId}`,
    body,
    {
      headers: {
        Authorization: getAuthHeader(),
        "Content-Type": "application/json",
      },
    }
  );

  return response.data;
}

module.exports = {
  getJiraTickets,
  getJiraTicket,
  addJiraComment,
  updateJiraDescription,
};