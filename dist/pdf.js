/** Turns a report page into a PDF file, using Playwright's Chromium (an optional peer dependency). */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
/** Writes `<name>.pdf` next to the given HTML report and returns its path. */
export async function htmlToPdf(htmlPath, pdfPath = htmlPath.replace(/\.html?$/i, "") + ".pdf") {
    let pw;
    try {
        pw = await import("playwright");
    }
    catch {
        try {
            pw = await import("@playwright/test");
        }
        catch {
            throw new Error('PDF output needs Playwright. Install it with: npm install --save-dev playwright && npx playwright install chromium');
        }
    }
    const browser = await (pw.chromium ?? pw.default.chromium).launch();
    try {
        const page = await browser.newPage();
        await page.emulateMedia({ media: "print", colorScheme: "light" });
        await page.goto(pathToFileURL(resolve(htmlPath)).href);
        await page.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)");
        await page.pdf({
            path: pdfPath, format: "A4", scale: 0.8, printBackground: true, margin: { top: "14mm", bottom: "16mm", left: "10mm", right: "10mm" },
            displayHeaderFooter: true, headerTemplate: "<span></span>",
            footerTemplate: '<div style="width:100%;font-size:8px;color:#777;text-align:center">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
        });
    }
    finally {
        await browser.close();
    }
    return pdfPath;
}
