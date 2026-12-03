import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChatGptCard } from "./ChatGptCard";
import { api } from "../api";
import { invalidateCatalogs } from "../lib/teacherModel";

vi.mock("../api", () => ({
  CREDENTIALS_CHANGED: "eureka:credentials-changed",
  api: {
    chatgptStatus: vi.fn(),
    chatgptRegistrations: vi.fn(async () => []),
    chatgptConnect: vi.fn(),
    chatgptDisconnect: vi.fn(),
    chatgptModels: vi.fn(),
    selectTeacher: vi.fn(),
  },
}));

const connected = { provider_id: "openai", account_id: "acc-1", email: "ana@example.com", expires: 1_900_000_000_000 };

describe("ChatGptCard", () => {
  beforeEach(() => {
    invalidateCatalogs();
    vi.clearAllMocks();
  });

  it("offers to connect when no account is stored", async () => {
    vi.mocked(api.chatgptStatus).mockResolvedValue(null);
    const onChange = vi.fn();
    render(<ChatGptCard onChange={onChange} />);
    expect(await screen.findByRole("button", { name: "Conectar con ChatGPT" })).toBeInTheDocument();
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it("shows the email, never a token, when an account is connected", async () => {
    vi.mocked(api.chatgptStatus).mockResolvedValue(connected);
    const onChange = vi.fn();
    render(<ChatGptCard onChange={onChange} />);
    expect(await screen.findByTestId("chatgpt-account")).toHaveTextContent("ana@example.com");
    expect(onChange).toHaveBeenCalledWith(connected);
  });

  it("keeps the account on screen when disconnecting fails, because the tokens are still stored", async () => {
    vi.mocked(api.chatgptStatus).mockResolvedValue(connected);
    vi.mocked(api.chatgptDisconnect).mockRejectedValue(new Error("disco lleno"));
    const onChange = vi.fn();
    render(<ChatGptCard onChange={onChange} />);
    await screen.findByTestId("chatgpt-account");
    await userEvent.click(screen.getByRole("button", { name: "Desconectar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo desconectar: disco lleno");
    expect(screen.getByTestId("chatgpt-account")).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalledWith(null);
  });

  it("forgets the account once the disconnect succeeds", async () => {
    vi.mocked(api.chatgptStatus).mockResolvedValue(connected);
    vi.mocked(api.chatgptDisconnect).mockResolvedValue(undefined);
    const onChange = vi.fn();
    render(<ChatGptCard onChange={onChange} />);
    await screen.findByTestId("chatgpt-account");
    await userEvent.click(screen.getByRole("button", { name: "Desconectar" }));
    expect(await screen.findByRole("button", { name: "Conectar con ChatGPT" })).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("does not claim remote revocation after an offline sign-out", async () => {
    vi.mocked(api.chatgptStatus).mockResolvedValue(connected);
    vi.mocked(api.chatgptDisconnect).mockResolvedValue(false);
    render(<ChatGptCard onChange={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Desconectar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No se confirmó la revocación");
    expect(screen.queryByTestId("chatgpt-account")).toBeNull();
  });

  it("uses a model returned by the subscription without asking for an API key", async () => {
    vi.mocked(api.chatgptStatus).mockResolvedValue(connected);
    vi.mocked(api.chatgptModels).mockResolvedValue([{ id: "modelo-de-la-cuenta", context: 128000, tools: true }]);
    vi.mocked(api.selectTeacher).mockResolvedValue(undefined);
    render(<ChatGptCard onChange={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Ver modelos disponibles" }));
    await userEvent.click(await screen.findByRole("button", { name: "modelo-de-la-cuenta" }));
    expect(api.selectTeacher).toHaveBeenCalledWith({ provider_id: "openai", model: "modelo-de-la-cuenta", context_k: 128 });
    expect(await screen.findByRole("status")).toHaveTextContent("Tu profesor usa modelo-de-la-cuenta");
  });
});
