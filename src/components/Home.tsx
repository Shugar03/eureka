import { useEffect, useRef, useState } from "react";
import { StudyStats } from "./pomodoro/StudyStats";
import { TodayPanel } from "./TodayPanel";
import { SessionList } from "./SessionList";
import { TodayPlan } from "./TodayPlan";
import { TodayDashboard } from "./dashboard/TodayDashboard";
import { api, cardsApi, errorText } from "../api";
import type { ActionScreen, ChatAgent, DeckSummary, ExamSummary, SessionSummary } from "../types";
import { localDate } from "../lib/exam";
import { agentName } from "./settings/InstalledAgents";
import { greeting } from "../lib/workspace";
import { QuoteCard } from "./quotes/QuoteCard";
import { Icon, type IconName } from "./Icon";
import { AttachButton, AttachChips, FolderButton, MicButton, sharedFolderText, useAttachments } from "./chat/ChatTools";
import { composeMessage } from "../lib/attachments";
import { QuickSetup } from "./QuickSetup";
import { TeacherPicker } from "./chat/TeacherPicker";
import { NextClassCard } from "./routes/NextClassCard";

interface Props {
  desk?: boolean;
  sessions: SessionSummary[];
  onChanged: () => void;
  onOpen: (id: string) => void;
  onOpenSettings: () => void;
  onOpenExam?: (id: string) => void;
  onOpenDeck?: (id: string) => void;
  onOpenAgenda?: () => void;
  /** The learner's name (Mi espacio), for the greeting. */
  name?: string;
  onGo?: (to: "exams" | "cards" | "practice" | "library") => void;
  /** AC-112: where the plan for today sends the person. */
  onOpenScreen?: (s: ActionScreen) => void;
}

const QUICK: { to: "exams" | "cards" | "practice" | "library"; icon: IconName; title: string; text: string }[] = [
  { to: "practice", icon: "pencil", title: "Practicar", text: "Problemas con pistas y corrección." },
  { to: "cards", icon: "cards", title: "Repasar tarjetas", text: "Lo que toca hoy, a tu ritmo." },
  { to: "exams", icon: "target", title: "Preparar un examen", text: "Un plan hasta la fecha." },
  { to: "library", icon: "book", title: "Mis libros", text: "Subí un PDF y estudiá con él." },
];

const EXAMPLES = [
  "Por qué la derivada de eˣ es eˣ",
  "Cómo funciona la criptografía de clave pública",
  "Qué es la entropía en termodinámica",
];

