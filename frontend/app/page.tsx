"use client";
import { useState, useEffect, useRef } from "react";
import {
  Orbit,
  Plus,
  History,
  Star,
  ChartNoAxesColumn,
  Sun,
  Moon,
  ArrowUp,
  Globe2,
  BookOpen,
  Layers,
  ArrowUpRight,
  Download,
  Trash2,
  Menu,
  X,
  Check,
  Square,
  RotateCcw,
  Settings2,
  Search,
  FileText,
  LogOut,
  ChevronRight,
  Sparkles,
  Activity,
  Compass,
} from "lucide-react";
import { api, base, Run, State, local, markdown, research } from "./engine";
const key = "nexus:reports:v1";
const langs = ["ru", "en", "kk"];
const examples = [
  [
    "RAG и поиск",
    "Retrieval augmented generation",
    "Құжат іздеу",
    "Retrieval-augmented generation",
  ],
  ["Солнечная энергия", "Solar energy", "Күн энергиясы", "Solar energy"],
  [
    "Рынок электромобилей",
    "Electric vehicles",
    "Электромобильдер",
    "Electric vehicle market",
  ],
  [
    "Большие языковые модели",
    "Language models",
    "Тіл модельдері",
    "Large language models",
  ],
];
export default function Page() {
  const [lang, L] = useState("ru"),
    [dark, D] = useState(false),
    [nav, N] = useState(false),
    [screen, V] = useState("home"),
    [browser, B] = useState(false),
    [login, U] = useState(""),
    [ready, R] = useState(false),
    [runs, H] = useState<Run[]>([]),
    [id, I] = useState(""),
    [topic, T] = useState(""),
    [mode, M] = useState("standard"),
    [edit, E] = useState(false),
    [queries, Q] = useState(""),
    [error, Err] = useState(""),
    [filter, F] = useState(""),
    [answer, A] = useState(""),
    [busy, Z] = useState(false),
    [signup, S] = useState(true);
  const controller = useRef<AbortController | null>(null),
    events = useRef<EventSource | null>(null);
  const t = (a: string, b: string, c: string) => [a, b, c][langs.indexOf(lang)];
  const current = runs.find((x) => x.id === id),
    s = current?.state;
  const labels = {
    plan: t("План исследования", "Research plan", "Зерттеу жоспары"),
    search: t("Поиск источников", "Find sources", "Дереккөздерді іздеу"),
    check: t("Сверка цитат", "Verify quotations", "Дәйексөздерді тексеру"),
    review: t("Сборка отчёта", "Assemble report", "Есепті дайындау"),
  };
  const names = {
    home: t("Новое исследование", "New research", "Жаңа зерттеу"),
    history: t("История", "History", "Тарих"),
    saved: t("Избранное", "Saved", "Таңдаулы"),
    stats: t("Аналитика", "Analytics", "Талдау"),
  };
  function go(v: string, r = "") {
    I(r);
    V(v);
    N(false);
    A("");
    F("");
    Err("");
    if (v === "home") {
      T("");
      Q("");
      E(false);
    }
  }
  const fail = (e: any) => Err(String(e.message || e));
  function update(run: Run) {
    H((old) => [run, ...old.filter((x) => x.id !== run.id)]);
  }
  function watch(rid: string) {
    events.current?.close();
    const ev = (events.current = new EventSource(base + "/" + rid + "/events"));
    ev.onmessage = (e) => {
      let r = JSON.parse(e.data);
      update(r);
      if (r.status !== "running") ev.close();
    };
    ev.onerror = () => {
      ev.close();
      Err("Connection interrupted. Reload to check progress.");
    };
  }
  async function load() {
    const demo = local();
    B(demo);
    try {
      if (demo) {
        U("Browser");
        H(
          JSON.parse(localStorage.getItem(key) || "[]").map((x: Run) =>
            x.status === "running" ? { ...x, status: "paused" } : x,
          ),
        );
      } else {
        let a = await api("/api/v1/analytics");
        U(a.login);
        let all = await api(base);
        H(all);
        let live = all.find((x: Run) => x.status === "running");
        if (live) watch(live.id);
      }
    } catch (e: any) {
      if (!e.message.startsWith("401")) fail(e);
    } finally {
      R(true);
    }
  }
  useEffect(() => {
    L(localStorage.nexusLang || "ru");
    D(localStorage.nexusTheme === "dark");
    load();
    return () => events.current?.close();
  }, []);
  useEffect(() => {
    if (browser && ready)
      try {
        localStorage.setItem(key, JSON.stringify(runs));
      } catch {
        Err("Storage full. Export older reports and delete them.");
      }
  }, [runs, browser, ready]);
  async function start(old?: Run) {
    if ((!topic.trim() && !old) || busy) return;
    Z(true);
    Err("");
    const state: State = old?.state || {
      topic: topic.trim(),
      mode,
      lang,
      queries: queries
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 15),
    };
    if (browser && !state.queries.length) state.queries = [state.topic];
    try {
      if (browser) {
        const r: Run = old
          ? { ...old, status: "running" }
          : {
              id: crypto.randomUUID(),
              created: new Date().toISOString(),
              favorite: false,
              state,
              status: "running",
            };
        go("report", r.id);
        controller.current = new AbortController();
        await research(r, controller.current.signal, update);
      } else {
        const { id } = old
          ? await api(base + "/" + old.id + "/resume", {})
          : await api(base, state);
        go("report", id);
        update(await api(base + "/" + id));
        watch(id);
      }
    } catch (e) {
      fail(e);
    } finally {
      Z(false);
    }
  }
  async function mutate(r: Run, op: string) {
    try {
      if (op === "cancel") {
        if (browser) controller.current?.abort();
        else update(await api(base + "/" + r.id + "/cancel", {}));
        return;
      }
      if (op === "delete") {
        if (
          !confirm(
            t("Удалить отчёт?", "Delete report?", "Есепті жою керек пе?"),
          )
        )
          return;
        if (!browser) await api(base + "/" + r.id, undefined, "DELETE");
        H((old) => old.filter((x) => x.id !== r.id));
        go("history");
      } else
        update(
          browser
            ? { ...r, favorite: !r.favorite }
            : await api(base + "/" + r.id + "/favorite", {}),
        );
    } catch (e) {
      fail(e);
    }
  }
  const [progress, P] = useState("");
  const worker = useRef<Worker | null>(null);
  function summarize(item: Run) {
    if (worker.current) {
      worker.current.terminate();
      worker.current = null;
      P("");
      return;
    }
    const w = (worker.current = new Worker(
      "/nexus-research-agent/synthesis.js",
      { type: "module" },
    ));
    P("Qwen · …");
    const finish = () => {
      P("");
      w.terminate();
      worker.current = null;
    };
    w.onerror = () => {
      Err("Model unavailable");
      finish();
    };
    w.onmessage = ({ data }) => {
      if (data.status) {
        P(data.status);
        return;
      }
      if (data.error) Err(data.error);
      else
        H((old) =>
          old.map((x) =>
            x.id === item.id
              ? { ...x, state: { ...x.state, summary: data.summary } }
              : x,
          ),
        );
      finish();
    };
    w.postMessage(item.state);
  }
  function download(ext: string) {
    if (!s) return;
    let a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([ext === "json" ? JSON.stringify(s, null, 2) : markdown(s)], {
        type: "text/plain;charset=utf-8",
      }),
    );
    a.download = "nexus-" + id + "." + ext;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const list = (items: Run[]) =>
    items.length ? (
      items.map((r) => (
        <div className="list" key={r.id}>
          <button onClick={() => go("report", r.id)}>
            <FileText size={18} />
            <span>{r.state.topic}</span>
            <small>
              {r.state.sources?.length || 0} ·{" "}
              {new Date(r.created).toLocaleDateString()}
            </small>
            <ChevronRight size={16} />
          </button>
          <button aria-label="Favorite" onClick={() => mutate(r, "favorite")}>
            <Star size={16} fill={r.favorite ? "currentColor" : "none"} />
          </button>
        </div>
      ))
    ) : (
      <p className="hint">
        {t("Пока нет исследований", "No reports yet", "Зерттеу жоқ")}
      </p>
    );
  const Brand = (
    <div className="brand">
      <Orbit size={31} strokeWidth={2.3} />
      Nexus
    </div>
  );
  if (!ready) return <div className="loading">{Brand}</div>;
  return (
    <div className={"shell " + (dark ? "dark " : "") + (nav ? "open" : "")}>
      <aside>
        {Brand}
        <button className="primary" onClick={() => go("home")}>
          <Plus size={18} />
          {names.home}
        </button>
        {(
          [
            ["history", History],
            ["saved", Star],
            ["stats", ChartNoAxesColumn],
          ] as const
        ).map(([k, Icon]) => (
          <button
            key={k}
            className={screen === k ? "selected" : ""}
            onClick={() => go(k)}
          >
            <Icon size={18} />
            {names[k]}
          </button>
        ))}
        <div className="sub">{t("НЕДАВНИЕ", "RECENT", "СОҢҒЫ")}</div>
        {runs.slice(0, 7).map((r) => (
          <button
            className={"recent " + (id === r.id ? "selected" : "")}
            key={r.id}
            onClick={() => go("report", r.id)}
          >
            {r.state.topic}
          </button>
        ))}
        <div className="bottom">
          <a
            href="https://github.com/axsh06/nexus-research-agent"
            target="_blank"
            rel="noreferrer"
          >
            GitHub <ArrowUpRight size={16} />
          </a>
          <div className="user">
            <span>{login.slice(0, 1).toUpperCase() || "N"}</span>
            <div>
              {browser
                ? t("В браузере", "Browser edition", "Браузерде")
                : login}
              <small>
                {browser ? "Wikipedia · Crossref" : "LangGraph · Ollama"}
              </small>
            </div>
            {!browser && login && (
              <button
                onClick={async () => {
                  await api("/session", undefined, "DELETE");
                  location.reload();
                }}
              >
                <LogOut size={16} />
              </button>
            )}
          </div>
        </div>
      </aside>
      {nav && (
        <button className="shade" onClick={() => N(false)} aria-label="Close" />
      )}
      <main>
        <header>
          <button className="mobile" onClick={() => N(true)}>
            <Menu />
          </button>
          <span>
            <Compass size={17} />{" "}
            {t("Рабочее пространство", "Workspace", "Жұмыс кеңістігі")}
          </span>
          <div />
          <select
            aria-label="Language"
            value={lang}
            onChange={(e) => {
              localStorage.nexusLang = e.target.value;
              L(e.target.value);
            }}
          >
            <option value="ru">RU</option>
            <option value="en">EN</option>
            <option value="kk">ҚАЗ</option>
          </select>
          <button
            aria-label="Theme"
            onClick={() => {
              D(!dark);
              localStorage.nexusTheme = dark ? "light" : "dark";
            }}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </header>
        {error && (
          <div className="error" role="alert">
            {error}
            <button onClick={() => Err("")}>
              <X size={16} />
            </button>
          </div>
        )}
        {!login ? (
          <form
            className="auth card"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await api(
                  "/auth/" + (signup ? "register" : "login"),
                  Object.fromEntries(new FormData(e.currentTarget)),
                );
                await load();
                Err("");
              } catch (e) {
                fail(e);
              }
            }}
          >
            {Brand}
            <h2>
              {signup
                ? t("Регистрация", "Register", "Тіркелу")
                : t("Войти", "Sign in", "Кіру")}
            </h2>
            <input
              name="login"
              pattern="[a-zA-Z0-9_.\-]{3,40}"
              required
              placeholder="Login (3–40)"
            />
            <input
              name="password"
              type="password"
              minLength={10}
              required
              placeholder="Password (10+)"
            />
            <button className="primary">
              OK <ArrowUp size={16} />
            </button>
            <button type="button" onClick={() => S(!signup)}>
              {signup
                ? t("Войти", "Sign in", "Кіру")
                : t("Создать аккаунт", "Create account", "Тіркелу")}
            </button>
          </form>
        ) : screen === "home" ? (
          <section className="home">
            <div className="orb">
              <svg viewBox="0 0 160 110" aria-hidden>
                {Array.from({ length: 24 }, (_, i) => (
                  <ellipse
                    key={i}
                    cx="80"
                    cy="55"
                    rx="54"
                    ry="21"
                    transform={"rotate(" + (i * 5 - 57) + " 80 55)"}
                    stroke="currentColor"
                    fill="none"
                    strokeWidth="1.15"
                  />
                ))}
              </svg>
            </div>
            <h1>
              {t("Что исследуем", "What shall we explore", "Нені зерттейміз")}
              <em>?</em>
            </h1>
            <p className="lead">
              {t(
                "От темы до отчёта с проверяемыми цитатами",
                "From a topic to a report with traceable quotes",
                "Тақырыптан дәйексөздері бар есепке дейін",
              )}
            </p>
            <form
              className="box"
              onSubmit={(e) => {
                e.preventDefault();
                start();
              }}
            >
              <textarea
                aria-label="Topic"
                required
                minLength={2}
                maxLength={400}
                value={topic}
                onChange={(e) => {
                  T(e.target.value);
                  Q("");
                }}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
                placeholder={t(
                  "Введите тему или исследовательский вопрос…",
                  "Enter a topic or research question…",
                  "Тақырып немесе сұрақ енгізіңіз…",
                )}
              />
              {edit && (
                <>
                  <small>
                    {t(
                      "Поисковые запросы, по одному в строке",
                      "One search query per line",
                      "Әр жолға бір сұрау",
                    )}
                  </small>
                  <textarea
                    value={queries}
                    onChange={(e) => Q(e.target.value)}
                    placeholder={topic}
                  />
                </>
              )}
              <div className="bar">
                <label>
                  <Layers size={16} />
                  <select
                    aria-label="Mode"
                    value={mode}
                    onChange={(e) => M(e.target.value)}
                  >
                    <option value="quick">Quick · 5</option>
                    <option value="standard">Standard · 15</option>
                    <option value="deep">Deep · 30</option>
                  </select>
                </label>
                <button
                  type="button"
                  className={edit ? "selected" : ""}
                  onClick={() => {
                    E(!edit);
                    if (!queries) Q(topic);
                  }}
                >
                  <Settings2 size={16} />
                  {t("План", "Plan", "Жоспар")}
                </button>
                <button
                  className="primary"
                  disabled={busy || runs.some((r) => r.status === "running")}
                  aria-label="Start"
                >
                  <span>{t("Исследовать", "Research", "Зерттеу")}</span>
                  <ArrowUp size={18} />
                </button>
              </div>
            </form>
            <div className="examples">
              {examples.map((e, i) => {
                const Icon = [Sparkles, Globe2, Activity, BookOpen][i];
                return (
                  <button
                    key={i}
                    onClick={() => {
                      T(e[langs.indexOf(lang)]);
                      Q(
                        [...new Set([e[langs.indexOf(lang)], e[3]])].join("\n"),
                      );
                    }}
                  >
                    <Icon size={16} />
                    {e[langs.indexOf(lang)]}
                  </button>
                );
              })}
            </div>
            <p className="hint">
              {browser
                ? t(
                    "Тема отправляется в Wikipedia и Crossref. История хранится в браузере.",
                    "Queries go to Wikipedia and Crossref. History stays in this browser.",
                    "Сұраулар Wikipedia мен Crossref қызметтеріне жіберіледі. Тарих браузерде сақталады.",
                  )
                : t(
                    "Локальная модель · поиск в Wikipedia и Crossref",
                    "Local model · Wikipedia and Crossref",
                    "Жергілікті модель · Wikipedia және Crossref",
                  )}
            </p>
          </section>
        ) : (
          <section className="report">
            {screen === "report" && current && s ? (
              <>
                <div className="bar">
                  <small>
                    {s.mode.toUpperCase()} · {current.status.toUpperCase()} ·{" "}
                    {((s.elapsed || 0) / 1000).toFixed(1)} s
                  </small>
                  <button
                    aria-label="Save"
                    onClick={() => mutate(current, "favorite")}
                  >
                    <Star
                      size={18}
                      fill={current.favorite ? "currentColor" : "none"}
                    />
                  </button>
                  {current.status === "running" ? (
                    <button onClick={() => mutate(current, "cancel")}>
                      <Square size={14} />
                      Stop
                    </button>
                  ) : (
                    <button onClick={() => mutate(current, "delete")}>
                      <Trash2 size={17} />
                    </button>
                  )}
                  {["paused", "failed"].includes(current.status) && (
                    <button onClick={() => start(current)}>
                      <RotateCcw size={16} />
                      Resume
                    </button>
                  )}
                </div>
                <h2>{s.topic}</h2>
                <div className="pipeline">
                  {Object.entries(labels).map(([k, v]) => (
                    <div key={k} className={s.steps?.includes(k) ? "ok" : ""}>
                      {s.steps?.includes(k) ? <Check size={15} /> : <span />}
                      {v}
                    </div>
                  ))}
                </div>
                {current.status === "running" && <progress />}
                <details>
                  <summary>
                    {t("Запросы", "Queries", "Сұраулар")} ·{" "}
                    {s.calls?.length || 0} /{" "}
                    {t("Источники", "Sources", "Дереккөздер")} ·{" "}
                    {s.sources?.length || 0}
                    {!browser && " / Tokens · " + (s.tokens || 0)}
                  </summary>
                  {s.queries.map((q) => (
                    <p key={q}>{q}</p>
                  ))}
                  {s.calls?.map((c, i) => (
                    <small key={i}>
                      {c.tool} · {c.query} · {c.ok ? c.found : "×"}
                    </small>
                  ))}
                </details>
                {s.warnings?.map((x) => (
                  <p key={x}>{x}</p>
                ))}
                {current.status === "empty" && (
                  <p>
                    {t(
                      "Нет подходящих цитат. Попробуйте более короткий запрос на английском.",
                      "No evidence. Try a shorter query.",
                      "Дерек жоқ. Қысқа сұрау енгізіңіз.",
                    )}
                  </p>
                )}
                {!!s.claims?.length && (
                  <>
                    <div className="bar exports">
                      {browser && current.status === "done" && (
                        <button
                          className="primary"
                          onClick={() => summarize(current)}
                        >
                          <Sparkles size={16} />
                          {progress
                            ? progress + " ×"
                            : t("AI-обзор", "AI summary", "AI шолу") +
                              " · ~500 MB"}
                        </button>
                      )}
                      <button onClick={() => download("md")}>
                        <Download size={15} />
                        Markdown
                      </button>
                      <button onClick={() => download("json")}>JSON</button>
                      <button onClick={() => window.print()}>PDF</button>
                    </div>
                    {s.summary && (
                      <>
                        <h3>
                          {t("Черновик AI-обзора", "AI draft", "AI жобасы")}
                        </h3>
                        <small>
                          {t(
                            "Возможны ошибки. Сверьте выводы с цитатами ниже.",
                            "May contain errors. Check the claims against the excerpts below.",
                            "Қателер болуы мүмкін. Қорытындыны дәйексөздермен салыстырыңыз.",
                          )}
                        </small>
                        <p className="pre">{s.summary}</p>
                      </>
                    )}
                    <h3>
                      {t(
                        "Цитаты из источников",
                        "Source excerpts",
                        "Дереккөздерден үзінділер",
                      )}
                    </h3>
                    <small>
                      {t(
                        "Сверено с текстом источника. Достоверность утверждений требует отдельной проверки.",
                        "Matched against source text. Claims need independent review.",
                        "Дәйексөздер мәтінмен салыстырылды. Ақпаратты бөлек тексеріңіз.",
                      )}
                    </small>
                    {s.claims.map((c) => {
                      const x = s.sources![c.source - 1];
                      return (
                        <article className="card" key={c.source}>
                          <a href={x.url} target="_blank" rel="noreferrer">
                            [{c.source}] {x.title} <ArrowUpRight size={15} />
                          </a>
                          <p>{c.quote}</p>
                          <small>
                            {x.kind === "crossref"
                              ? "Crossref · DOI"
                              : x.kind + ".wikipedia.org"}
                          </small>
                        </article>
                      );
                    })}
                    <form
                      className="card"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const data = new FormData(e.currentTarget),
                          q = String(data.get("q"));
                        try {
                          if (browser) {
                            const words = q
                              .toLowerCase()
                              .split(/\s+/)
                              .filter((w) => w.length > 2);
                            A(
                              s
                                .claims!.filter((c) =>
                                  words.some((w) =>
                                    c.quote.toLowerCase().includes(w),
                                  ),
                                )
                                .map((c) => "[" + c.source + "] " + c.quote)
                                .join("\n") || "—",
                            );
                          } else {
                            A("…");
                            let r = await api(base + "/" + id + "/chat", {
                              question: q,
                              memory: !!data.get("memory"),
                            });
                            A(
                              [
                                r.summary,
                                ...r.sources.map(
                                  (x: any, i: number) =>
                                    "[" + (i + 1) + "] " + x.url,
                                ),
                              ].join("\n") || "—",
                            );
                          }
                        } catch (e) {
                          fail(e);
                        }
                      }}
                    >
                      <div className="bar">
                        <input
                          name="q"
                          minLength={2}
                          required
                          placeholder={
                            browser
                              ? t("Поиск по цитатам", "Search quotes", "Іздеу")
                              : t("Вопрос по отчёту", "Ask a question", "Сұрақ")
                          }
                        />
                        <button>
                          <Search size={17} />
                        </button>
                      </div>
                      {!browser && (
                        <label>
                          <input type="checkbox" name="memory" />
                          {t(
                            "Искать во всех моих отчётах",
                            "Search all my reports",
                            "Барлық есептерден іздеу",
                          )}
                        </label>
                      )}
                      <p className="pre">{answer}</p>
                    </form>
                  </>
                )}
              </>
            ) : screen === "stats" ? (
              <>
                <h2>{names.stats}</h2>
                <div className="grid">
                  {[
                    [t("Отчёты", "Reports", "Есептер"), runs.length],
                    [
                      t("Завершено", "Completed", "Аяқталды"),
                      runs.filter((r) => r.status === "done").length,
                    ],
                    [
                      t("Источники", "Sources", "Дереккөздер"),
                      runs.reduce(
                        (n, r) => n + (r.state.sources?.length || 0),
                        0,
                      ),
                    ],
                    [
                      browser ? t("Запросы", "Queries", "Сұраулар") : "Tokens",
                      browser
                        ? runs.reduce(
                            (n, r) => n + (r.state.calls?.length || 0),
                            0,
                          )
                        : runs.reduce((n, r) => n + (r.state.tokens || 0), 0),
                    ],
                  ].map(([k, v]) => (
                    <div key={k} className="card">
                      {k}
                      <h2>{v}</h2>
                    </div>
                  ))}
                </div>
                {runs.slice(0, 12).map((r) => (
                  <div key={r.id} className="list">
                    <button onClick={() => go("report", r.id)}>
                      <span>{r.state.topic}</span>
                      <meter
                        min={0}
                        max={30}
                        value={r.state.sources?.length || 0}
                      />
                      {((r.state.elapsed || 0) / 1000).toFixed(1)} s
                    </button>
                  </div>
                ))}
                <button
                  onClick={async () => {
                    if (confirm("Delete all account data?")) {
                      if (browser) localStorage.removeItem(key);
                      else await api("/account", undefined, "DELETE");
                      location.reload();
                    }
                  }}
                >
                  <Trash2 size={16} />
                  {t("Удалить данные", "Delete data", "Деректерді жою")}
                </button>
              </>
            ) : (
              <>
                <h2>{screen === "saved" ? names.saved : names.history}</h2>
                <input
                  value={filter}
                  onChange={(e) => F(e.target.value)}
                  placeholder={t("Поиск", "Search", "Іздеу")}
                />
                {list(
                  runs.filter(
                    (r) =>
                      (screen !== "saved" || r.favorite) &&
                      r.state.topic
                        .toLowerCase()
                        .includes(filter.toLowerCase()),
                  ),
                )}
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
