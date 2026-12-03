import { Icon } from "../Icon";

const marks: Record<string, string> = {
  openai: "openai", chatgpt: "openai", anthropic: "anthropic", gemini: "gemini",
  deepseek: "deepseek", openrouter: "openrouter", "opencode-go": "opencode", devin: "devin",
};

const agentImages: Record<string, string> = {
  antigravity: "antigravity.svg", codex: "codex.png", claude: "claude-code.png",
  devin: "devin-cli.svg", hermes: "hermes.png", openclaw: "openclaw.svg",
};

export function ProviderMark({ id, label = "" }: { id: string; label?: string }) {
  const image = agentImages[id.toLowerCase()];
  if (image) return <img className="provider-mark brand-image" alt="" src={`/provider-marks/${image}`} />;
  const mark = marks[id.toLowerCase()] ?? marks[label.toLowerCase()];
  return mark
    ? <span className="provider-mark" aria-hidden="true" style={{ maskImage: `url(/provider-marks/${mark}.svg)` }} />
    : <Icon name="robot" />;
}
