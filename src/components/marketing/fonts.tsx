/* Webfonts for the public pages only (the dashboard keeps its system stack).
   Loaded at runtime so a blocked font CDN never breaks the build; the CSS
   variables in .mkt fall back to Georgia / Helvetica. */
export function MarketingFonts() {
  return (
    <>
      <link rel="preconnect" href="https://fonts.googleapis.com" />
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link
        rel="stylesheet"
        href="https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400;0,500;1,400&family=Nunito+Sans:opsz,wght@6..12,400;6..12,600;6..12,700&display=swap"
      />
    </>
  );
}
