import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const outputDir = path.resolve(process.cwd(), "media");
const baseUrl = "http://127.0.0.1:3000";
const viewport = { width: 1440, height: 900 };

const reportPayload = {
  analysis: {
    documents: [
      {
        id: "doc-1",
        text: "The new dashboard loads fast and looks sharp.",
        sentiment: { score: 3, comparative: 0.6, label: "positive" },
        keywords: ["dashboard", "loads", "fast", "sharp"],
        topicId: 0,
      },
      {
        id: "doc-2",
        text: "Response times are terrible after the last deploy.",
        sentiment: { score: -3, comparative: -0.6, label: "negative" },
        keywords: ["response", "times", "terrible", "deploy"],
        topicId: 1,
      },
      {
        id: "doc-3",
        text: "Support resolved my ticket quickly, solid experience.",
        sentiment: { score: 2, comparative: 0.4, label: "positive" },
        keywords: ["support", "ticket", "quickly", "experience"],
        topicId: 0,
      },
      {
        id: "doc-4",
        text: "The pricing page is confusing and feels incomplete.",
        sentiment: { score: -2, comparative: -0.4, label: "negative" },
        keywords: ["pricing", "page", "confusing", "incomplete"],
        topicId: 1,
      },
      {
        id: "doc-5",
        text: "Onboarding emails are helpful and well-timed.",
        sentiment: { score: 2, comparative: 0.4, label: "positive" },
        keywords: ["onboarding", "emails", "helpful", "timed"],
        topicId: 0,
      },
    ],
    topics: [
      {
        id: 0,
        label: "Experience",
        topTerms: ["dashboard", "support", "onboarding"],
        docCount: 3,
      },
      {
        id: 1,
        label: "Friction",
        topTerms: ["response", "pricing", "deploy"],
        docCount: 2,
      },
    ],
    summary: { total: 5, positive: 3, neutral: 0, negative: 2 },
  },
  generatedAt: new Date().toISOString(),
};

const reportHash = Buffer.from(JSON.stringify(reportPayload)).toString("base64");

fs.mkdirSync(outputDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport });

await page.goto(baseUrl, { waitUntil: "networkidle" });
await page.getByRole("button", { name: "Run analysis" }).click();
await page
  .getByText("The new dashboard loads fast and looks sharp.")
  .waitFor({ timeout: 15000 });
await page.waitForTimeout(1000);
await page.screenshot({ path: path.join(outputDir, "home-1440x900.png") });

await page.goto(`${baseUrl}/auth`, { waitUntil: "networkidle" });
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(outputDir, "auth-1440x900.png") });

await page.goto(`${baseUrl}/report#data=${reportHash}`, { waitUntil: "networkidle" });
await page.getByText("Snapshot").waitFor({ timeout: 15000 });
await page.waitForTimeout(1000);
await page.screenshot({ path: path.join(outputDir, "report-1440x900.png") });

await browser.close();
