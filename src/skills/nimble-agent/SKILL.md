---
name: nimble-agent
description: Web scraping and data extraction using headless browser automation. This skill should be used when the user asks to "get data from a website","scrape a website", "extract product details", "compare prices across stores","pull data from Amazon or Walmart", "generate a web scraper", "build a data extraction pipeline", or mentions Nimble. Covers discovering existing extraction agents, running them interactively, generating scripts for large-scale extraction, and creating new custom agents.
---

# Nimble Agent - Web Scraping Skill

## Purpose

Extract data from websites using automated browser scraping when APIs are unavailable or real-time web data is needed.

## When to Use

- User asks to "search the web", "find information online", "scrape a website"
- Need real-time data from search engines (DuckDuckGo, Bing)
- Extract links, titles, and content from web pages
- Gather competitive intelligence or market research

## Core Principles

- **Always use webSearch tool** - Never manually construct URLs or use fetch
- **Close browser tabs** - Always clean up after scraping
- **Respect rate limits** - Don't spam requests
- **Handle errors gracefully** - Return clear error messages

## Instructions

### Step 1: Receive Query

When user asks to search or scrape:

1. Extract the search query from user message
2. Determine search engine (default: `duckduckgo`; supported: `duckduckgo`, `bing`)
3. Call `webSearch` tool

### Step 2: Execute Search

```javascript
webSearch({
  query: "user's search query",
  engine: "duckduckgo", // or "bing"
});
```
