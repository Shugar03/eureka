import { Children, isValidElement, type HTMLAttributes, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { parseConceptMapSpec, parsePlotSpec } from "../lib/visualSpecs";
import { PlotView } from "./visuals/PlotView";
import { ConceptMapView } from "./visuals/ConceptMapView";

type CodeProps = { className?: string; children?: ReactNode } & HTMLAttributes<HTMLElement>;

// Fences the visual engine speaks: eureka-plot and eureka-map carry a JSON spec.
// Anything that doesn't parse falls back to a normal code block (streaming-safe).
function fenceVisual(lang: string | undefined, text: string): ReactNode | null {
  if (lang !== "eureka-plot" && lang !== "eureka-map") return null;
  try {
    if (lang === "eureka-plot") {
      const spec = parsePlotSpec(text);
      return spec ? <PlotView spec={spec} /> : null;
    }
    const spec = parseConceptMapSpec(text);
    return spec ? <ConceptMapView spec={spec} /> : null;
  } catch {
    return null;
  }
}

const fenceLang = (className?: string, children?: ReactNode): { lang: string | undefined; text: string } => ({
  lang: /language-([\w-]+)/.exec(className ?? "")?.[1],
  text: String(children ?? ""),
});

function CodeBlock({ className, children, ...rest }: CodeProps) {
  const { lang, text } = fenceLang(className, children);
  return fenceVisual(lang, text) ?? (
    <code className={className} {...rest}>
      {children}
    </code>
  );
}

// A fence that became a visual shouldn't stay wrapped in <pre>: the child is
// the code element, so check its language class and render the visual instead.
function Pre({ children }: { children?: ReactNode }) {
  const only = Children.toArray(children)[0];
  if (isValidElement(only)) {
    const props = only.props as { className?: string; children?: ReactNode };
    const { lang, text } = fenceLang(props.className, props.children);
    const visual = fenceVisual(lang, text);
    if (visual) return <>{visual}</>;
  }
  return <pre>{children}</pre>;
}

export function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]} components={{ code: CodeBlock, pre: Pre }}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
