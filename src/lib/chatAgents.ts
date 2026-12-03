import type { ChatAgent } from "../types";

const names: Record<ChatAgent, string> = { antigravity: "Antigravity", codex: "Codex CLI" };
export const agentName = (id: ChatAgent) => names[id];
