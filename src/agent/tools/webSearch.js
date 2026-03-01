import { z } from "zod";
import BrowserManager from "../../library/BrowserManager.js";

/**
 * Web search tool using a search API
 * @param {Object} params
 * @param {string} params.query - Search query
 * @param {number} [params.maxResults=5] - Max results to return
 * @returns {Promise<Object>} Search results
 */

async function webSearch(query, engine = "duckduckgo", maxResults = 5) {
  //check incase there is not query then this tool shouldnt even be used
  if (!query) {
    await page.close();
  }
  //so now i am going to be using the BrowserManager class 
  //create an instance of the class
  const browserManager = await BrowserManager.getInstance();
  //the next to creating a new page to perform the search after creating the instance 
  //just like opening a browser and want to create a new tab for searching
  const page = await browserManager.newPage();

  //using duckduckgo search engine as our default and adding the query
  try {
    const url = engine === "duckduckgo"
      ? `https://duckduckgo.com/?q=${encodeURIComponent(query)}`
      : `https://bing.com/?q=${encodeURIComponent(query)}`;

    //this takes the url and loaded on the page as a request awaiting response/search results
    await page.goto(url, { waitUntil: "networkidle2" });

    //the result of the search
    const results = await page.evaluate((maxResults) => {
      //this is to return the first 5 results from the search 

      // and extract the title and link from the search results
      return Array.from(document.querySelectorAll("a"))
        .slice(0, maxResults)
        .map((a) => ({
          title: a.textContent,
          url: a.href
        }))
    }, maxResults);

    return results;

  } finally {
    await page.close();
  }
}

//this is the function that out webSearchTool will be calling
export async function searchWeb({ query, engine }) {
  try {
    //performs web search and returns results, if failed it returns error
    const results = await webSearch(query, engine);

    return {
      success: true,
      results,
    };
  } catch (error) {
    return {
      success: false,
      error: error.message,
    }
  }
}

export const webSearchTool = {
  description: "Search the web for real-time information",
  parameters: z.object({
    query: z
      .string()
      .describe("The search query to look up on the web"),
    engine: z
      .enum(["duckduckgo", "duckduckgo"])
      .default("duckduckgo")
      .describe("Search engine to use"),
  }),
  execute: searchWeb,
}

export default webSearchTool;