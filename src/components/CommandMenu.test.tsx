import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef, useState } from "react";
import { CommandMenu, type Command } from "./CommandMenu";

const setup = () => {
  const runs = { a: vi.fn(), b: vi.fn(), c: vi.fn() };
  const commands: Command[] = [
    { id: "a", label: "Nueva sesión", group: "Acciones", run: runs.a },
    { id: "b", label: "Abrir ajustes", group: "Acciones", run: runs.b },
    { id: "c", label: "Derivadas", group: "Sesiones", run: runs.c },
  ];
  const onClose = vi.fn();
  render(<CommandMenu commands={commands} onClose={onClose} />);
  return { runs, onClose, input: screen.getByRole("combobox", { name: "Buscar comando" }) };
};

describe("CommandMenu", () => {
  it.each(["{Escape}", "click"])("keeps focus inside and restores it after %s", async (close) => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return <><button onClick={() => setOpen(true)}>Abrir</button>{open && <CommandMenu commands={[]} onClose={() => setOpen(false)} />}</>;
    }
    render(<Harness />);
    const trigger = screen.getByRole("button", { name: "Abrir" });
    vi.spyOn(trigger, "getClientRects").mockReturnValue([new DOMRect(0, 0, 44, 44)] as unknown as DOMRectList);
    await userEvent.click(trigger);
    const input = screen.getByRole("combobox");
    expect(trigger).toHaveAttribute("inert");
    expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
    await userEvent.tab();
    expect(input).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(input).toHaveFocus();
    if (close === "click") await userEvent.click(screen.getByTestId("cmd-backdrop"));
    else await userEvent.keyboard(close);
    expect(trigger).not.toHaveAttribute("inert");
    expect(trigger).toHaveFocus();
  });

  it.each(["hidden", "inert", "disabled", "no layout", "zero-size", "removed"])("uses the fallback when the opener is %s", async (unavailable) => {
    function Harness() {
      const [open, setOpen] = useState(false);
      const [opened, setOpened] = useState(false);
      const fallback = useRef<HTMLButtonElement>(null);
      return <>
        <button ref={fallback}>Volver</button>
        <div hidden={opened && unavailable === "hidden"} inert={opened && unavailable === "inert"}>
          {!(opened && unavailable === "removed") && (
            <button disabled={opened && unavailable === "disabled"} onClick={() => { setOpened(true); setOpen(true); }}>Abrir</button>
          )}
        </div>
        {open && <CommandMenu commands={[]} onClose={() => setOpen(false)} fallback={fallback} />}
      </>;
    }
    render(<Harness />);
    const trigger = screen.getByRole("button", { name: "Abrir" });
    const fallback = screen.getByRole("button", { name: "Volver" });
    const rects = [new DOMRect(0, 0, 44, 44)] as unknown as DOMRectList;
    vi.spyOn(fallback, "getClientRects").mockReturnValue(rects);
    if (unavailable !== "no layout") {
      vi.spyOn(trigger, "getClientRects").mockReturnValue(unavailable === "zero-size" ? [new DOMRect()] as unknown as DOMRectList : rects);
    }
    await userEvent.click(trigger);
    expect(screen.getByRole("combobox")).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(fallback).toHaveFocus();
  });

  it("focuses the input and groups results", () => {
    const { input } = setup();
    expect(input).toHaveFocus();
    expect(screen.getByText("Acciones")).toBeInTheDocument();
    expect(screen.getByText("Sesiones")).toBeInTheDocument();
  });

  it("restores focus to scrollable output without an explicit tabindex", async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return <div onKeyDown={(e) => {
        if (e.ctrlKey && e.key === "k") setOpen(true);
      }}>
        <pre data-testid="output" style={{ maxHeight: 32, overflow: "auto" }}>{"line\n".repeat(10)}</pre>
        {open && <CommandMenu commands={[]} onClose={() => setOpen(false)} />}
      </div>;
    }
    render(<Harness />);
    const output = screen.getByTestId("output");
    vi.spyOn(output, "getClientRects").mockReturnValue([new DOMRect(0, 0, 100, 32)] as unknown as DOMRectList);
    const focus = output.focus.bind(output);
    vi.spyOn(output, "focus").mockImplementation(() => {
      // jsdom doesn't implement Chromium's implicit focusability for scroll containers.
      output.tabIndex = -1;
      focus();
      output.removeAttribute("tabindex");
    });
    output.focus();
    expect(output).toHaveFocus();
    expect(output).not.toHaveAttribute("tabindex");
    await userEvent.keyboard("{Control>}k{/Control}");
    expect(screen.getByRole("combobox")).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(output).toHaveFocus();
    expect(output).not.toHaveAttribute("tabindex");
  });

  it("filters case-insensitively and runs the match with Enter", async () => {
    const { input, runs, onClose } = setup();
    await userEvent.type(input, "AJUS{Enter}");
    expect(runs.b).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalled();
  });

  it("moves the selection with the arrows and tracks aria-activedescendant", async () => {
    const { input, runs } = setup();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowUp}");
    expect(input).toHaveAttribute("aria-activedescendant", "cmd-b");
    expect(screen.getByRole("option", { name: "Abrir ajustes" })).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{Enter}");
    expect(runs.b).toHaveBeenCalledOnce();
  });

  it("clamps the selection at both ends", async () => {
    const { input } = setup();
    await userEvent.keyboard("{ArrowUp}");
    expect(input).toHaveAttribute("aria-activedescendant", "cmd-a");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
    expect(input).toHaveAttribute("aria-activedescendant", "cmd-c");
  });

  it("scrolls to keyboard-selected commands while focus stays in the combobox", async () => {
    const commands = Array.from({ length: 12 }, (_, i) => ({
      id: String(i), label: `Comando ${i}`, group: "Acciones", run: vi.fn(),
    }));
    render(<CommandMenu commands={commands} onClose={() => {}} />);
    const input = screen.getByRole("combobox");
    const last = screen.getByRole("option", { name: "Comando 11" });
    const scrollIntoView = vi.fn();
    Object.assign(last, { scrollIntoView });
    await userEvent.keyboard("{ArrowDown>11/}");
    expect(last).toHaveAttribute("aria-selected", "true");
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(input).toHaveFocus();
  });

  it("reveals and runs the first command after entering a broad filter from the bottom", async () => {
    const commands = Array.from({ length: 12 }, (_, i) => ({
      id: String(i), label: `Comando ${i}`, group: "Acciones", run: vi.fn(),
    }));
    render(<CommandMenu commands={commands} onClose={() => {}} />);
    const input = screen.getByRole("combobox");
    const first = screen.getByRole("option", { name: "Comando 0" });
    const scrollIntoView = vi.fn();
    Object.assign(first, { scrollIntoView });
    await userEvent.keyboard("{ArrowDown>11/}");
    expect(input).toHaveAttribute("aria-activedescendant", "cmd-11");
    expect(scrollIntoView).not.toHaveBeenCalled();
    await userEvent.type(input, "c");
    expect(screen.getAllByRole("option")).toHaveLength(12);
    expect(input).toHaveAttribute("aria-activedescendant", "cmd-0");
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    expect(input).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(commands[0].run).toHaveBeenCalledOnce();
  });

  it("shows an empty state and Enter does nothing", async () => {
    const { input, runs, onClose } = setup();
    await userEvent.type(input, "zzz{Enter}");
    expect(screen.getByText("Sin resultados")).toBeInTheDocument();
    expect(Object.values(runs).every((r) => r.mock.calls.length === 0)).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("closes with Escape and on a backdrop click, not on a dialog click", async () => {
    const { onClose, input } = setup();
    await userEvent.click(screen.getByRole("dialog"));
    expect(onClose).not.toHaveBeenCalled();
    expect(input).toHaveFocus(); // clicking inside keeps the keyboard working
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByTestId("cmd-backdrop"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("runs a command on click", async () => {
    const { runs } = setup();
    await userEvent.click(screen.getByRole("option", { name: "Derivadas" }));
    expect(runs.c).toHaveBeenCalledOnce();
  });

  it("trims the query and resets the selection when it changes", async () => {
    const { input } = setup();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(input).toHaveAttribute("aria-activedescendant", "cmd-c");
    await userEvent.type(input, "  sesión  ");
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(input).toHaveAttribute("aria-activedescendant", "cmd-a");
    expect(screen.queryByText("Sin resultados")).not.toBeInTheDocument();
  });

  it("marks only the active option and shows hints", () => {
    render(<CommandMenu commands={[{ id: "h", label: "Con atajo", group: "G", hint: "Ctrl N", run: () => {} }, { id: "n", label: "Sin atajo", group: "G", run: () => {} }]} onClose={() => {}} />);
    expect(screen.getByRole("option", { name: /Con atajo/ })).toHaveClass("is-active");
    expect(screen.getByRole("option", { name: "Sin atajo" })).not.toHaveClass("is-active");
    expect(screen.getByText("Ctrl N").tagName).toBe("KBD");
    expect(document.querySelectorAll("kbd")).toHaveLength(1);
    expect(screen.getAllByText("G")).toHaveLength(1); // one header per group
  });
});
