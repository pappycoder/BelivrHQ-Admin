/** Keep Node-only archive/cloud adapters out of browser and SSR client bundles. */
export async function loadBrowserExcelJS() {
  return (await import("exceljs/dist/exceljs.min.js")).default;
}
