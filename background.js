/* =========================
   Message Listener
========================= */
chrome.runtime.onMessage.addListener(async (msg) => {
  if (msg.action !== "EXPORT_JIRA_BOARD") return;

  try {
    // 1️⃣ Get current tab URL
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true
    });

    if (!tab?.url) {
      console.error("No active tab URL found");
      return;
    }

    // 2️⃣ Extract boardId from URL
    // Example: /boards/2443
    const match = tab.url.match(/boards\/(\d+)/);

    if (!match) {
      console.error("Board ID not found in URL:", tab.url);
      return;
    }

    const boardId = match[1];

    // 3️⃣ Call Jira GraphQL with boardId
    const response = await fetch(
      "https://invocarecompass.atlassian.net/jsw2/graphql",
      {
        method: "POST",
        credentials: "include",
        headers: {
          "content-type": "application/json"
        },
        body: JSON.stringify({
          operationName: "SoftwareBoardScopeCriticalData",
          variables: {
            boardId: boardId
          },
          query: `
query SoftwareBoardScopeCriticalData($boardId: ID!) {
  boardScope(boardId: $boardId) {
    board {
      columns {
        id
        name
        columnStatus {
          status {
            category
          }
        }
        cards {
          id
          done
          parentId
          estimate {
            storyPoints
          }
          issue {
            key
            summary
            labels
            assignee {
              accountId
            }
            type {
              name
            }
          }
          priority {
            name
          }
        }
      }
      assignees {
        accountId
        displayName
      }
    }
    issueParents {
      id
      key
      summary
    }
    sprints {
      name
      startDate
      endDate
    }
  }
}
`
        })
      }
    );

    const json = await response.json();

    if (!json?.data?.boardScope) {
      console.error("Invalid Jira GraphQL response", json);
      return;
    }

    const rows = extractRows(json.data.boardScope);
    exportToJson(rows);

  } catch (err) {
    console.error("Jira export failed:", err);
  }
});

/* =========================
   DATA EXTRACTION
========================= */
function extractRows(scope) {
  const columns = scope.board.columns || [];
  const assignees = scope.board.assignees || [];
  const parents = scope.issueParents || [];
  const sprint = scope.sprints?.[0] || {};

  const assigneeMap = Object.fromEntries(
    assignees.map(a => [a.accountId, a.displayName])
  );

  const parentMap = Object.fromEntries(
    parents.map(p => [p.id, p])
  );

  const rows = [];

  columns.forEach(column => {
    (column.cards || []).forEach(card => {
      const issue = card.issue || {};
      const parent = parentMap[card.parentId];

      rows.push({
        "Issue Key": issue.key || "",
        "Summary": issue.summary || "",
        "Issue Type": issue.type?.name || "",
        "Epic Key": parent?.key || "",
        "Epic Summary": parent?.summary || "",
        "Status": column.name || "",
        "Status Category":
          column.columnStatus?.[0]?.status?.category || "",
        "Board Column": column.name || "",
        "Assignee":
          assigneeMap[issue.assignee?.accountId] || "",
        "Priority": card.priority?.name || "",
        "Story Points": card.estimate?.storyPoints ?? "",
        "Sprint Name": sprint.name || "",
        "Sprint Start": sprint.startDate || "",
        "Sprint End": sprint.endDate || "",
        "Done": Boolean(card.done)
      });
    });
  });

  return rows;
}

/* =========================
   JSON EXPORT (MV3 SAFE)
========================= */
function exportToJson(rows) {
  if (!rows.length) {
    console.warn("No issues found");
    return;
  }

  const jsonData = rows.map(row => ({
    "ItemId": row["Issue Key"] || "",
    "Item Name": row["Summary"] || "",
    "Description": "",
    "Project": "Sample Project",
    "Sprint": row["Sprint Name"] || "",
    "Assignee": row["Assignee"] || "",
    "Created by": row["Assignee"] || "",
    "Status": row["Status"] || "",
    "Priority": row["Priority"] || "",
    "Created On": "",
    "Estimation Points": row["Story Points"] ?? "",
    "Start Date": row["Sprint Start"] || "",
    "End Date": row["Sprint End"] || "",
    "Duration": "",
    "Completed On": row["Done"] ? new Date().toISOString() : "",
    "Epic": row["Epic Summary"] || "",
    "Tags": "",
    "Release": "",
    "Item Type": row["Issue Type"] || "",
    "ParentId": row["Epic Key"] || "",
    "Sprint Type": row["Done"]
      ? "Completed"
      : row["Sprint Name"]
      ? "Active"
      : "Backlog",
    "Comment": ""
  }));

  // ✅ Convert JSON → Base64 (MV3 compatible)
  const jsonString = JSON.stringify(jsonData, null, 2);
  const base64 = btoa(unescape(encodeURIComponent(jsonString)));

  const dataUrl = `data:application/json;base64,${base64}`;

  chrome.downloads.download({
    url: dataUrl,
    filename: "jira-board-to-zoho-json.json",
    saveAs: true
  });
}
