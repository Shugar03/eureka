import { Icon } from "../Icon";

const marks: Record<string, string> = {
  openai: "openai", chatgpt: "openai", anthropic: "anthropic", gemini: "gemini",
  deepseek: "deepseek", openrouter: "openrouter", "opencode-go": "opencode", devin: "devin",
};

export function ProviderMark({ id, label = "" }: { id: string; label?: string }) {
  const mark = marks[id.toLowerCase()] ?? marks[label.toLowerCase()];
  return mark
    ? <span className="provider-mark" aria-hidden="true" style={{ maskImage: `url(/provider-marks/${mark}.svg)` }} />
    : <Icon name="robot" />;
}
