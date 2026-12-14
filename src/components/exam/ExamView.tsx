import { useEffect, useRef, useState } from "react";
import { api, cardsApi, errorText, libraryApi } from "../../api";
import type { BookSummary, Exam, ExamDomain, MockFocus, SessionSummary, SubjectHub } from "../../types";
import { byWeight, clock, domainReadiness, examReadiness, failedTopicIds, latestResult, localDate, pct, suggestedMinutes, topicLabel, topicState, weakestDomain } from "../../lib/exam";
import { isOfficeDocument } from "../../lib/attachments";
import { textToMarkdown } from "../../lib/bookText";
import { addPdf } from "../../lib/scanned";
import { WebImportBar } from "../WebImportBar";
import { CheatSheetCard } from "./CheatSheetCard";
import { GoalCard } from "./GoalCard";
import { PlanCard } from "./PlanCard";
import { ScheduleCard } from "./ScheduleCard";
import { useStudyContext } from "../pomodoro/PomodoroContext";
import { MockRunner } from "./MockRunner";
import type { CodeSeed } from "../code/CodeScreen";
import { ReviewRunner } from "./ReviewRunner";

const COUNTS = [10, 20, 30];

export interface ViewProps {
  id: string;
  onBack: () => void;
  onOpenSession: (id: string) => void;
  onChanged: () => void;
  onOpenDeck: (id: string) => void;
  onOpenCode: (seed: CodeSeed) => void;
  onOpenLibrary?: () => void;
  onOpenClasses?: () => void;
  onOpenAcademic?: () => void;
}

type HubTab = "resumen" | "temario" | "fuentes" | "simulacros";

