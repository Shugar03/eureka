import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { api } from "../../api";
import { InstalledAgents } from "./InstalledAgents";

it("distingue detectar de elegir: no abre un chat ni permite elegir un agente sin adaptador", async () => {
  vi.spyOn(api, "installedChatAgents").mockResolvedValue([
    { id: "antigravity", label: "Antigravity", installed: true, selectable: true, reason: "" },
    { id: "devin", label: "Devin CLI", installed: true, selectable: false, reason: "Pendiente de autorización" },
  ]);
  const select = vi.spyOn(api, "selectChatAgent").mockResolvedValue(undefined);
  const start = vi.spyOn(api, "startAgentChat");
  const selected = vi.fn();
  try {
    render(<InstalledAgents current={null} onSelected={selected} />);
    const use = await screen.findByRole("button", { name: "Usar Antigravity en el chat" });
    expect(use).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Usar Devin/ })).toBeNull();
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(use);
    expect(select).toHaveBeenCalledWith("antigravity", true);
    expect(selected).toHaveBeenCalledWith("antigravity");
    expect(start).not.toHaveBeenCalled();
  } finally { vi.restoreAllMocks(); }
});
