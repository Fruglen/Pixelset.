import Script from "next/script";
import { parseCustomCode, reactAttrs } from "@/lib/custom-code";

// Website batch 2 (W58): renders the owner's custom header or footer code on
// the public site. Scripts go through next/script so they run once and keep
// working after in-site navigation; meta and link tags are placed by React.
export function CustomCode({ code, place }: { code: string; place: "head" | "footer" }) {
  const nodes = parseCustomCode(code);
  if (nodes.length === 0) return null;
  return (
    <>
      {nodes.map((n, i) => {
        const key = `${place}-${i}`;
        switch (n.type) {
          case "meta":
            return <meta key={key} {...reactAttrs(n.attrs)} />;
          case "link":
            return <link key={key} {...reactAttrs(n.attrs)} />;
          case "style":
            return <style key={key} dangerouslySetInnerHTML={{ __html: n.content }} />;
          case "noscript":
            return <noscript key={key} dangerouslySetInnerHTML={{ __html: n.content }} />;
          case "script": {
            const attrs = reactAttrs(n.attrs);
            const id = typeof attrs.id === "string" ? attrs.id : `pxs-code-${key}`;
            const { src, async: _a, defer: _d, ...rest } = attrs as Record<string, string | boolean>;
            void _a;
            void _d;
            return typeof src === "string" ? (
              <Script key={key} id={id} src={src} strategy="afterInteractive" {...rest} />
            ) : (
              <Script key={key} id={id} strategy="afterInteractive" {...rest} dangerouslySetInnerHTML={{ __html: n.content }} />
            );
          }
          case "html":
            return <div key={key} data-custom-code={place} dangerouslySetInnerHTML={{ __html: n.content }} />;
        }
      })}
    </>
  );
}
