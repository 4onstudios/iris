import puppeteer from "puppeteer";

//creating a class to manage the browsing activities and how it will be handled

class BrowserManager {
  static instance;
  static initPromise = null; // shared promise so concurrent callers all await the same init
  browser = null;

  static async getInstance() {
    if (!BrowserManager.initPromise) {
      BrowserManager.initPromise = (async () => {
        BrowserManager.instance = new BrowserManager();
        await BrowserManager.instance.init();
      })().catch((err) => {
        // Reset so the next caller can attempt initialization again
        BrowserManager.initPromise = null;
        BrowserManager.instance = null;
        throw err;
      });
    }
    await BrowserManager.initPromise;
    return BrowserManager.instance;
  }

  async init() {
    //we are going into the browser and creating a new instance from here.
    this.browser = await puppeteer.launch({
      // Running in headless mode puppetter so it will not open a visible browser window
      //works behind the sence and no need for user interaction with it
      headless: "new",
      //these arguments are for security reasons
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });
  }

  async newPage() {
    //before create a new page we need to verify of the browser instance is available first
    //because  a page cannot be created without no browser instance.
    //if there is none the we return a new page from the browser instance created
    if (!this.browser) {
      throw new Error("No Browser instance was found!");
    }
    return this.browser.newPage();
  }

  //another method of this class to  close the browser instance
  //after browsing activities are complete.
  async close() {
    if (!this.browser) {
      return;
    }
    try {
      await this.browser.close();
    } catch (err) {
      // Ignore errors from browsers that are already closed
    } finally {
      this.browser = null;
      BrowserManager.instance = null;
      BrowserManager.initPromise = null;
    }
  }
}

export default BrowserManager;