export function Home({ desk = false, sessions, onChanged, onOpen, onOpenSettings, onOpenExam, onOpenDeck, onOpenAgenda, name = "", onGo, onOpenScreen }: Props) {
  const [draft, setDraft] = useState("");
  const [chatAgent, setChatAgent] = useState<ChatAgent | null>(null);
  const attach = useAttachments(!!chatAgent);
  const box = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [configured, setConfigured] = useState(true);
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);
  const [justConnected, setJustConnected] = useState(false);
  const now = new Date();
  const [dayOpen, showDay] = useState(false);
  const recent = sessions.filter(s => !s.archived).sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
  const [subjects, setSubjects] = useState<ExamSummary[]>([]);
  const [decks, setDecks] = useState<DeckSummary[]>([]);

  // Tus materias y objetivos: the active routes, with what's due.
  useEffect(() => {
    api.listExams().then(setSubjects).catch(() => {});
    cardsApi.listDecks(localDate(new Date())).then(setDecks).catch(() => {});
  }, []);
  const dueFor = (id: string) => decks.filter((d) => d.source.kind === "exam" && d.source.id === id).reduce((n, d) => n + d.due, 0);
  const kindLabel = (k: ExamSummary["kind"]) => (k === "subject" ? "Materia" : k === "language" ? "Lenguaje" : "Certificación");
  const shown = [...subjects]
    .sort((a, b) => (a.exam_date ?? "9999").localeCompare(b.exam_date ?? "9999") || b.updated_at.localeCompare(a.updated_at))
    .slice(0, 4);

  // The box grows with what is written, up to a limit.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [draft]);

  // AC-89: whatever is written starts a conversation; the agent decides what to do with it.
  const canSend = (!!draft.trim() || attach.items.length > 0) && !attach.working && !starting;
  const start = async (text = composeMessage(draft, attach.items)) => {
    if (!text.trim() || attach.working || startingRef.current) return;
    startingRef.current = true; setStarting(true); setError(null);
    try {
      const s = chatAgent ? await api.startAgentChat(text, chatAgent, attach.items.filter(i => i.kind === "book").map(i => i.id)) : await api.startChat(text);
      setDraft("");
      attach.clear();
      onChanged();
      onOpen(s.id);
    } catch (e) {
      setError(errorText(e));
    } finally { startingRef.current = false; setStarting(false); }
  };

  return (
    <div className="home" {...attach.dropZone()}>
      {desk && <div className="desk-folio"><span>Mesa de estudio</span><span>{now.toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" })}</span></div>}
      <div className="home-body">
      <section className="home-main">
        <span className="eyebrow">{greeting(name)}</span>
        <h1 className="hero">¿Qué querés entender?</h1>
        {desk && recent && <button type="button" className="desk-resume" onClick={() => onOpen(recent.id)}>
          <Icon name="route" /><span><small>Continuar donde dejaste</small><strong>{recent.title}</strong></span><Icon name="arrow" />
        </button>}
        <p className="hero-sub">{desk ? "Traé una duda o un ejercicio. Partimos de lo que ya sabés y lo vemos paso a paso." : "Contame qué querés aprender, preguntame lo que sea o pedime una mano para organizarte."}</p>
        {configured && <NextClassCard onOpenSession={onOpen} />}
        <TeacherPicker disabled={starting} onReady={setConfigured} onAgent={setChatAgent} onSettings={onOpenSettings} />
        {chatAgent && <p className="muted small">{agentName(chatAgent)} recibe lo que envíes en este chat, incluido el texto de los adjuntos.</p>}

        {/* AC-158: one key is enough to start; the manual way stays in Ajustes. */}
        {(!configured || justConnected) && (
          <div className="home-setup">
            <QuickSetup onDone={() => setJustConnected(true)} />
            <button className="link small" onClick={onOpenSettings}>
              Conectar ChatGPT o abrir Ajustes
            </button>
          </div>
        )}

        <form
          className="goal-form"
          onSubmit={(e) => {
            e.preventDefault();
            start();
          }}
        >
          <textarea
            ref={box}
            rows={1}
            value={draft}
            onPaste={attach.onPaste}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                start();
              }
            }}
            placeholder={desk ? "Por ejemplo: sé calcular una derivada, pero ¿qué significa?" : "Escribí un mensaje…"}
            aria-label="Mensaje"
            autoFocus
          />
          <AttachButton label={desk ? "Adjuntar apunte" : undefined} onFiles={attach.add} disabled={!!attach.working} />
          {!chatAgent && <FolderButton onShared={(label) => setDraft((d) => sharedFolderText(d, label))} />}
          <MicButton onText={(t) => setDraft((d) => (d.trim() ? `${d.trim()} ${t}` : t))} />
          <button className="btn primary" type="submit" disabled={!canSend}>
            Enviar
          </button>
        </form>
        <AttachChips items={attach.items} working={attach.working} error={attach.error} ask={attach.ask} onRemove={attach.remove} />
        {onGo && (
          <div className="quick" aria-label="Atajos">
            {QUICK.map((q) => (
              <button key={q.to} className="quick-card" onClick={() => onGo(q.to)}>
                <span className="quick-icon" aria-hidden>
                  <Icon name={q.icon} size={20} />
                </span>
                <strong>{q.title}</strong>
                <span>{q.text}</span>
              </button>
            ))}
          </div>
        )}

        {shown.length > 0 && (
          <section className="home-subjects" aria-label="Tus materias y objetivos">
            <div className="home-subjects-head">
              <h2>Tus materias y objetivos</h2>
              {onGo && <button className="link small" onClick={() => onGo("exams")}>Ver todas</button>}
            </div>
            <div className="home-subjects-grid">
              {shown.map((e) => {
                const readiness = Math.round(((e.topics ? e.started / e.topics : 0) * 0.5 + ((e.last_score ?? 0) / 100) * 0.5) * 100);
                const days = e.exam_date ? Math.ceil((new Date(`${e.exam_date}T12:00:00`).getTime() - now.getTime()) / 86400000) : null;
                const due = dueFor(e.id);
                return (
                  <button key={e.id} type="button" className="subject-card" onClick={() => onOpenExam?.(e.id)}>
                    <span className="subject-kind">{kindLabel(e.kind)}</span>
                    <strong>{e.name}</strong>
                    <span className="subject-meta">
                      <span>{readiness}% preparación</span>
                      {days !== null && <span>{days >= 0 ? `${days} días` : "fecha pasada"}</span>}
                      {due > 0 && <span>{due} tarjetas para hoy</span>}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}

        {desk && <button className="desk-day-toggle" aria-expanded={dayOpen} onClick={() => showDay(!dayOpen)}><Icon name="calendar" />Tu día<span>{dayOpen ? "Ocultar resumen −" : "Ver resumen +"}</span></button>}
        {desk && onOpenExam && onOpenDeck && onOpenAgenda && <TodayPanel compact={!dayOpen} sessions={sessions.filter(s => !s.archived)} onOpenSession={onOpen} onOpenExam={onOpenExam} onOpenDeck={onOpenDeck} onOpenAgenda={onOpenAgenda} />}
        {(!desk || dayOpen) && <>
        {onOpenScreen && <TodayDashboard onOpenScreen={onOpenScreen} onOpenExam={onOpenExam} />}

        {onOpenScreen && <TodayPlan onOpenScreen={onOpenScreen} onOpenSession={onOpen} onStartChat={(t) => void start(t)} />}

        {!desk && onOpenExam && onOpenDeck && onOpenAgenda && (
          <TodayPanel sessions={sessions.filter((s) => !s.archived)} onOpenSession={onOpen} onOpenExam={onOpenExam} onOpenDeck={onOpenDeck} onOpenAgenda={onOpenAgenda} />
        )}

        <StudyStats />

        {!desk && <SessionList sessions={sessions} onOpen={onOpen} onChanged={onChanged} />}
        </>}
      </section>

      {(!desk || dayOpen) && <aside className="home-aside" aria-label="Para hoy">
        <h2 className="aside-title">{now.getHours() >= 6 && now.getHours() < 20 ? "Hoy puede ser un gran día" : "Que la calma te acompañe"}</h2>
        <p className="aside-sub">La claridad también es una forma de avanzar.</p>
        <QuoteCard />
        <h3 className="aside-h3">Sugerencias</h3>
        <ul className="aside-list">
          {EXAMPLES.map((ex) => (
            <li key={ex}>
              <button className="aside-item" onClick={() => start(ex)}>
                <span>{ex}</span>
                <Icon name="arrow" size={15} />
              </button>
            </li>
          ))}
        </ul>
      </aside>}
      </div>
    </div>
  );
}
