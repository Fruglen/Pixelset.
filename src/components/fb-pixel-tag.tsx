import Script from "next/script";
import { AnalyticsConsent, CookieNotice } from "./cookie-consent";

// Run 3 wave C (C3): Facebook Pixel for public gallery pages (/g, /gh). Only
// rendered when the photographer connected a Pixel ID in Client Gallery >
// Settings > Integrations; the ID is digits only, so nothing user-controlled
// reaches the inline script beyond a validated number.
export function FbPixelTag({ id }: { id: string }) {
  if (!/^\d{6,20}$/.test(id)) return null;
  // Plans build (P21): loads only after the visitor allows analytics cookies.
  return (
    <>
    <CookieNotice />
    <AnalyticsConsent>
    <Script id="fb-pixel-init" strategy="afterInteractive">
      {`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init',${JSON.stringify(id)});fbq('track','PageView');`}
    </Script>
    </AnalyticsConsent>
    </>
  );
}