export function ExamView({ id, onBack, onOpenSession, onChanged, onOpenDeck, onOpenCode, onOpenLibrary, onOpenClasses, onOpenAcademic }: ViewProps) {
  const [exam, setExam] = useState<Exam | null>(null);
  const [hub, setHub] = useState<SubjectHub | null>(null);
  const [tab, setTab] = useState<HubTab>("resumen");
  const [libBooks, setLibBooks] = useState<BookSummary[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const filePick = useRef<HTMLInputElement>(null);
  const [sessions, setSessions] = useState<Map<string, SessionSummary>>(new Map());
  const [mockId, setMockId] = useState<string | null>(null);
  const [count, setCount] = useState(10);
  const [timed, setTimed] = useState(false);
  const [minutes, setMinutes] = useState(suggestedMinutes(10));
  const [reviewing, setReviewing] = useState(false);
  const [scope, setScope] = useState<"all" | "weak" | "failed" | "pick">("all");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useStudyContext(exam ? { kind: "exam", id: exam.id, title: exam.name } : null);

  useEffect(() => {
    api.getExam(id).then(setExam).catch((e) => setError(errorText(e)));
    api
      .listSessions()
      .then((l) => setSessions(new Map(l.map((s) => [s.id, s]))))
      .catch(() => {});
    refreshHub();
  }, [id]);

  const refreshHub = () => {
    // Older backends/tests without the hub still get the normal view.
    api.getSubjectHub(id, localDate(new Date())).then(setHub).catch(() => setHub(null));
  };

  if (!exam) return <div className="center muted">{error ?? "Cargando…"}</div>;

  const study = async (topicId: string) => {
    setError(null);
    try {
      const s = await api.studyTopic(exam.id, topicId);
      onChanged();
      onOpenSession(s.id);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const makeCards = async () => {
    setBusy(true);
    setError(null);
    try {
      const d = await cardsApi.generateDeck(exam.name, { kind: "exam", id: exam.id }, 20, localDate(new Date()));
      onOpenDeck(d.id);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const e = await api.createMock(exam.id, count, timed ? minutes : null, focusFor(scope));
      setExam(e);
      setMockId(e.mocks[e.mocks.length - 1].id);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const weak = (() => {
    const r = latestResult(exam);
    return r ? weakestDomain(exam, r) : null;
  })();
  const failedTopics = failedTopicIds(exam);
  const focusFor = (s: typeof scope): MockFocus | null => {
    if (s === "weak" && weak) return { domain_ids: [weak.id], topic_ids: [] };
    if (s === "failed") return { domain_ids: [], topic_ids: failedTopics };
    if (s === "pick") return { domain_ids: [...picked], topic_ids: [] };
    return null;
  };
  const scopes = [
    { id: "all", label: "Todo el examen", enabled: true },
    { id: "weak", label: weak ? `Mi dominio más flojo (${weak.name})` : "Mi dominio más flojo", enabled: !!weak },
    { id: "failed", label: "Temas de lo que fallé", enabled: failedTopics.length > 0 },
    { id: "pick", label: "Elegir dominios", enabled: true },
  ] as const;

  const header = (title?: string) => (
    <header className="chat-head">
      <button className="crumb" onClick={onBack} aria-label="Volver a Exámenes">
        Exámenes
      </button>
      <span className="crumb-sep" aria-hidden>
        /
      </span>
      {title ? (
        <>
          <button
            className="crumb"
            onClick={() => {
              setMockId(null);
              setReviewing(false);
            }}
            aria-label={`Volver a ${exam.name}`}
          >
            {exam.name}
          </button>
          <span className="crumb-sep" aria-hidden>
            /
          </span>
          <h1 className="chat-title">{title}</h1>
        </>
      ) : (
        <h1 className="chat-title">{exam.name}</h1>
      )}
    </header>
  );

  const mock = exam.mocks.find((m) => m.id === mockId);
  if (mock) {
    const n = exam.mocks.indexOf(mock) + 1;
    return (
      <div className="practice-screen">
        {header(`Simulacro ${n}`)}
        <MockRunner key={mock.id} exam={exam} mock={mock} onSubmitted={setExam} onStudy={study} />
      </div>
    );
  }

  if (reviewing) {
    return (
      <div className="practice-screen">
        {header("Repaso de falladas")}
        <ReviewRunner exam={exam} onChanged={setExam} onDone={() => setReviewing(false)} onStudy={study} />
      </div>
    );
  }

  const runNext = () => {
    const a = hub?.next_action;
    if (!a) return;
    if (a.kind === "cards" && a.target_id) onOpenDeck(a.target_id);
    else if (a.kind === "review") setReviewing(true);
    else if (a.kind === "topic" && a.target_id) void study(a.target_id);
    else if (a.kind === "mock") setTab("simulacros");
  };

  const linkBook = async (bookId: string, linked: boolean) => {
    setError(null);
    try {
      await libraryApi.linkExam(bookId, exam.id, linked);
      refreshHub();
      if (libBooks) setLibBooks(await libraryApi.list());
    } catch (e) {
      setError(errorText(e));
    }
  };

  const openPicker = async () => {
    if (libBooks) return setLibBooks(null);
    try {
      setLibBooks(await libraryApi.list());
    } catch (e) {
      setError(errorText(e));
    }
  };

  const upload = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const title = file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
      const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
      const saved = isPdf
        ? (await addPdf(file, title, { confirm: (pages, estimate) => Promise.resolve(window.confirm(`«${file.name}» parece tener ${pages} páginas escaneadas (${estimate}). ¿Agregarlo igual y leerlo con OCR después?`)) })).book
        : isOfficeDocument(file)
          ? await libraryApi.importDocument(title, file.name, new Uint8Array(await file.arrayBuffer()))
          : await libraryApi.import(title, file.name, /\.md$/i.test(file.name) ? await file.text() : textToMarkdown(await file.text()), 0, []);
      await libraryApi.linkExam(saved.id, exam.id, true);
      refreshHub();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setUploading(false);
    }
  };

  const sourceBadge = (b: BookSummary) => (b.source_kind === "youtube" ? "YouTube" : b.source_kind === "site" ? "Docs" : b.source_kind === "url" ? "Web" : /\.pdf$/i.test(b.file_name) ? "PDF" : "Archivo");
  const studyBook = async (b: BookSummary) => {
    setError(null);
    try {
      const s = await api.startChat(`Quiero estudiar «${b.title}» para ${exam.name}. Buscá en mi biblioteca con library_search y explicame lo más importante.`);
      onChanged();
      onOpenSession(s.id);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const result = latestResult(exam);
  const readiness = examReadiness(exam, sessions);
  const tabs: { id: HubTab; label: string }[] = [
    { id: "resumen", label: "Resumen" },
    { id: "temario", label: "Temario y clases" },
    { id: "fuentes", label: `Fuentes${hub?.books.length ? ` (${hub.books.length})` : ""}` },
    { id: "simulacros", label: "Simulacros y repaso" },
  ];
  return (
    <div className="practice-screen">
      {header()}
      <div className="practice-body">
        <div className="tabs hub-tabs" role="tablist" aria-label="Secciones de la materia">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "is-active" : ""} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="error" role="alert">
            <p>{error}</p>
          </div>
        )}

        {tab === "resumen" && (
          <>
            <section className="card readiness" aria-label="Preparación">
              <div className="row-between">
                <div>
                  <h2>Preparación estimada</h2>
                  <p className="muted small">
                    Mitad temas estudiados, mitad resultado del último simulacro, ponderado por el peso de cada dominio.
                    {!result && " Hacé un simulacro para medirte."}
                  </p>
                </div>
                <span className="readiness-value" data-testid="readiness">
                  {pct(readiness)}
                </span>
              </div>
              <div className="bar" aria-hidden>
                <span style={{ width: pct(readiness) }} />
              </div>
            </section>

            {hub && (
              <section className="card hub-next" aria-label="Siguiente paso">
                <div className="row-between">
                  <div>
                    <h2>{hub.next_action.label}</h2>
                    <p className="muted small">{hub.next_action.detail}</p>
                    {hub.weak_topics.length > 0 && <p className="muted small">A reforzar: {hub.weak_topics.join(" · ")}</p>}
                  </div>
                  <button className="btn primary" onClick={runNext}>
                    Empezar
                  </button>
                </div>
              </section>
            )}

            {hub && hub.upcoming_dates.length > 0 && (
              <section className="card" aria-label="Fechas próximas">
                <div className="row-between">
                  <h2>Fechas próximas{hub.course ? ` · ${hub.course.name}` : ""}</h2>
                  {onOpenAcademic && (
                    <button className="link small" onClick={onOpenAcademic}>
                      Mi cursada
                    </button>
                  )}
                </div>
                <ul className="hub-date-list">
                  {hub.upcoming_dates.map((d) => (
                    <li key={d.id}>
                      <strong>{d.title}</strong>
                      <span className="muted small">
                        {d.kind} · {d.date}
                        {d.time ? ` ${d.time}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <GoalCard key={exam.updated_at} exam={exam} onSaved={setExam} />
            <PlanCard exam={exam} sessions={sessions} onStudy={study} />
            <ScheduleCard exam={exam} onSaved={setExam} />
          </>
        )}

        {tab === "temario" && (
          <>
            <section aria-label="Ruta de estudio" className="exam-path">
              <h2>Ruta de estudio</h2>
              {byWeight(exam.domains).map((d) => (
            <DomainCard
              key={d.id}
              domain={d}
              readiness={domainReadiness(d, result, sessions)}
              sessions={sessions}
              onStudy={study}
              onExercise={
                exam.lang
                  ? (t) =>
                      onOpenCode({
                        lang: exam.lang!,
                        code: "",
                        title: t.title,
                        task: t.objectives.join(" · "),
                        exercise: { topic: `${t.title}: ${t.objectives.join("; ")}`, level: "medio", examId: exam.id, topicId: t.id },
                      })
                  : undefined
              }
            />
          ))}
            </section>

            <section className="card" aria-label="Clases grabadas">
              <div className="row-between">
                <div>
                  <h2>Clases grabadas</h2>
                  <p className="muted small">Grabaciones y apuntes del curso vinculado a esta materia.</p>
                </div>
                {onOpenClasses && (
                  <button className="btn ghost small" onClick={onOpenClasses}>
                    Ir a Clases
                  </button>
                )}
              </div>
              {hub?.classes.length ? (
                <ul className="hub-class-list">
                  {hub.classes.map((c) => (
                    <li key={c.id}>
                      <strong>{c.title}</strong>
                      <span className="muted small">
                        {c.day} · {clock(c.seconds)}
                        {c.has_notes ? " · con apuntes" : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted small">No hay clases grabadas de esta materia todavía{onOpenClasses ? "" : "."}</p>
              )}
            </section>
          </>
        )}

        {tab === "fuentes" && (
          <section className="card" aria-label="Fuentes">
            <div className="row-between">
              <div>
                <h2>Fuentes de esta materia</h2>
                <p className="muted small">Los libros vinculados se citan primero cuando el profesor busca en tu biblioteca.</p>
              </div>
              <div className="row">
                <button className="btn ghost small" onClick={openPicker}>
                  {libBooks ? "Cerrar" : "Vincular libro de la biblioteca"}
                </button>
                <button className="btn small" disabled={uploading} onClick={() => filePick.current?.click()}>
                  {uploading ? "Subiendo…" : "+ Subir archivo a esta materia"}
                </button>
              </div>
            </div>
            <input ref={filePick} type="file" hidden accept=".pdf,.docx,.pptx,.epub,.odt,.md,.txt" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
            <WebImportBar examId={exam.id} onImported={refreshHub} />
            {hub?.books.length ? (
              <ul className="hub-book-list">
                {hub.books.map((b) => (
                  <li key={b.id}>
                    <div className="hub-book-main">
                      <strong>{b.title}</strong>
                      <span className="muted small">
                        <span className="hub-badge">{sourceBadge(b)}</span> {b.sections} {b.sections === 1 ? "sección" : "secciones"} · {b.file_name}
                      </span>
                    </div>
                    <span className="row">
                      <button className="btn ghost small" onClick={() => void studyBook(b)}>
                        Estudiar
                      </button>
                      <button className="btn ghost small" onClick={() => void linkBook(b.id, false)}>
                        Desvincular
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">Todavía no hay fuentes vinculadas{onOpenLibrary ? "" : "."}</p>
            )}
            {libBooks && (
              <ul className="hub-book-list hub-picker" aria-label="Libros de la biblioteca">
                {libBooks.filter((b) => !(b.exam_ids ?? []).includes(exam.id)).map((b) => (
                  <li key={b.id}>
                    <div className="hub-book-main">
                      <strong>{b.title}</strong>
                      <span className="muted small">{b.sections} secciones · {b.file_name}</span>
                    </div>
                    <button className="btn small" onClick={() => void linkBook(b.id, true)}>
                      Vincular
                    </button>
                  </li>
                ))}
                {libBooks.every((b) => (b.exam_ids ?? []).includes(exam.id)) && <li className="muted small">Todos los libros de tu biblioteca ya están vinculados.</li>}
                {libBooks.length === 0 && <li className="muted small">Tu biblioteca está vacía{onOpenLibrary ? "" : "."}</li>}
              </ul>
            )}
          </section>
        )}

        {tab === "simulacros" && (
          <>
            <section className="card" aria-label="Tarjetas de memoria">
              {hub?.decks.length ? (
                hub.decks.map((d) => (
                  <div className="row-between" key={d.id}>
                    <div>
                      <h2>{d.name}</h2>
                      <p className="muted small">
                        {d.total} tarjetas · {d.new} nuevas · {d.due} para hoy
                      </p>
                    </div>
                    <button className="btn primary" onClick={() => onOpenDeck(d.id)}>
                      Repasar tarjetas
                    </button>
                  </div>
                ))
              ) : (
                <div className="row-between">
                  <div>
                    <h2>Tarjetas de memoria</h2>
                    <p className="muted small">20 tarjetas con lo que hay que memorizar del temario y lo que venís fallando, para repasar unos minutos por día.</p>
                  </div>
                  <button className="btn" disabled={busy} onClick={makeCards}>
                    {hub ? "Generar mazo SRS" : "Crear tarjetas"}
                  </button>
                </div>
              )}
            </section>

        <section className="card" aria-label="Simulacros">
          <h2>Simulacros</h2>
          <p className="muted small">Preguntas de opción múltiple al estilo del examen, repartidas según el peso de cada dominio. Se corrigen al instante.</p>
          <div className="tabs wrap" role="radiogroup" aria-label="Qué abarca">
            {scopes.map((s) => (
              <button key={s.id} role="radio" aria-checked={scope === s.id} disabled={!s.enabled} className={scope === s.id ? "is-active" : ""} onClick={() => setScope(s.id)}>
                {s.label}
              </button>
            ))}
          </div>
          {scope === "pick" && (
            <ul className="idea-list" aria-label="Dominios del simulacro">
              {byWeight(exam.domains).map((d) => (
                <li key={d.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={picked.has(d.id)}
                      onChange={() =>
                        setPicked((p) => {
                          const next = new Set(p);
                          if (next.has(d.id)) next.delete(d.id);
                          else next.add(d.id);
                          return next;
                        })
                      }
                    />
                    <span>
                      {d.name} <span className="muted">({d.weight}%)</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {scope !== "all" && <p className="muted small">Los simulacros dirigidos no cuentan para la evolución ni para “¿Estoy listo?”, porque no miden el examen completo.</p>}
          <div className="row-between">
            <div className="tabs" role="radiogroup" aria-label="Cantidad de preguntas">
              {COUNTS.map((c) => (
                <button
                  key={c}
                  role="radio"
                  aria-checked={count === c}
                  className={count === c ? "is-active" : ""}
                  onClick={() => {
                    setCount(c);
                    setMinutes(suggestedMinutes(c));
                  }}
                >
                  {c} preguntas
                </button>
              ))}
            </div>
            <div className="tabs" role="radiogroup" aria-label="Tiempo">
              <button role="radio" aria-checked={!timed} className={!timed ? "is-active" : ""} onClick={() => setTimed(false)}>
                Sin límite
              </button>
              <button role="radio" aria-checked={timed} className={timed ? "is-active" : ""} onClick={() => setTimed(true)}>
                Con tiempo
              </button>
            </div>
          </div>
          {timed && (
            <div className="time-row">
              <label>
                Minutos
                <input
                  type="number"
                  min={1}
                  max={600}
                  value={minutes}
                  onChange={(e) => setMinutes(Math.max(1, Math.min(600, Math.round(Number(e.target.value) || 1))))}
                  aria-label="Minutos del simulacro"
                />
              </label>
              <span className="muted small">Como referencia, ~1,5 min por pregunta. Usá el ritmo de tu examen real. Al terminar el tiempo se entrega solo.</span>
            </div>
          )}
          <div className="row-end">
            <button className="btn primary" disabled={busy || (scope === "pick" && picked.size === 0)} onClick={generate}>
              {busy ? "Generando…" : "Nuevo simulacro"}
            </button>
          </div>
          {exam.mocks.length > 0 && (
            <ul className="mock-list">
              {exam.mocks.map((m, i) => (
                <li key={m.id}>
                  <button className="link" onClick={() => setMockId(m.id)}>
                    Simulacro {i + 1}
                  </button>
                  <span className="muted small">
                    {m.focus ? `Dirigido: ${m.focus} · ` : ""}
                    {m.questions.length} preguntas{m.time_limit_secs ? ` · ${clock(m.time_limit_secs)}` : ""} ·{" "}
                    {m.result ? `${m.result.correct}/${m.result.total} (${pct(m.result.correct / m.result.total)})` : "sin entregar"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <CheatSheetCard exam={exam} onChanged={setExam} />

        <section className="card" aria-label="Repaso de falladas">
          <div className="row-between">
            <div>
              <h2>Repaso de falladas</h2>
              <p className="muted small">
                {exam.review.length
                  ? `${exam.review.length} ${exam.review.length === 1 ? "pregunta" : "preguntas"} de tus simulacros para volver a responder. Cada una sale del repaso cuando la acertás 2 veces seguidas.`
                  : "Las preguntas que falles o dejes en blanco en un simulacro van a aparecer acá."}
              </p>
            </div>
            <button className="btn" disabled={!exam.review.length} onClick={() => setReviewing(true)}>
              Repasar
            </button>
          </div>
        </section>
          </>
        )}
      </div>
    </div>
  );
}

interface DomainProps {
  domain: ExamDomain;
  readiness: ReturnType<typeof domainReadiness>;
  sessions: Map<string, SessionSummary>;
  onStudy: (topicId: string) => void;
  /** Programming paths: practice this topic in the console. */
  onExercise?: (t: ExamDomain["topics"][number]) => void;
}

function DomainCard({ domain, readiness, sessions, onStudy, onExercise }: DomainProps) {
  return (
    <article className="card domain" aria-label={domain.name}>
      <div className="row-between">
        <h3>{domain.name}</h3>
        <span className="weight" title="Peso en el examen">
          {domain.weight}%
        </span>
      </div>
      <p className="muted small">
        Temas: {pct(readiness.coverage)} · Simulacro: {readiness.mock == null ? "—" : pct(readiness.mock)}
      </p>
      <ul className="topic-list">
        {domain.topics.map((t) => {
          const st = topicState(t, sessions);
          return (
            <li key={t.id} className={`topic topic-${st.kind}`}>
              <div className="topic-main">
                <span className="topic-title">{t.title}</span>
                <span className={`topic-state state-${st.kind}`}>{topicLabel(st)}</span>
                {t.exercises_passed > 0 && (
                  <span className="topic-state state-studied">
                    · {t.exercises_passed} {t.exercises_passed === 1 ? "ejercicio aprobado" : "ejercicios aprobados"}
                  </span>
                )}
              </div>
              {t.objectives.length > 0 && (
                <details>
                  <summary>Objetivos ({t.objectives.length})</summary>
                  <ul>
                    {t.objectives.map((o) => (
                      <li key={o}>{o}</li>
                    ))}
                  </ul>
                </details>
              )}
              <span className="row topic-actions">
                {onExercise && (
                  <button className="btn ghost small" onClick={() => onExercise(t)} aria-label={`Ejercicio de ${t.title}`}>
                    Ejercicio
                  </button>
                )}
                <button className="btn small" onClick={() => onStudy(t.id)} aria-label={`${st.kind === "new" ? "Estudiar" : "Continuar"} ${t.title}`}>
                  {st.kind === "new" ? "Estudiar" : "Continuar"}
                </button>
              </span>
            </li>
          );
        })}
      </ul>
    </article>
  );
}
