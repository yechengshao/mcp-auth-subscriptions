# Directory submission drafts (spec 004, Phase 6)

**Status: draft, not submitted.** Nothing in this folder has been sent to Anthropic or OpenAI.
Prepared 2026-12-09 from the owner's request. Submission (S004) still needs owner approval
and the blockers below cleared.

## Files

- `listing.md`: shared listing copy, URLs, and the open owner decisions.
- `claude-connector.md`: Claude connector checklist and the tool table (titles and hints).
- `chatgpt-plugin.md`: ChatGPT plugin draft: manifest fields, five positive and three
  negative test cases, reviewer account requirements, and the annotation justification.

## Blockers before submitting

| Blocker | Owner | Notes |
|---|---|---|
| D002: name and publisher clearance | Owner | Still open. CIPO (Canada), all categories and statuses, 1865 to 2026-12-09: "Chartivex" 0 results and "Chartivx" 0 results (checked 2026-12-09). Web search found no use of "Chartivex". Similar "Chart" names exist (Chartix, Chartivate, Chartivio, ChartEx, and a UK CHARTSCRIBE application). WIPO Global Brand Database, brand name containing "chartivex": 0 results (checked 2026-12-09). Still to check: USPTO, BC Business Registry name search, and the Claude and ChatGPT directories. ChatGPT rejects an unverified or mismatched publisher identity. |
| D005: market data licensing | Owner | S004 depends on it. The live site already publishes with this open. |
| Production endpoint | Owner / engineering | `access.chartivex.market` currently serves the test stack, with live billing off. ChatGPT reviewers must reach a real endpoint, not a testing one. |
| Reviewer account | Owner | A demo account with no MFA, no extra sign-up steps, and an active paid or sandbox entitlement, that works from outside the company network. |
| ChatGPT walkthrough video | Owner | Needs recording. Also needed: a release-notes entry. |
| Test-case run | Owner | All eight test cases must pass on ChatGPT web and mobile before submitting. |
| Final approval | Owner | Required before S004. |

## Order of work

1. Owner decides D002 and D005 (or accepts the risk).
2. Engineering confirms the production endpoint and the reviewer account.
3. Owner records the walkthrough video. Screenshots are not required (checked 2026-12-09).
4. Run the eight ChatGPT test cases and the Claude tool checks on the real endpoint, and record the results.
5. Owner approves, then S004 runs.
