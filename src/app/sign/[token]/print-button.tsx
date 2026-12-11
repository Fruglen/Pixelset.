"use client";

// Print or save the agreement as a PDF with the browser's print dialog
// (the page has print styles: no buttons, no shadows).
export function PrintButton() {
  return (
    <button type="button" className="btn-secondary min-h-[44px] no-print" onClick={() => window.print()}>
      Print or save as PDF
    </button>
  );
}
